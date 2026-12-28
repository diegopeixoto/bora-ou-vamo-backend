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
import { PaymentFeesService } from '../payment-fees/payment-fees.service';
import {
  addDays,
  computePayoutTotals,
  payoutBatchDate,
} from './finance-rules';

function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

/**
 * Repasse ao organizador em lotes. Cada pagamento confirmado entra no lote do
 * seu evento na data "pagamento + N dias" (N por meio de pagamento, 2 por
 * padrão). O admin libera o lote a partir dessa data.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly paymentFees: PaymentFeesService,
  ) {}

  /** Líquido do organizador em um pagamento (o que ele recebe por ele). */
  organizerNetCents(
    payment: { amountCents: number; feeCents: number },
    platformFeePercent: number,
  ): number {
    return computePayoutTotals([payment], platformFeePercent).netCents;
  }

  /**
   * Coloca os pagamentos confirmados do evento nos lotes certos, tira dos
   * lotes abertos o que foi estornado e recalcula os lotes abertos do
   * organizador. Lote já pago nunca muda.
   */
  async syncEventPayout(eventId: string): Promise<void> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true, organizationId: true },
    });
    if (!event) return;
    const cancelled = event.status === EventStatus.CANCELLED;

    // Sai do lote aberto o pagamento que deixou de ser do organizador.
    await this.prisma.payment.updateMany({
      where: {
        registration: { eventId },
        payout: { status: { not: PayoutStatus.PAID } },
        ...(cancelled
          ? {}
          : {
              OR: [
                { status: { not: PaymentStatus.PAID } },
                { refunds: { some: {} } },
              ],
            }),
      },
      data: { payoutId: null },
    });

    if (!cancelled) {
      const unassigned = await this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          amountCents: { gt: 0 },
          payoutId: null,
          registration: { eventId },
          // Estorno pedido, mesmo ainda não concluído, já tira do repasse.
          refunds: { none: {} },
        },
        select: {
          id: true,
          gatewayProvider: true,
          method: true,
          installments: true,
          updatedAt: true,
          registration: { select: { paidAt: true } },
        },
      });

      const batchIdByDate = new Map<number, string>();
      for (const payment of unassigned) {
        const delay = await this.paymentFees.payoutDelayDays(
          payment.gatewayProvider,
          payment.method,
          payment.installments,
        );
        const scheduledFor = payoutBatchDate(
          payment.registration.paidAt ?? payment.updatedAt,
          delay,
        );
        let batchId = batchIdByDate.get(scheduledFor.getTime());
        if (!batchId) {
          const open = await this.prisma.eventPayout.findFirst({
            where: {
              eventId,
              scheduledFor,
              status: { not: PayoutStatus.PAID },
            },
            select: { id: true },
          });
          batchId =
            open?.id ??
            (
              await this.prisma.eventPayout.create({
                data: {
                  eventId,
                  organizationId: event.organizationId,
                  scheduledFor,
                  grossCents: 0,
                  feesCents: 0,
                  netCents: 0,
                },
                select: { id: true },
              })
            ).id;
          batchIdByDate.set(scheduledFor.getTime(), batchId);
        }
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { payoutId: batchId },
        });
      }
    }

    await this.settleOpenBatches(event.organizationId);
  }

  /**
   * Recalcula os lotes abertos do organizador e desconta deles os débitos de
   * reembolsos de pagamentos que já tinham sido repassados.
   */
  private async settleOpenBatches(organizationId: string): Promise<void> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { platformFeePercent: true },
    });
    if (!organization) return;
    const percent = Number(organization.platformFeePercent);

    const batches = await this.prisma.eventPayout.findMany({
      where: { organizationId, status: { not: PayoutStatus.PAID } },
      orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'asc' }],
      include: {
        payments: { select: { amountCents: true, feeCents: true } },
        debits: { select: { id: true, organizerDebitCents: true } },
      },
    });

    const state = [];
    for (const batch of batches) {
      // Lote que não foi montado aqui (sem pagamentos e nunca calculado, como
      // os de demonstração) fica como está.
      if (batch.payments.length === 0 && !batch.calculatedAt) continue;
      const totals = computePayoutTotals(batch.payments, percent);
      let deductions = batch.debits.reduce(
        (sum, debit) => sum + debit.organizerDebitCents,
        0,
      );
      // O lote encolheu e não cobre mais os débitos: eles voltam para a fila.
      if (deductions > totals.netCents) {
        await this.prisma.paymentRefund.updateMany({
          where: { debitPayoutId: batch.id },
          data: { debitPayoutId: null },
        });
        deductions = 0;
      }
      state.push({ batch, totals, deductions });
    }

    const pendingDebits = await this.prisma.paymentRefund.findMany({
      where: {
        status: RefundStatus.SUCCEEDED,
        organizerDebitCents: { gt: 0 },
        debitPayoutId: null,
        payment: { registration: { event: { organizationId } } },
      },
      orderBy: { processedAt: 'asc' },
      select: { id: true, organizerDebitCents: true },
    });
    for (const debit of pendingDebits) {
      const target = state.find(
        (item) =>
          item.batch.status === PayoutStatus.SCHEDULED &&
          item.totals.netCents - item.deductions >= debit.organizerDebitCents,
      );
      if (!target) continue;
      await this.prisma.paymentRefund.update({
        where: { id: debit.id },
        data: { debitPayoutId: target.batch.id },
      });
      target.deductions += debit.organizerDebitCents;
    }

    for (const { batch, totals, deductions } of state) {
      if (
        totals.paidCount === 0 &&
        deductions === 0 &&
        batch.status === PayoutStatus.SCHEDULED
      ) {
        await this.prisma.eventPayout.delete({ where: { id: batch.id } });
        continue;
      }
      await this.prisma.eventPayout.update({
        where: { id: batch.id },
        data: {
          grossCents: totals.grossCents,
          feesCents: totals.feesCents,
          deductionsCents: deductions,
          netCents: totals.netCents - deductions,
          paidCount: totals.paidCount,
          calculatedAt: new Date(),
        },
      });
    }
  }

  /** Quanto o organizador deve de reembolsos ainda não descontados. */
  async outstandingDebtCents(organizationId?: string): Promise<number> {
    const agg = await this.prisma.paymentRefund.aggregate({
      where: {
        status: RefundStatus.SUCCEEDED,
        organizerDebitCents: { gt: 0 },
        debitPayoutId: null,
        ...(organizationId
          ? { payment: { registration: { event: { organizationId } } } }
          : {}),
      },
      _sum: { organizerDebitCents: true },
    });
    return agg._sum.organizerDebitCents ?? 0;
  }

  /** Mantém em dia os lotes de todo evento com pagamento a repassar. */
  async syncDuePayouts(now = new Date()): Promise<number> {
    const events = await this.prisma.event.findMany({
      where: {
        deletedAt: null,
        startsAt: { gte: addDays(now, -180) },
        OR: [
          {
            status: { in: [EventStatus.PUBLISHED, EventStatus.FINISHED] },
            registrations: {
              some: {
                payment: {
                  status: PaymentStatus.PAID,
                  payoutId: null,
                  amountCents: { gt: 0 },
                  refunds: { none: {} },
                },
              },
            },
          },
          { payouts: { some: { status: { not: PayoutStatus.PAID } } } },
        ],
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
   * Recalcula o lote e garante que ele pode ser pago agora. Chamado antes de
   * o admin liberar.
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

    await this.syncEventPayout(current.eventId);

    const payout = await this.prisma.eventPayout.findUnique({
      where: { id: payoutId },
      include: {
        event: { select: { status: true } },
        organization: {
          select: {
            kycStatus: true,
            suspendedAt: true,
            bankAccount: { select: { id: true } },
          },
        },
      },
    });
    if (!payout || payout.netCents <= 0) {
      throw new BadRequestException('Não há valor a repassar neste lote');
    }
    if (payout.event.status === EventStatus.CANCELLED) {
      throw new BadRequestException(
        'Evento cancelado: o valor volta para os atletas, não há repasse',
      );
    }
    if (payout.scheduledFor && payout.scheduledFor.getTime() > now.getTime()) {
      throw new BadRequestException(
        `Repasse só pode ser liberado a partir de ${payout.scheduledFor.toLocaleDateString(
          'pt-BR',
          { timeZone: 'America/Sao_Paulo' },
        )}`,
      );
    }
    if (payout.organization.suspendedAt) {
      throw new BadRequestException('Organizador suspenso');
    }
    if (payout.organization.kycStatus !== KycStatus.APPROVED) {
      throw new BadRequestException('Organizador sem verificação aprovada');
    }
    if (!payout.organization.bankAccount) {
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
          taxaValor: `− ${brl(payout.feesCents + payout.deductionsCents)}`,
          taxaPercentual: `${Number(payout.organization.platformFeePercent)}% + taxa de pagamento${
            payout.deductionsCents > 0 ? ' + reembolsos' : ''
          }`,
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
