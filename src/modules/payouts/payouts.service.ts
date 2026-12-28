import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  EventStatus,
  KycStatus,
  PaymentStatus,
  PayoutStatus,
  RefundStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import {
  addDays,
  computePayoutTotals,
  payoutScheduledFor,
} from './finance-rules';

const OPEN_REFUND_STATUSES = [
  RefundStatus.PENDING,
  RefundStatus.PROCESSING,
  RefundStatus.FAILED,
];

function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  /**
   * Recalcula e grava o repasse de um evento. Repasse já pago não muda.
   * Evento cancelado ou sem pagamento confirmado não tem repasse: o agendado é
   * removido e o bloqueado é zerado (o motivo do bloqueio é preservado).
   */
  async syncEventPayout(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        status: true,
        startsAt: true,
        organizationId: true,
        organization: { select: { platformFeePercent: true } },
        payout: true,
      },
    });
    if (!event) return null;
    if (event.payout?.status === PayoutStatus.PAID) return event.payout;

    const [payments, refunded] = await Promise.all([
      // Pagamento com estorno pedido (mesmo ainda não concluído) já não é do
      // organizador.
      this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          registration: { eventId },
          refunds: { none: {} },
        },
        select: { amountCents: true, feeCents: true },
      }),
      this.prisma.paymentRefund.aggregate({
        where: {
          status: RefundStatus.SUCCEEDED,
          payment: { registration: { eventId } },
        },
        _sum: { amountCents: true },
      }),
    ]);

    const cancelled = event.status === EventStatus.CANCELLED;
    const totals = computePayoutTotals(
      cancelled ? [] : payments,
      Number(event.organization.platformFeePercent),
    );
    const refundedCents = refunded._sum.amountCents ?? 0;

    if (totals.paidCount === 0) {
      if (!event.payout) return null;
      if (event.payout.status === PayoutStatus.SCHEDULED) {
        await this.prisma.eventPayout.delete({ where: { id: event.payout.id } });
        return null;
      }
    }

    const data = {
      grossCents: totals.grossCents,
      feesCents: totals.feesCents,
      netCents: totals.netCents,
      paidCount: totals.paidCount,
      refundedCents,
      scheduledFor: payoutScheduledFor(event.startsAt),
      calculatedAt: new Date(),
    };

    return this.prisma.eventPayout.upsert({
      where: { eventId },
      create: {
        ...data,
        eventId,
        organizationId: event.organizationId,
        status: PayoutStatus.SCHEDULED,
      },
      update: data,
    });
  }

  /** Mantém em dia o repasse de todo evento com pagamento confirmado. */
  async syncDuePayouts(now = new Date()): Promise<number> {
    const events = await this.prisma.event.findMany({
      where: {
        deletedAt: null,
        status: { in: [EventStatus.PUBLISHED, EventStatus.FINISHED] },
        startsAt: { gte: addDays(now, -180) },
        registrations: { some: { payment: { status: PaymentStatus.PAID } } },
        OR: [{ payout: null }, { payout: { status: { not: PayoutStatus.PAID } } }],
      },
      select: { id: true },
    });

    let synced = 0;
    for (const event of events) {
      try {
        await this.syncEventPayout(event.id);
        synced += 1;
      } catch (error) {
        this.logger.error(
          `Falha ao calcular repasse do evento ${event.id}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    return synced;
  }

  /**
   * Recalcula o repasse e garante que ele pode ser pago agora. Chamado antes
   * de o admin liberar.
   */
  async assertReleasable(payoutId: string, now = new Date()) {
    const current = await this.prisma.eventPayout.findUnique({
      where: { id: payoutId },
      select: { eventId: true, status: true },
    });
    if (!current) {
      throw new NotFoundException('Repasse não encontrado');
    }
    if (current.status === PayoutStatus.PAID) {
      throw new BadRequestException('Repasse já liberado');
    }

    const event = await this.prisma.event.findUniqueOrThrow({
      where: { id: current.eventId },
      select: {
        status: true,
        organization: {
          select: {
            kycStatus: true,
            suspendedAt: true,
            bankAccount: { select: { id: true } },
          },
        },
      },
    });
    if (event.status === EventStatus.CANCELLED) {
      throw new BadRequestException(
        'Evento cancelado: o valor volta para os atletas, não há repasse',
      );
    }

    const payout = await this.syncEventPayout(current.eventId);
    if (!payout || payout.netCents <= 0) {
      throw new BadRequestException('Não há valor a repassar neste evento');
    }
    if (payout.scheduledFor && payout.scheduledFor.getTime() > now.getTime()) {
      throw new BadRequestException(
        `Repasse só pode ser liberado a partir de ${payout.scheduledFor.toLocaleDateString(
          'pt-BR',
          { timeZone: 'America/Sao_Paulo' },
        )}`,
      );
    }

    const openRefunds = await this.prisma.paymentRefund.count({
      where: {
        status: { in: OPEN_REFUND_STATUSES },
        payment: { registration: { eventId: current.eventId } },
      },
    });
    if (openRefunds > 0) {
      throw new BadRequestException(
        `Há ${openRefunds} reembolso(s) em aberto neste evento. Conclua antes de liberar o repasse`,
      );
    }

    if (event.organization.suspendedAt) {
      throw new BadRequestException('Organizador suspenso');
    }
    if (event.organization.kycStatus !== KycStatus.APPROVED) {
      throw new BadRequestException('Organizador sem verificação aprovada');
    }
    if (!event.organization.bankAccount) {
      throw new BadRequestException(
        'Organizador sem conta de repasse cadastrada',
      );
    }

    return payout;
  }

  /** E-mail "pagamento liberado" para o organizador. Nunca lança. */
  async notifyReleased(payoutId: string): Promise<void> {
    try {
      const payout = await this.prisma.eventPayout.findUnique({
        where: { id: payoutId },
        include: {
          event: { select: { title: true, startsAt: true } },
          organization: {
            select: {
              name: true,
              email: true,
              cnpj: true,
              platformFeePercent: true,
              bankAccount: true,
            },
          },
        },
      });
      if (!payout) return;

      const bank = payout.organization.bankAccount;
      const webUrl = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3001';
      const eventDay = new Intl.DateTimeFormat('pt-BR', {
        day: 'numeric',
        month: 'short',
        timeZone: 'America/Sao_Paulo',
      }).format(payout.event.startsAt);

      await this.emailService.sendByKey({
        key: 'organizer-payout',
        to: payout.organization.email,
        variables: {
          nome: payout.organization.name,
          evento: payout.event.title,
          bancoNome: bank?.bankName ?? 'seu banco',
          valorLiquido: brl(payout.netCents),
          valorLiquidoCurto: brl(payout.netCents),
          previsao: 'transferência para a conta cadastrada',
          eventoResumo: `${payout.event.title} · ${eventDay}`,
          inscritos: String(payout.paidCount),
          bruto: brl(payout.grossCents),
          taxaValor: `− ${brl(payout.feesCents)}`,
          taxaPercentual: `${Number(payout.organization.platformFeePercent)}% + processamento`,
          contaLinha: bank
            ? `${bank.bankName} · Ag. ${bank.agency} · CC ${bank.accountNumber}${
                bank.accountDigit ? `-${bank.accountDigit}` : ''
              }`
            : 'Conta de repasse',
          contaDetalhe: bank
            ? `${bank.holderName} · ${bank.holderDocument}`
            : `CNPJ ${payout.organization.cnpj}`,
          link: `${webUrl}/produtor/financeiro`,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao avisar repasse liberado ${payoutId}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
    }
  }
}
