import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  PaymentStatus,
  PayoutStatus,
  Prisma,
  RefundReason,
  RefundStatus,
  RegistrationStatus,
  SystemLogLevel,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { EmailService } from '../../email/email.service';
import {
  FINANCE_RULES,
  RefundPolicy,
  athleteRefundDeadline,
  computeRefundAmounts,
} from '../../payouts/finance-rules';
import { PayoutsService } from '../../payouts/payouts.service';
import { ReservationService } from '../../reservations/reservation.service';
import { SystemLogsService } from '../../system-logs/system-logs.service';
import {
  PAYMENT_GATEWAYS,
  PaymentGatewayRegistry,
  PaymentRefundEventHandler,
} from '../gateway/payment-gateway';

type GatewayRefundEvent = Parameters<
  PaymentRefundEventHandler['handleGatewayRefundEvent']
>[0];

const refundInclude = {
  payment: {
    include: {
      registration: {
        include: {
          event: { select: { id: true, title: true, startsAt: true } },
          user: { include: { profile: { select: { name: true } } } },
        },
      },
    },
  },
} satisfies Prisma.PaymentRefundInclude;

type RefundRow = Prisma.PaymentRefundGetPayload<{ include: typeof refundInclude }>;

/** Estornos que ainda podem virar SUCCEEDED. */
const UNSETTLED: RefundStatus[] = [
  RefundStatus.PENDING,
  RefundStatus.PROCESSING,
  RefundStatus.FAILED,
];

const LEASE_MS = 10 * 60 * 1000;

function refundKey(paymentId: string): string {
  return `refund_${paymentId}`;
}

function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

