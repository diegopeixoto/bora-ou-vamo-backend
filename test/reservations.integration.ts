/**
 * Teste de integração das regras de vaga (reserva com prazo, limite por
 * percurso sob concorrência e virada de lote). Precisa de um Postgres com as
 * migrations aplicadas:
 *
 *   DATABASE_URL=postgresql://... npx prisma migrate deploy
 *   DATABASE_URL=postgresql://... npm run test:reservations
 *
 * Use um banco descartável: o teste cria e apaga os próprios dados.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import {
  EventModality,
  EventStatus,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  PrismaClient,
  RegistrationStatus,
} from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthenticatedUser } from '../src/modules/auth/types/auth.types';
import { SandboxGateway } from '../src/modules/payments/gateway/sandbox.gateway';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { loadEventAvailability } from '../src/modules/reservations/availability';
import { RegistrationsService } from '../src/modules/registrations/registrations.service';
import { ReservationService } from '../src/modules/reservations/reservation.service';

const prisma = new PrismaClient();
const reservations = new ReservationService(
  prisma as unknown as PrismaService,
  new ConfigService(),
);
const registrations = new RegistrationsService(
  prisma as unknown as PrismaService,
  reservations,
);
const emailsSent: string[] = [];
const payments = new PaymentsService(
  prisma as unknown as PrismaService,
  new ConfigService(),
  {
    sendByKey: ({ to }: { to: string }) => {
      emailsSent.push(to);
      return Promise.resolve();
    },
  } as never,
  {
    webOrigin: () => 'http://localhost',
    sendPasswordSetupEmail: () => Promise.resolve('http://localhost/senha'),
  } as never,
  reservations,
  new SandboxGateway(true),
);

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const organizationIds: string[] = [];
const userIds: string[] = [];

async function createUser(): Promise<AuthenticatedUser> {
  const id = randomUUID();
  const user = await prisma.user.create({
    data: { id, email: `teste-${id}@example.com` },
  });
  userIds.push(user.id);
  return { id: user.id, email: user.email, role: user.role, sessionId: 'teste' };
}

async function createEvent(options: {
  distanceVacancies: number | null;
  lots?: Array<{
    number: number;
    priceCents: number;
    totalVacancies?: number;
    startsAt?: Date;
    endsAt?: Date;
    status?: LotStatus;
  }>;
}) {
  const organization = await prisma.organization.create({
    data: {
      name: 'Organização de teste',
      cnpj: randomUUID(),
      email: 'org@example.com',
    },
  });
  organizationIds.push(organization.id);
  return prisma.event.create({
    data: {
      organizationId: organization.id,
      slug: `evento-${randomUUID()}`,
      title: 'Evento de teste',
      modality: EventModality.ROAD_RUN,
      status: EventStatus.PUBLISHED,
      startsAt: new Date(Date.now() + 30 * DAY),
      city: 'Salvador',
      state: 'BA',
      distances: {
        create: [
          { label: '5K', priceCents: 9900, totalVacancies: options.distanceVacancies },
          { label: '10K', priceCents: 9900, totalVacancies: null },
        ],
      },
      lots: { create: options.lots ?? [] },
    },
    include: {
      distances: { orderBy: { label: 'desc' } },
      lots: { orderBy: { number: 'asc' } },
    },
  });
}

function register(user: AuthenticatedUser, eventId: string, distanceId: string) {
  return registrations.create(user, { eventId, distanceId } as never);
}

/** Roda o job de expiração e devolve quantas inscrições deste evento já caíram por prazo. */
async function expireAndCount(eventId: string, now: Date) {
  await reservations.expireDueRegistrations(now);
  return prisma.registration.count({
    where: { eventId, expiredAt: { not: null } },
  });
}

async function lotsOf(eventId: string) {
  return prisma.eventLot.findMany({ where: { eventId }, orderBy: { number: 'asc' } });
}

