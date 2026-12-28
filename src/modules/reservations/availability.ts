import { LotStatus, Prisma, PrismaClient } from '@prisma/client';
import { OCCUPYING_STATUSES } from './reservation.service';

type Db = PrismaClient | Prisma.TransactionClient;

export interface EventAvailability {
  /** Vagas que ainda podem ser compradas no evento; `null` = sem limite. */
  remainingSpots: number | null;
  /** Vagas por percurso, já limitadas pelo que resta nos lotes; `null` = sem limite. */
  byDistance: Map<string, number | null>;
}

const minDefined = (a: number | null, b: number | null) =>
  a == null ? b : b == null ? a : Math.min(a, b);

/**
 * Vagas que a compra realmente aceita, para exibição. Usa a mesma conta da
 * reserva (`claimVacancy`): pendentes dentro do prazo ocupam vaga, cada
 * percurso tem o próprio limite e evento com lotes só vende em lote aberto.
 */
export async function loadEventAvailability(
  db: Db,
  event: {
    id: string;
    distances: Array<{ id: string; totalVacancies: number | null }>;
    lots: Array<{ id: string; status: LotStatus; totalVacancies: number | null }>;
  },
): Promise<EventAvailability> {
  const [byDistanceRows, byLotRows] = await Promise.all([
    db.registration.groupBy({
      by: ['distanceId'],
      where: { eventId: event.id, status: { in: OCCUPYING_STATUSES } },
      _count: { _all: true },
    }),
    event.lots.length > 0
      ? db.registration.groupBy({
          by: ['lotId'],
          where: { eventId: event.id, status: { in: OCCUPYING_STATUSES } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const occupiedByDistance = new Map(
    byDistanceRows.map((row) => [row.distanceId, row._count._all]),
  );
  const occupiedByLot = new Map(byLotRows.map((row) => [row.lotId, row._count._all]));

  // O que resta nos lotes que ainda podem vender (o aberto e os agendados).
  let lotRemaining: number | null = null;
  if (event.lots.length > 0) {
    const sellable = event.lots.filter((lot) => lot.status !== LotStatus.CLOSED);
    lotRemaining = sellable.some((lot) => lot.totalVacancies == null)
      ? null
      : sellable.reduce(
          (sum, lot) =>
            sum + Math.max((lot.totalVacancies ?? 0) - (occupiedByLot.get(lot.id) ?? 0), 0),
          0,
        );
  }

  const byDistance = new Map<string, number | null>();
  let distanceTotal: number | null = 0;
  for (const distance of event.distances) {
    const own =
      distance.totalVacancies == null
        ? null
        : Math.max(distance.totalVacancies - (occupiedByDistance.get(distance.id) ?? 0), 0);
    byDistance.set(distance.id, minDefined(own, lotRemaining));
    distanceTotal = own == null || distanceTotal == null ? null : distanceTotal + own;
  }
  if (event.distances.length === 0) distanceTotal = null;

  return { remainingSpots: minDefined(distanceTotal, lotRemaining), byDistance };
}