@Injectable()
export class RefundsService implements PaymentRefundEventHandler {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_GATEWAYS)
    private readonly gateways: PaymentGatewayRegistry,
    private readonly payoutsService: PayoutsService,
    private readonly emailService: EmailService,
    private readonly systemLogs: SystemLogsService,
    private readonly reservations: ReservationService,
  ) {}

  /** Inscrição cancelada por estorno devolve a vaga ao lote na hora. */
  private async freeVacancy(
    tx: Prisma.TransactionClient,
    eventId: string,
  ): Promise<void> {
    await this.reservations.lockEvent(tx, eventId);
    await this.reservations.syncLots(tx, eventId);
  }

  /** Lança se já passou o prazo de cancelamento com reembolso do atleta. */
  assertAthleteCanCancel(eventStartsAt: Date, now = new Date()): void {
    const deadline = athleteRefundDeadline(eventStartsAt);
    if (now.getTime() > deadline.getTime()) {
      throw new BadRequestException(
        `O prazo para cancelar com reembolso terminou (${FINANCE_RULES.athleteRefundDeadlineDays} dias antes da prova). Você ainda pode transferir a inscrição ou falar com o suporte.`,
      );
    }
  }

  /**
   * Pede o estorno de um pagamento confirmado e cancela a inscrição. É
   * idempotente: um pagamento tem no máximo um estorno, e pedir de novo um que
   * falhou reabre a fila. A chamada ao gateway é tentada na hora e, se não
   * concluir, o scheduler continua.
   */
  async requestRefund(input: {
    paymentId: string;
    reason: RefundReason;
    policy: RefundPolicy;
    requestedByUserId?: string | null;
    note?: string | null;
  }) {
    const refundId = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id: input.paymentId },
        include: { refunds: true, registration: { select: { eventId: true } } },
      });
      if (!payment) {
        throw new NotFoundException('Pagamento não encontrado');
      }

      const existing = payment.refunds[0];
      if (existing) {
        if (existing.status === RefundStatus.FAILED) {
          await tx.paymentRefund.update({
            where: { id: existing.id },
            data: {
              status: RefundStatus.PENDING,
              attempts: 0,
              nextAttemptAt: null,
              lastError: null,
            },
          });
        }
        return existing.id;
      }

      if (payment.status !== PaymentStatus.PAID) {
        throw new BadRequestException(
          'Só é possível reembolsar pagamento confirmado',
        );
      }
      const amounts = computeRefundAmounts(payment, input.policy);
      const created = await tx.paymentRefund.create({
        data: {
          paymentId: payment.id,
          amountCents: amounts.amountCents,
          retainedFeeCents: amounts.retainedFeeCents,
          reason: input.reason,
          note: input.note?.trim().slice(0, 500) || null,
          requestedByUserId: input.requestedByUserId ?? null,
          gatewayProvider: payment.gatewayProvider,
          idempotencyKey: refundKey(payment.id),
        },
      });

      await tx.registration.updateMany({
        where: {
          id: payment.registrationId,
          status: { not: RegistrationStatus.CANCELLED },
        },
        data: { status: RegistrationStatus.CANCELLED, cancelledAt: new Date() },
      });
      await this.freeVacancy(tx, payment.registration.eventId);

      return created.id;
    });

    await this.processRefund(refundId);
    return this.prisma.paymentRefund.findUniqueOrThrow({
      where: { id: refundId },
    });
  }

  /**
   * Evento cancelado: abre estorno integral para todo pagamento confirmado,
   * cancela as inscrições e os pagamentos pendentes. Os estornos saem pelo
   * scheduler em lotes; nada aqui chama o gateway. O que já foi repassado ao
   * organizador vira débito dele quando cada estorno conclui.
   */
  async refundCancelledEvent(eventId: string, requestedByUserId?: string | null) {
    const result = await this.prisma.$transaction(async (tx) => {
      const paid = await tx.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          registration: { eventId },
          refunds: { none: {} },
        },
        select: {
          id: true,
          amountCents: true,
          gatewayProvider: true,
          registrationId: true,
        },
      });

      if (paid.length > 0) {
        await tx.paymentRefund.createMany({
          data: paid.map((payment) => ({
            paymentId: payment.id,
            amountCents: payment.amountCents,
            retainedFeeCents: 0,
            reason: RefundReason.EVENT_CANCELLED,
            requestedByUserId: requestedByUserId ?? null,
            gatewayProvider: payment.gatewayProvider,
            idempotencyKey: refundKey(payment.id),
          })),
          skipDuplicates: true,
        });
      }

      await tx.payment.updateMany({
        where: { status: PaymentStatus.PENDING, registration: { eventId } },
        data: { status: PaymentStatus.CANCELLED },
      });

      const cancelled = await tx.registration.updateMany({
        where: {
          eventId,
          status: {
            in: [
              RegistrationStatus.PENDING_PAYMENT,
              RegistrationStatus.CONFIRMED,
            ],
          },
        },
        data: { status: RegistrationStatus.CANCELLED, cancelledAt: new Date() },
      });

      return {
        refundCount: paid.length,
        refundCents: paid.reduce((sum, p) => sum + p.amountCents, 0),
        cancelledRegistrations: cancelled.count,
        refundedRegistrationIds: paid.map((p) => p.registrationId),
      };
    });

    await this.payoutsService.syncEventPayout(eventId);

    this.systemLogs.record({
      level: SystemLogLevel.WARN,
      category: 'payments',
      action: 'REEMBOLSO_EVENTO_CANCELADO',
      message: `Evento cancelado: ${result.refundCount} reembolso(s) abertos (${brl(result.refundCents)})`,
      actorUserId: requestedByUserId ?? null,
      resource: 'Event',
      resourceId: eventId,
      metadata: {
        refundCount: result.refundCount,
        refundCents: result.refundCents,
        cancelledRegistrations: result.cancelledRegistrations,
      },
    });

    return result;
  }

  /**
   * Pagamento aprovado depois que a reserva expirou e a vaga acabou: o
   * controle de vagas deixa o Payment PAID com `failureReason` começando em
   * `refund_due:`. Aqui ele ganha o estorno integral.
   */
  async openRefundsForExpiredReservations(limit = 50): Promise<number> {
    const due = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.PAID,
        failureReason: { startsWith: 'refund_due:' },
        refunds: { none: {} },
      },
      orderBy: { updatedAt: 'asc' },
      take: limit,
      select: { id: true },
    });

    let opened = 0;
    for (const payment of due) {
      try {
        await this.requestRefund({
          paymentId: payment.id,
          reason: RefundReason.RESERVATION_EXPIRED,
          policy: 'FULL',
          note: 'Pagamento aprovado após a reserva expirar, sem vaga',
        });
        opened += 1;
      } catch (error) {
        this.logger.error(
          `Falha ao abrir estorno do pagamento ${payment.id}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    return opened;
  }

  /** Envia ao gateway os estornos na fila. Chamado pelo scheduler. */
  async processDueRefunds(limit = 50, now = new Date()): Promise<number> {
    const due = await this.prisma.paymentRefund.findMany({
      where: {
        status: RefundStatus.PENDING,
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true },
    });

    for (const refund of due) {
      await this.processRefund(refund.id);
    }
    return due.length;
  }

  /** Uma tentativa de estorno no gateway. Nunca lança por falha do gateway. */
  async processRefund(refundId: string): Promise<void> {
    const refund = await this.prisma.paymentRefund.findUnique({
      where: { id: refundId },
      include: { payment: true },
    });
    if (!refund || refund.status !== RefundStatus.PENDING) return;

    // Reserva a tentativa: outra instância (ou o scheduler) não pega o mesmo
    // estorno enquanto esta chamada está em andamento.
    const claimed = await this.prisma.paymentRefund.updateMany({
      where: {
        id: refund.id,
        status: RefundStatus.PENDING,
        attempts: refund.attempts,
      },
      data: {
        attempts: { increment: 1 },
        nextAttemptAt: new Date(Date.now() + LEASE_MS),
      },
    });
    if (claimed.count === 0) return;
    const attempt = refund.attempts + 1;

    if (refund.amountCents <= 0) {
      await this.settleSucceeded(refund.id, {});
      return;
    }

    const payment = refund.payment;
    // Pagamentos antigos do sandbox só têm o id do pedido.
    const chargeId = payment.gatewayChargeId ?? payment.gatewayPaymentId;
    if (!chargeId) {
      await this.registerFailure(
        refund.id,
        attempt,
        'Pagamento sem identificador no gateway',
        true,
      );
      return;
    }
    // Nunca marcar como devolvido um dinheiro que outro gateway recebeu: o
    // estorno só sai pelo provider que fez a cobrança, mesmo que o meio de
    // pagamento hoje seja cobrado por outro. Pagamento antigo, sem provider
    // gravado, usa o gateway padrão.
    const gateway = payment.gatewayProvider
      ? this.gateways.byProvider(payment.gatewayProvider)
      : this.gateways.forMethod('pix');
    if (!gateway) {
      await this.registerFailure(
        refund.id,
        attempt,
        `Pagamento feito pelo gateway "${payment.gatewayProvider}", que não está configurado neste ambiente`,
        true,
      );
      return;
    }

    try {
      const result = await gateway.refundCharge({
        gatewayChargeId: chargeId,
        gatewayPaymentId: payment.gatewayPaymentId,
        // Estorno total vai sem valor: o gateway devolve o que foi capturado.
        amountCents:
          refund.amountCents < payment.amountCents
            ? refund.amountCents
            : undefined,
        idempotencyKey: refund.idempotencyKey,
      });

      if (result.status === 'refunded') {
        await this.settleSucceeded(refund.id, {
          gatewayRefundId: result.gatewayRefundId,
        });
      } else if (result.status === 'pending') {
        await this.prisma.paymentRefund.updateMany({
          where: { id: refund.id, status: RefundStatus.PENDING },
          data: {
            status: RefundStatus.PROCESSING,
            gatewayRefundId: result.gatewayRefundId ?? null,
            nextAttemptAt: null,
            lastError: null,
          },
        });
      } else {
        await this.registerFailure(
          refund.id,
          attempt,
          'Gateway recusou o estorno',
        );
      }
    } catch (error) {
      await this.registerFailure(
        refund.id,
        attempt,
        error instanceof Error ? error.message : 'Erro ao chamar o gateway',
      );
    }
  }

  /** Webhook do gateway: confirmação ou falha de um estorno. */
  async handleGatewayRefundEvent(event: GatewayRefundEvent): Promise<void> {
    const ids = [event.gatewayChargeId, event.gatewayPaymentId].filter(Boolean);
    if (ids.length === 0) return;

    const payment = await this.prisma.payment.findFirst({
      where: {
        OR: [
          { gatewayChargeId: { in: ids } },
          { gatewayPaymentId: { in: ids } },
        ],
      },
      include: { refunds: true },
    });
    if (!payment) {
      this.logger.warn(
        `Evento de estorno para pagamento desconhecido (${ids.join(', ')})`,
      );
      return;
    }

    const open = payment.refunds.find((r) => UNSETTLED.includes(r.status));

    if (event.status === 'failed') {
      if (open) {
        await this.registerFailure(
          open.id,
          open.attempts,
          'Gateway informou falha no estorno',
          true,
        );
      }
      return;
    }

    if (open) {
      await this.settleSucceeded(open.id, {});
      return;
    }
    if (payment.refunds.length > 0) return; // já concluído

    // Estorno feito direto no painel do gateway, sem pedido nosso.
    const amountCents = event.amountCents ?? payment.amountCents;
    const isFull =
      event.status === 'refunded' && amountCents >= payment.amountCents;

    let created: { id: string };
    try {
      created = await this.prisma.paymentRefund.create({
        data: {
          paymentId: payment.id,
          amountCents,
          reason: RefundReason.GATEWAY,
          // Parcial feito por fora fica só registrado: a inscrição continua
          // valendo até alguém decidir o contrário.
          status: isFull ? RefundStatus.PROCESSING : RefundStatus.SUCCEEDED,
          processedAt: isFull ? null : new Date(),
          gatewayProvider: payment.gatewayProvider,
          idempotencyKey: refundKey(payment.id),
          note: 'Estorno iniciado no painel do gateway',
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return; // webhook duplicado
      }
      throw error;
    }

    if (isFull) {
      await this.settleSucceeded(created.id, {});
    } else {
      this.systemLogs.record({
        level: SystemLogLevel.WARN,
        category: 'payments',
        action: 'ESTORNO_PARCIAL_EXTERNO',
        message: `Estorno parcial de ${brl(amountCents)} feito no painel do gateway`,
        resource: 'Payment',
        resourceId: payment.id,
      });
    }
  }

  /** Admin: recoloca na fila um estorno que esgotou as tentativas. */
  async retryRefund(refundId: string) {
    const updated = await this.prisma.paymentRefund.updateMany({
      where: { id: refundId, status: RefundStatus.FAILED },
      data: {
        status: RefundStatus.PENDING,
        attempts: 0,
        nextAttemptAt: null,
        lastError: null,
      },
    });
    if (updated.count === 0) {
      const exists = await this.prisma.paymentRefund.findUnique({
        where: { id: refundId },
        select: { status: true },
      });
      if (!exists) throw new NotFoundException('Reembolso não encontrado');
      throw new BadRequestException(
        'Só é possível tentar de novo um reembolso que falhou',
      );
    }
    await this.processRefund(refundId);
    return this.toDto(await this.loadRow(refundId));
  }

  /** Admin: reembolsa a inscrição (integral, ou retendo a taxa de serviço). */
  async refundRegistrationByAdmin(
    registrationId: string,
    input: { retainServiceFee?: boolean; note?: string },
    actor: { id: string; email?: string | null },
    ip?: string | null,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { registrationId },
      select: { id: true },
    });
    if (!payment) {
      throw new NotFoundException('Inscrição sem pagamento');
    }

    const refund = await this.requestRefund({
      paymentId: payment.id,
      reason: RefundReason.ADMIN_REQUEST,
      policy: input.retainServiceFee ? 'RETAIN_SERVICE_FEE' : 'FULL',
      requestedByUserId: actor.id,
      note: input.note,
    });

    this.systemLogs.record({
      level: SystemLogLevel.WARN,
      category: 'audit',
      action: 'REEMBOLSO_SOLICITADO',
      message: `Reembolso de ${brl(refund.amountCents)} solicitado pelo admin`,
      actorUserId: actor.id,
      actorEmail: actor.email ?? null,
      ip: ip ?? null,
      resource: 'PaymentRefund',
      resourceId: refund.id,
      metadata: { registrationId, note: input.note ?? null },
    });

    return this.toDto(await this.loadRow(refund.id));
  }

  async listRefunds(query: {
    page?: number;
    limit?: number;
    status?: string;
    q?: string;
  }) {
    const page = Math.max(Number(query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
    const where: Prisma.PaymentRefundWhereInput = {};

    if (query.status) {
      if (!(query.status in RefundStatus)) {
        throw new BadRequestException('Status de reembolso inválido');
      }
      where.status = query.status as RefundStatus;
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.payment = {
        registration: {
          OR: [
            { event: { title: { contains: q, mode: 'insensitive' } } },
            { user: { email: { contains: q, mode: 'insensitive' } } },
            { user: { profile: { name: { contains: q, mode: 'insensitive' } } } },
          ],
        },
      };
    }

    const [total, rows, open] = await Promise.all([
      this.prisma.paymentRefund.count({ where }),
      this.prisma.paymentRefund.findMany({
        where,
        include: refundInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.paymentRefund.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { amountCents: true },
      }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      summary: open.map((group) => ({
        status: group.status,
        count: group._count._all,
        amountCents: group._sum.amountCents ?? 0,
      })),
      // Reembolsos de pagamentos já repassados, ainda não descontados.
      organizerDebtCents: await this.payoutsService.outstandingDebtCents(),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(Math.ceil(total / limit), 1),
      },
    };
  }

  private async loadRow(refundId: string): Promise<RefundRow> {
    return this.prisma.paymentRefund.findUniqueOrThrow({
      where: { id: refundId },
      include: refundInclude,
    });
  }

  private toDto(row: RefundRow) {
    const registration = row.payment.registration;
    return {
      id: row.id,
      status: row.status,
      reason: row.reason,
      amountCents: row.amountCents,
      retainedFeeCents: row.retainedFeeCents,
      organizerDebitCents: row.organizerDebitCents,
      debitRecovered: row.debitPayoutId != null,
      note: row.note,
      attempts: row.attempts,
      lastError: row.lastError,
      gatewayProvider: row.gatewayProvider,
      gatewayRefundId: row.gatewayRefundId,
      createdAt: row.createdAt.toISOString(),
      processedAt: row.processedAt?.toISOString() ?? null,
      payment: {
        id: row.payment.id,
        method: row.payment.method,
        status: row.payment.status,
        amountCents: row.payment.amountCents,
      },
      registrationId: registration.id,
      event: { id: registration.event.id, title: registration.event.title },
      athlete: {
        id: registration.user.id,
        name: registration.user.profile?.name ?? null,
        email: registration.user.email,
      },
    };
  }

  private async registerFailure(
    refundId: string,
    attempt: number,
    message: string,
    final = false,
  ): Promise<void> {
    const giveUp = final || attempt >= FINANCE_RULES.refundMaxAttempts;
    // 5 min, 10 min, 20 min, 40 min...
    const backoffMs = 5 * 60 * 1000 * 2 ** Math.max(attempt - 1, 0);

    const updated = await this.prisma.paymentRefund.updateMany({
      where: {
        id: refundId,
        status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING] },
      },
      data: {
        status: giveUp ? RefundStatus.FAILED : RefundStatus.PENDING,
        lastError: message.slice(0, 500),
        nextAttemptAt: giveUp ? null : new Date(Date.now() + backoffMs),
      },
    });
    if (updated.count === 0) return;

    this.logger.warn(
      `Estorno ${refundId} falhou (tentativa ${attempt}): ${message}`,
    );
    if (giveUp) {
      this.systemLogs.record({
        level: SystemLogLevel.ERROR,
        category: 'payments',
        action: 'REEMBOLSO_FALHOU',
        message: `Reembolso parado após ${attempt} tentativa(s): ${message}`,
        resource: 'PaymentRefund',
        resourceId: refundId,
      });
    }
  }

  /**
   * Dinheiro devolvido: fecha o estorno, marca o pagamento como REFUNDED,
   * garante a inscrição cancelada e devolve o uso do cupom. Idempotente.
   */
  private async settleSucceeded(
    refundId: string,
    gateway: { gatewayRefundId?: string },
  ): Promise<void> {
    const settled = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.paymentRefund.updateMany({
        where: { id: refundId, status: { in: UNSETTLED } },
        data: {
          status: RefundStatus.SUCCEEDED,
          processedAt: new Date(),
          nextAttemptAt: null,
          lastError: null,
          ...(gateway.gatewayRefundId
            ? { gatewayRefundId: gateway.gatewayRefundId }
            : {}),
        },
      });
      if (updated.count === 0) return null;

      const refund = await tx.paymentRefund.findUniqueOrThrow({
        where: { id: refundId },
        include: {
          payment: {
            include: {
              payout: { select: { status: true } },
              registration: {
                select: {
                  eventId: true,
                  event: {
                    select: {
                      organization: { select: { platformFeePercent: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });

      // O organizador já recebeu por este pagamento: o que ele recebeu vira
      // débito, descontado dos próximos repasses dele.
      if (refund.payment.payout?.status === PayoutStatus.PAID) {
        await tx.paymentRefund.update({
          where: { id: refundId },
          data: {
            organizerDebitCents: this.payoutsService.organizerNetCents(
              refund.payment,
              Number(
                refund.payment.registration.event.organization
                  .platformFeePercent,
              ),
            ),
          },
        });
      }

      await tx.payment.update({
        where: { id: refund.paymentId },
        data: { status: PaymentStatus.REFUNDED },
      });
      await tx.registration.updateMany({
        where: {
          id: refund.payment.registrationId,
          status: { not: RegistrationStatus.CANCELLED },
        },
        data: { status: RegistrationStatus.CANCELLED, cancelledAt: new Date() },
      });
      await this.freeVacancy(tx, refund.payment.registration.eventId);
      if (refund.payment.couponId) {
        await tx.coupon.updateMany({
          where: { id: refund.payment.couponId, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        });
      }
      return refund;
    });
    if (!settled) return;

    const row = await this.loadRow(refundId);
    const registration = row.payment.registration;

    try {
      await this.payoutsService.syncEventPayout(registration.event.id);
    } catch (error) {
      this.logger.error(
        `Falha ao recalcular repasse após estorno ${refundId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'payments',
      action: 'REEMBOLSO_CONCLUIDO',
      message: `Reembolso de ${brl(row.amountCents)} concluído: ${registration.event.title}`,
      resource: 'PaymentRefund',
      resourceId: refundId,
      metadata: { reason: row.reason, paymentId: row.paymentId },
    });

    if (row.amountCents <= 0) return;
    try {
      const webUrl = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3001';
      await this.emailService.sendByKey({
        key: 'refund-processed',
        to: registration.user.email,
        variables: {
          nome: registration.user.profile?.name ?? 'atleta',
          evento: registration.event.title,
          valorReembolso: brl(row.amountCents),
          hintReembolso:
            row.retainedFeeCents > 0
              ? `valor pago menos a taxa de serviço de ${brl(row.retainedFeeCents)}`
              : 'valor integral',
          obsReembolso:
            row.payment.method === 'CARD'
              ? 'No cartão, o valor aparece como crédito em até duas faturas, conforme a operadora.'
              : 'O valor volta pelo mesmo meio de pagamento em até 5 dias úteis.',
          link: `${webUrl}/cancelamento`,
          linkEventos: `${webUrl}/eventos`,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar e-mail de reembolso ${refundId}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
    }
  }
}