const tests: Array<[string, () => Promise<void>]> = [
  [
    'limite por percurso resiste a 20 compras simultâneas',
    async () => {
      const event = await createEvent({ distanceVacancies: 5 });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const users = await Promise.all(Array.from({ length: 20 }, createUser));

      const results = await Promise.allSettled(
        users.map((user) => register(user, event.id, fiveK.id)),
      );
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      assert.equal(ok, 5, 'só 5 inscrições podem entrar');
      assert.equal(
        await prisma.registration.count({ where: { distanceId: fiveK.id } }),
        5,
      );

      // O outro percurso não tem limite e continua vendendo.
      const tenK = event.distances.find((d) => d.label === '10K')!;
      await register(await createUser(), event.id, tenK.id);
    },
  ],
  [
    'pendente vencida é cancelada, a cobrança cai e a vaga volta',
    async () => {
      const event = await createEvent({
        distanceVacancies: 1,
        lots: [{ number: 1, priceCents: 9900, totalVacancies: 10 }],
      });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const first = await register(await createUser(), event.id, fiveK.id);
      await prisma.payment.create({
        data: {
          registrationId: first.id,
          method: PaymentMethod.PIX,
          amountCents: 9900,
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal((await lotsOf(event.id))[0].soldCount, 1);

      await assert.rejects(register(await createUser(), event.id, fiveK.id));

      // Antes do prazo nada muda; depois do prazo a inscrição cai.
      assert.equal(await expireAndCount(event.id, new Date()), 0);
      const later = new Date(Date.now() + 16 * MINUTE);
      assert.equal(await expireAndCount(event.id, later), 1);

      const expired = await prisma.registration.findUniqueOrThrow({
        where: { id: first.id },
        include: { payment: true },
      });
      assert.equal(expired.status, RegistrationStatus.CANCELLED);
      assert.ok(expired.expiredAt);
      assert.equal(expired.payment?.status, PaymentStatus.CANCELLED);
      assert.equal((await lotsOf(event.id))[0].soldCount, 0);

      await register(await createUser(), event.id, fiveK.id);
    },
  ],
  [
    'inscrição confirmada ou com boleto no prazo não expira',
    async () => {
      const event = await createEvent({ distanceVacancies: null });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const paid = await register(await createUser(), event.id, fiveK.id);
      const boleto = await register(await createUser(), event.id, fiveK.id);

      await prisma.$transaction((tx) => reservations.confirmPaid(tx, paid.id, 9900));
      await prisma.$transaction((tx) =>
        reservations.extendHoldForPayment(tx, boleto.id, PaymentMethod.BOLETO),
      );

      const later = new Date(Date.now() + 2 * DAY);
      assert.equal(await expireAndCount(event.id, later), 0);
      assert.equal(
        await expireAndCount(event.id, new Date(Date.now() + 6 * DAY)),
        1,
      );
      const confirmed = await prisma.registration.findUniqueOrThrow({
        where: { id: paid.id },
      });
      assert.equal(confirmed.status, RegistrationStatus.CONFIRMED);
      assert.equal(confirmed.expiresAt, null);
    },
  ],
  [
    'lote vira quando esgota e a venda para quando acaba o último',
    async () => {
      const event = await createEvent({
        distanceVacancies: null,
        lots: [
          { number: 1, priceCents: 9900, totalVacancies: 2 },
          { number: 2, priceCents: 12900, totalVacancies: 1 },
        ],
      });
      const tenK = event.distances.find((d) => d.label === '10K')!;
      const [lot1, lot2] = event.lots;

      const a = await register(await createUser(), event.id, tenK.id);
      assert.equal(a.lotId, lot1.id);
      assert.equal((await lotsOf(event.id))[0].status, LotStatus.ACTIVE);

      const b = await register(await createUser(), event.id, tenK.id);
      assert.equal(b.lotId, lot1.id);
      let lots = await lotsOf(event.id);
      assert.deepEqual(
        lots.map((l) => [l.status, l.soldCount]),
        [
          [LotStatus.CLOSED, 2],
          [LotStatus.ACTIVE, 0],
        ],
      );

      const c = await register(await createUser(), event.id, tenK.id);
      assert.equal(c.lotId, lot2.id);
      lots = await lotsOf(event.id);
      assert.deepEqual(
        lots.map((l) => [l.status, l.soldCount]),
        [
          [LotStatus.CLOSED, 2],
          [LotStatus.CLOSED, 1],
        ],
      );
      await assert.rejects(register(await createUser(), event.id, tenK.id));
    },
  ],
  [
    'lote vira por data no job e respeita a data de início do próximo',
    async () => {
      const now = Date.now();
      const event = await createEvent({
        distanceVacancies: null,
        lots: [
          {
            number: 1,
            priceCents: 9900,
            endsAt: new Date(now + 1 * DAY),
            status: LotStatus.ACTIVE,
          },
          { number: 2, priceCents: 12900, startsAt: new Date(now + 3 * DAY) },
          { number: 3, priceCents: 14900 },
        ],
      });

      await reservations.rolloverDueLots(new Date(now + 2 * DAY));
      assert.deepEqual(
        (await lotsOf(event.id)).map((l) => l.status),
        [LotStatus.CLOSED, LotStatus.SCHEDULED, LotStatus.SCHEDULED],
        'entre o fim do lote 1 e o início do lote 2 não há lote aberto',
      );

      await reservations.rolloverDueLots(new Date(now + 4 * DAY));
      assert.deepEqual(
        (await lotsOf(event.id)).map((l) => l.status),
        [LotStatus.CLOSED, LotStatus.ACTIVE, LotStatus.SCHEDULED],
      );
    },
  ],
  [
    'pagamento depois da expiração reativa se há vaga e recusa se esgotou',
    async () => {
      const event = await createEvent({ distanceVacancies: 1 });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const late = await register(await createUser(), event.id, fiveK.id);
      const later = new Date(Date.now() + 16 * MINUTE);
      await reservations.expireDueRegistrations(later);

      // Vaga ainda livre: o pagamento tardio reativa a inscrição.
      const revived = await prisma.$transaction((tx) =>
        reservations.confirmPaid(tx, late.id, 9900),
      );
      assert.deepEqual(revived, { confirmed: true, reactivated: true });

      // Segundo cenário: outra pessoa ocupou a vaga antes do pagamento tardio.
      const event2 = await createEvent({ distanceVacancies: 1 });
      const fiveK2 = event2.distances.find((d) => d.label === '5K')!;
      const late2 = await register(await createUser(), event2.id, fiveK2.id);
      await reservations.expireDueRegistrations(later);
      await register(await createUser(), event2.id, fiveK2.id);

      const refused = await prisma.$transaction((tx) =>
        reservations.confirmPaid(tx, late2.id, 9900),
      );
      assert.deepEqual(refused, { confirmed: false, reason: 'SOLD_OUT' });
      const still = await prisma.registration.findUniqueOrThrow({
        where: { id: late2.id },
      });
      assert.equal(still.status, RegistrationStatus.CANCELLED);
    },
  ],
  [
    'cancelamento pelo atleta devolve a vaga e não é reaberto por pagamento',
    async () => {
      const event = await createEvent({
        distanceVacancies: 1,
        lots: [{ number: 1, priceCents: 9900, totalVacancies: 5 }],
      });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const user = await createUser();
      const row = await register(user, event.id, fiveK.id);
      await registrations.cancel(user, row.id, {} as never);
      assert.equal((await lotsOf(event.id))[0].soldCount, 0);

      const result = await prisma.$transaction((tx) =>
        reservations.confirmPaid(tx, row.id, 9900),
      );
      assert.deepEqual(result, { confirmed: false, reason: 'CANCELLED' });
      await register(await createUser(), event.id, fiveK.id);
    },
  ],
  [
    'checkout grava o prazo do meio de pagamento e o pagamento confirma a inscrição',
    async () => {
      const event = await createEvent({
        distanceVacancies: 3,
        lots: [{ number: 1, priceCents: 9900, totalVacancies: 3 }],
      });
      await prisma.event.update({
        where: { id: event.id },
        data: { acceptBoleto: true },
      });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const user = await createUser();
      const row = await register(user, event.id, fiveK.id);

      const pix = await payments.checkout(
        user,
        { registrationId: row.id, method: PaymentMethod.PIX } as never,
        randomUUID(),
      );
      let stored = await prisma.registration.findUniqueOrThrow({ where: { id: row.id } });
      const pixHold = stored.expiresAt!.getTime() - Date.now();
      assert.ok(pixHold > 19 * MINUTE && pixHold <= 20 * MINUTE, 'Pix segura 20 min');

      const boleto = await payments.checkout(
        user,
        { registrationId: row.id, method: PaymentMethod.BOLETO } as never,
        randomUUID(),
      );
      assert.notEqual(boleto.id, pix.id);
      stored = await prisma.registration.findUniqueOrThrow({ where: { id: row.id } });
      const boletoHold = stored.expiresAt!.getTime() - Date.now();
      assert.ok(boletoHold > 4.9 * DAY && boletoHold <= 5 * DAY, 'boleto segura 5 dias');

      const before = emailsSent.length;
      assert.deepEqual(await payments.applyGatewayStatus(boleto.id, 'paid'), {
        changed: true,
      });
      stored = await prisma.registration.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(stored.status, RegistrationStatus.CONFIRMED);
      assert.equal(stored.pricePaidCents, boleto.amountCents);
      assert.equal(emailsSent.length, before + 1);
    },
  ],
  [
    'pagamento tardio sem vaga fica PAID marcado para estorno e não confirma',
    async () => {
      const event = await createEvent({ distanceVacancies: 1 });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const user = await createUser();
      const row = await register(user, event.id, fiveK.id);
      const pix = await payments.checkout(
        user,
        { registrationId: row.id, method: PaymentMethod.PIX } as never,
        randomUUID(),
      );
      assert.equal(await expireAndCount(event.id, new Date(Date.now() + 21 * MINUTE)), 1);
      await register(await createUser(), event.id, fiveK.id);

      const before = emailsSent.length;
      assert.deepEqual(await payments.applyGatewayStatus(pix.id, 'paid'), {
        changed: false,
      });
      const payment = await prisma.payment.findUniqueOrThrow({
        where: { id: pix.id },
        include: { registration: true },
      });
      assert.equal(payment.status, PaymentStatus.PAID);
      assert.equal(payment.failureReason, 'refund_due:SOLD_OUT');
      assert.equal(payment.registration.status, RegistrationStatus.CANCELLED);
      assert.equal(emailsSent.length, before, 'sem e-mail de confirmação');
    },
  ],
  [
    'vagas exibidas batem com o que a compra aceita',
    async () => {
      const event = await createEvent({
        distanceVacancies: 2,
        lots: [
          { number: 1, priceCents: 9900, totalVacancies: 3 },
          { number: 2, priceCents: 12900, totalVacancies: 1 },
        ],
      });
      const fiveK = event.distances.find((d) => d.label === '5K')!;
      const tenK = event.distances.find((d) => d.label === '10K')!;
      const read = async () => {
        const fresh = await prisma.event.findUniqueOrThrow({
          where: { id: event.id },
          include: { distances: true, lots: true },
        });
        const a = await loadEventAvailability(prisma, fresh);
        return [a.remainingSpots, a.byDistance.get(fiveK.id), a.byDistance.get(tenK.id)];
      };

      // 5K tem 2 vagas, 10K não tem limite, os lotes somam 4.
      assert.deepEqual(await read(), [4, 2, 4]);

      // Pendente (ainda não paga) já ocupa vaga na vitrine.
      await register(await createUser(), event.id, fiveK.id);
      assert.deepEqual(await read(), [3, 1, 3]);
      await register(await createUser(), event.id, fiveK.id);
      assert.deepEqual(await read(), [2, 0, 2]);
      await assert.rejects(register(await createUser(), event.id, fiveK.id));

      await register(await createUser(), event.id, tenK.id);
      await register(await createUser(), event.id, tenK.id);
      assert.deepEqual(await read(), [0, 0, 0]);
      await assert.rejects(register(await createUser(), event.id, tenK.id));
    },
  ],
  [
    'cobrança usa o preço do lote em que a inscrição entrou',
    async () => {
      const event = await createEvent({
        distanceVacancies: null,
        lots: [
          { number: 1, priceCents: 7900, totalVacancies: 1 },
          { number: 2, priceCents: 12900 },
        ],
      });
      const tenK = event.distances.find((d) => d.label === '10K')!;
      const quote = () =>
        payments.computeCheckoutQuote(event.id, tenK.id, PaymentMethod.PIX);

      // O percurso está com R$ 99; quem manda é o lote aberto.
      await reservations.rolloverDueLots();
      assert.equal((await quote()).totalCents, 7900);

      const first = await createUser();
      const firstRow = await register(first, event.id, tenK.id);
      // O lote 1 esgotou com essa inscrição: a vitrine já cota o lote 2...
      assert.equal((await quote()).totalCents, 12900);
      // ...mas quem entrou no lote 1 paga o lote 1, e no cartão soma a taxa.
      const paidFirst = await payments.checkout(
        first,
        { registrationId: firstRow.id, method: PaymentMethod.PIX } as never,
        randomUUID(),
      );
      assert.equal(paidFirst.amountCents, 7900);

      const second = await createUser();
      const secondRow = await register(second, event.id, tenK.id);
      const paidSecond = await payments.checkout(
        second,
        { registrationId: secondRow.id, method: PaymentMethod.PIX } as never,
        randomUUID(),
      );
      assert.equal(paidSecond.amountCents, 12900);

      // Evento sem lotes continua cobrando o preço do percurso.
      const plain = await createEvent({ distanceVacancies: null });
      const plainQuote = await payments.computeCheckoutQuote(
        plain.id,
        plain.distances[0].id,
        PaymentMethod.PIX,
      );
      assert.equal(plainQuote.totalCents, 9900);
    },
  ],
];

async function main() {
  let failed = 0;
  try {
    for (const [name, run] of tests) {
      try {
        await run();
        console.log(`ok   ${name}`);
      } catch (error) {
        failed += 1;
        console.error(`FAIL ${name}`);
        console.error(error);
      }
    }
  } finally {
    await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
  console.log(`${tests.length - failed} de ${tests.length} passaram`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
