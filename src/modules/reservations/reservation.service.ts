import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EventLot,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RegistrationStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

/** Status de inscrição que ocupam uma vaga do evento, do percurso e do lote. */
export const OCCUPYING_STATUSES: RegistrationStatus[] = [
  RegistrationStatus.PENDING_PAYMENT,
  RegistrationStatus.CONFIRMED,
  RegistrationStatus.COMPLETED,
  RegistrationStatus.PAST,
];

export type VacancyUnavailableReason = 'DISTANCE_SOLD_OUT' | 'LOT_UNAVAILABLE';

/** Lançado quando não há vaga; quem chama traduz para a resposta HTTP do seu fluxo. */
export class VacancyUnavailableError extends Error {
  constructor(readonly reason: VacancyUnavailableReason) {
    super(
      reason === 'DISTANCE_SOLD_OUT'
        ? 'Vagas esgotadas para este percurso'
        : 'Não há lote disponível para venda',
    );
    this.name = 'VacancyUnavailableError';
  }
}

export type ConfirmPaidResult =
  | { confirmed: true; reactivated: boolean }
  | {
      confirmed: false;
      reason: 'NOT_FOUND' | 'CANCELLED' | 'DUPLICATE' | 'SOLD_OUT';
    };

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const EXPIRE_BATCH_SIZE = 200;

/**
 * Regras de vaga: reserva com prazo, limite por percurso, contagem e virada de lote.
 *
 * Toda decisão de vaga acontece com a linha do evento travada (`lockEvent`),
 * então duas compras simultâneas do mesmo evento nunca enxergam a mesma vaga.
 */
@Injectable()
export class ReservationService {
  private readonly logger = new Logger(ReservationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  // ---------------------------------------------------------------- prazos

  /** Tempo que a vaga fica reservada aguardando o pagamento, por meio de pagamento. */
  holdTtlMs(method?: PaymentMethod | null): number {
    if (method === PaymentMethod.BOLETO) {
      return (
        this.numberEnv('RESERVATION_BOLETO_DUE_DAYS', 3) * DAY_MS +
        this.numberEnv('RESERVATION_BOLETO_GRACE_DAYS', 2) * DAY_MS
      );
    }
    if (method === PaymentMethod.CARD) {
      return this.numberEnv('RESERVATION_CARD_MINUTES', 15) * MINUTE_MS;
    }
    if (method === PaymentMethod.PIX) {
      // QR de 15 min no gateway + folga para o webhook chegar.
      return this.numberEnv('RESERVATION_PIX_MINUTES', 20) * MINUTE_MS;
    }
    return this.numberEnv('RESERVATION_UNPAID_MINUTES', 15) * MINUTE_MS;
  }

  holdExpiresAt(method?: PaymentMethod | null, from: Date = new Date()): Date {
    return new Date(from.getTime() + this.holdTtlMs(method));
  }

  /**
   * Ajusta o prazo da reserva quando o comprador escolhe (ou troca) o meio de
   * pagamento. O prazo nunca passa de `createdAt` + a maior janela configurada,
   * para que gerar cobranças em sequência não segure a vaga para sempre.
   */
  async extendHoldForPayment(
    tx: Tx,
    registrationId: string,
    method: PaymentMethod,
    now: Date = new Date(),
  ): Promise<Date | null> {
    const registration = await tx.registration.findUnique({
      where: { id: registrationId },
      select: { status: true, createdAt: true },
    });
    if (!registration || registration.status !== RegistrationStatus.PENDING_PAYMENT) {
      return null;
    }
    const longest = Math.max(
      this.holdTtlMs(PaymentMethod.BOLETO),
      this.holdTtlMs(PaymentMethod.PIX),
      this.holdTtlMs(PaymentMethod.CARD),
    );
    const cap = registration.createdAt.getTime() + longest;
    const expiresAt = new Date(
      Math.min(this.holdExpiresAt(method, now).getTime(), cap),
    );
    await tx.registration.update({
      where: { id: registrationId },
      data: { expiresAt },
    });
    return expiresAt;
  }

  // ----------------------------------------------------------------- vagas

  /** Trava o evento até o fim da transação. Chame antes de qualquer decisão de vaga. */
  async lockEvent(tx: Tx, eventId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
  }

  /**
   * Garante que existe vaga no percurso e um lote à venda, e devolve o lote em
   * que a nova inscrição entra. Exige o evento travado nesta transação.
   * Depois de criar a inscrição, chame `syncLots` para atualizar a contagem.
   */
  async claimVacancy(
    tx: Tx,
    params: { eventId: string; distanceId: string },
    now: Date = new Date(),
  ): Promise<{ lotId: string | null }> {
    const distance = await tx.eventDistance.findFirst({
      where: { id: params.distanceId, eventId: params.eventId },
      select: { id: true, totalVacancies: true },
    });
    if (!distance) {
      throw new VacancyUnavailableError('DISTANCE_SOLD_OUT');
    }
    if (distance.totalVacancies != null) {
      const taken = await tx.registration.count({
        where: { distanceId: distance.id, status: { in: OCCUPYING_STATUSES } },
      });
      if (taken >= distance.totalVacancies) {
        throw new VacancyUnavailableError('DISTANCE_SOLD_OUT');
      }
    }

    const { lots, activeLot } = await this.syncLots(tx, params.eventId, now);
    if (lots.length > 0 && !activeLot) {
      throw new VacancyUnavailableError('LOT_UNAVAILABLE');
    }
    return { lotId: activeLot?.id ?? null };
  }

  /**
   * Recalcula `soldCount` de cada lote a partir das inscrições e vira o lote:
   * fecha o que venceu ou esgotou e ativa o próximo que já pode vender.
   * Lote CLOSED não reabre sozinho (só o organizador reabre editando o evento).
   * Exige o evento travado nesta transação.
   */
  async syncLots(
    tx: Tx,
    eventId: string,
    now: Date = new Date(),
  ): Promise<{ lots: EventLot[]; activeLot: EventLot | null }> {
    const lots = await tx.eventLot.findMany({
      where: { eventId },
      orderBy: { number: 'asc' },
    });
    if (lots.length === 0) return { lots, activeLot: null };

    const grouped = await tx.registration.groupBy({
      by: ['lotId'],
      where: {
        lotId: { in: lots.map((lot) => lot.id) },
        status: { in: OCCUPYING_STATUSES },
      },
      _count: { _all: true },
    });
    const occupiedByLot = new Map<string, number>();
    for (const row of grouped) {
      if (row.lotId) occupiedByLot.set(row.lotId, row._count._all);
    }

    let activeLot: EventLot | null = null;
    // Um lote que ainda não começou segura a fila: os seguintes não abrem antes dele.
    let queueBlocked = false;
    const result: EventLot[] = [];

    for (const lot of lots) {
      const soldCount = occupiedByLot.get(lot.id) ?? 0;
      const ended = lot.endsAt != null && lot.endsAt.getTime() <= now.getTime();
      const full = lot.totalVacancies != null && soldCount >= lot.totalVacancies;
      const started = lot.startsAt == null || lot.startsAt.getTime() <= now.getTime();

      let status: LotStatus;
      if (lot.status === LotStatus.CLOSED || ended || full) {
        status = LotStatus.CLOSED;
      } else if (activeLot || queueBlocked) {
        status = LotStatus.SCHEDULED;
      } else if (!started) {
        status = LotStatus.SCHEDULED;
        queueBlocked = true;
      } else {
        status = LotStatus.ACTIVE;
      }

      let current = lot;
      if (status !== lot.status || soldCount !== lot.soldCount) {
        current = await tx.eventLot.update({
          where: { id: lot.id },
          data: { status, soldCount },
        });
        if (status !== lot.status) {
          this.logger.log(
            `Lote ${lot.number} do evento ${eventId}: ${lot.status} -> ${status} (${soldCount}/${lot.totalVacancies ?? '∞'})`,
          );
        }
      }
      if (status === LotStatus.ACTIVE) activeLot = current;
      result.push(current);
    }

    return { lots: result, activeLot };
  }

  // ------------------------------------------------------------- pagamento

  /**
   * Confirma a inscrição de um pagamento aprovado. Chame dentro da transação
   * que marca o Payment como PAID.
   *
   * Se a reserva já tinha expirado, a inscrição é reativada desde que ainda
   * haja vaga. Sem vaga, devolve `SOLD_OUT`: o pagamento continua PAID, a
   * inscrição continua cancelada e o valor precisa ser estornado.
   */
  async confirmPaid(
    tx: Tx,
    registrationId: string,
    amountCents: number,
    now: Date = new Date(),
  ): Promise<ConfirmPaidResult> {
    const found = await tx.registration.findUnique({
      where: { id: registrationId },
      select: { eventId: true },
    });
    if (!found) return { confirmed: false, reason: 'NOT_FOUND' };

    await this.lockEvent(tx, found.eventId);
    const registration = await tx.registration.findUniqueOrThrow({
      where: { id: registrationId },
    });

    if (
      registration.status === RegistrationStatus.CONFIRMED ||
      registration.status === RegistrationStatus.COMPLETED ||
      registration.status === RegistrationStatus.PAST
    ) {
      return { confirmed: true, reactivated: false };
    }

    let reactivated = false;
    let lotId = registration.lotId;

    if (registration.status === RegistrationStatus.CANCELLED) {
      // Cancelada pelo atleta ou pelo organizador: pagamento tardio não reabre.
      if (!registration.expiredAt) return { confirmed: false, reason: 'CANCELLED' };

      const other = await tx.registration.findFirst({
        where: {
          id: { not: registration.id },
          userId: registration.userId,
          eventId: registration.eventId,
          status: { in: OCCUPYING_STATUSES },
        },
        select: { id: true },
      });
      if (other) return { confirmed: false, reason: 'DUPLICATE' };

      if (!registration.distanceId) return { confirmed: false, reason: 'SOLD_OUT' };
      try {
        const claim = await this.claimVacancy(
          tx,
          { eventId: registration.eventId, distanceId: registration.distanceId },
          now,
        );
        lotId = claim.lotId ?? registration.lotId;
      } catch (error) {
        if (error instanceof VacancyUnavailableError) {
          return { confirmed: false, reason: 'SOLD_OUT' };
        }
        throw error;
      }
      reactivated = true;
    }

    await tx.registration.update({
      where: { id: registration.id },
      data: {
        status: RegistrationStatus.CONFIRMED,
        pricePaidCents: amountCents,
        paidAt: now,
        lotId,
        expiresAt: null,
        expiredAt: null,
        cancelledAt: null,
      },
    });
    await this.syncLots(tx, registration.eventId, now);
    return { confirmed: true, reactivated };
  }

  // ------------------------------------------------------------------ jobs

  /**
   * Cancela as inscrições PENDING_PAYMENT cujo prazo venceu e libera as vagas.
   * A cobrança pendente vira CANCELLED. Devolve quantas inscrições expiraram.
   */
  async expireDueRegistrations(now: Date = new Date()): Promise<number> {
    const due = await this.prisma.registration.findMany({
      where: {
        status: RegistrationStatus.PENDING_PAYMENT,
        expiresAt: { lte: now },
      },
      select: { id: true, eventId: true },
      orderBy: { expiresAt: 'asc' },
      take: EXPIRE_BATCH_SIZE,
    });
    if (due.length === 0) return 0;

    const byEvent = new Map<string, string[]>();
    for (const row of due) {
      byEvent.set(row.eventId, [...(byEvent.get(row.eventId) ?? []), row.id]);
    }

    let expired = 0;
    for (const [eventId, ids] of byEvent) {
      try {
        expired += await this.prisma.$transaction(async (tx) => {
          await this.lockEvent(tx, eventId);
          // Relê com o evento travado: um pagamento pode ter confirmado no meio.
          const rows = await tx.registration.findMany({
            where: {
              id: { in: ids },
              status: RegistrationStatus.PENDING_PAYMENT,
              expiresAt: { lte: now },
              OR: [
                { payment: null },
                { payment: { status: { not: PaymentStatus.PAID } } },
              ],
            },
            select: { id: true },
          });
          const expiring = rows.map((row) => row.id);
          if (expiring.length === 0) return 0;

          await tx.registration.updateMany({
            where: { id: { in: expiring } },
            data: {
              status: RegistrationStatus.CANCELLED,
              cancelledAt: now,
              expiredAt: now,
            },
          });
          await tx.payment.updateMany({
            where: {
              registrationId: { in: expiring },
              status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
            },
            data: { status: PaymentStatus.CANCELLED },
          });
          await this.syncLots(tx, eventId, now);
          return expiring.length;
        });
      } catch (error) {
        this.logger.error(
          `Falha ao expirar inscrições do evento ${eventId}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    return expired;
  }

  /** Vira os lotes que venceram por data ou que já podem abrir. Devolve quantos eventos mudaram. */
  async rolloverDueLots(now: Date = new Date()): Promise<number> {
    const candidates = await this.prisma.eventLot.findMany({
      where: {
        event: { deletedAt: null },
        OR: [
          { status: LotStatus.ACTIVE, endsAt: { lte: now } },
          {
            status: LotStatus.SCHEDULED,
            event: { lots: { none: { status: LotStatus.ACTIVE } } },
            OR: [{ startsAt: null }, { startsAt: { lte: now } }],
          },
        ],
      },
      select: { eventId: true },
      distinct: ['eventId'],
    });

    let changed = 0;
    for (const { eventId } of candidates) {
      try {
        const didChange = await this.prisma.$transaction(async (tx) => {
          await this.lockEvent(tx, eventId);
          const before = await tx.eventLot.findMany({
            where: { eventId },
            select: { id: true, status: true },
          });
          const { lots } = await this.syncLots(tx, eventId, now);
          return lots.some(
            (lot) => before.find((row) => row.id === lot.id)?.status !== lot.status,
          );
        });
        if (didChange) changed += 1;
      } catch (error) {
        this.logger.error(
          `Falha ao virar lote do evento ${eventId}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    return changed;
  }

  private numberEnv(key: string, fallback: number): number {
    const raw = this.config.get<string | number>(key);
    const value = raw == null || raw === '' ? NaN : Number(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }
}
