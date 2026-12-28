import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EventStatus, LotStatus, RegistrationStatus } from '@prisma/client';
import { createConfigMock } from '../../testing/config-mock';
import {
  asPrismaService,
  createPrismaMock,
  PrismaMock,
} from '../../testing/prisma-mock';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { RefundsService } from '../payments/refunds/refunds.service';
import { ReservationService } from '../reservations/reservation.service';
import { RegistrationsService } from './registrations.service';

const athlete: AuthenticatedUser = {
  id: 'user-1',
  email: 'atleta@teste.com',
  role: 'ATHLETE',
  sessionId: 'sessao-1',
};
const dto = { eventId: 'ev-1', distanceId: 'dist-1', waiverAccepted: true };

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ev-1',
    title: 'Corrida Teste',
    status: EventStatus.PUBLISHED,
    registrationOpensAt: null,
    registrationClosesAt: null,
    distances: [{ id: 'dist-1', label: '10 km', priceCents: 10000 }],
    ...overrides,
  };
}

describe('RegistrationsService', () => {
  let prisma: PrismaMock;
  let service: RegistrationsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RegistrationsService(
      asPrismaService(prisma),
      new ReservationService(asPrismaService(prisma), createConfigMock()),
      {} as unknown as RefundsService,
    );
    prisma.event.findUnique.mockResolvedValue(eventRow());
    prisma.registration.findFirst.mockResolvedValue(null);
    // Lidos pela reserva dentro da transação travada: percurso sem limite,
    // evento sem lotes.
    prisma.eventDistance.findFirst.mockResolvedValue({
      id: 'dist-1',
      totalVacancies: null,
    });
    prisma.registration.count.mockResolvedValue(0);
    prisma.registration.groupBy.mockResolvedValue([]);
    prisma.eventLot.findMany.mockResolvedValue([]);
  });

  describe('criar inscrição pelo app', () => {
    const past = new Date(Date.now() - 86_400_000);
    const future = new Date(Date.now() + 86_400_000);

    it.each<[string, Record<string, unknown> | null, unknown]>([
      ['evento inexistente', null, NotFoundException],
      ['evento em rascunho', { status: EventStatus.DRAFT }, NotFoundException],
      ['evento cancelado', { status: EventStatus.CANCELLED }, NotFoundException],
      ['inscrições ainda não abertas', { registrationOpensAt: future }, BadRequestException],
      ['inscrições encerradas', { registrationClosesAt: past }, BadRequestException],
      ['distância de outro evento', { distances: [] }, BadRequestException],
    ])('recusa: %s', async (_caso, overrides, error) => {
      prisma.event.findUnique.mockResolvedValue(overrides && eventRow(overrides));
      await expect(service.create(athlete, dto)).rejects.toThrow(
        error as typeof Error,
      );
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it('ignora o lote enviado pelo app e usa o lote aberto', async () => {
      prisma.eventLot.findMany.mockResolvedValue([
        {
          id: 'lote-aberto',
          number: 1,
          status: LotStatus.ACTIVE,
          startsAt: null,
          endsAt: null,
          totalVacancies: null,
          soldCount: 0,
        },
      ]);
      prisma.registration.create.mockRejectedValue(new Error('parar aqui'));
      await expect(
        service.create(athlete, { ...dto, lotId: 'lote-de-outro-evento' }),
      ).rejects.toThrow('parar aqui');
      expect(prisma.registration.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ lotId: 'lote-aberto' }),
        }),
      );
    });

    it('recusa segunda inscrição ativa do mesmo atleta no evento', async () => {
      prisma.registration.findFirst.mockResolvedValue({ id: 'reg-antiga' });
      await expect(service.create(athlete, dto)).rejects.toThrow(ConflictException);
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it('cria a inscrição aguardando pagamento, sem valor pago', async () => {
      prisma.registration.create.mockRejectedValue(new Error('parar aqui'));
      await expect(service.create(athlete, dto)).rejects.toThrow('parar aqui');
      expect(prisma.registration.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: athlete.id,
            eventId: 'ev-1',
            distanceId: 'dist-1',
            status: RegistrationStatus.PENDING_PAYMENT,
            pricePaidCents: 0,
            qrCode: expect.stringMatching(/^BV-[0-9A-F]{8}$/),
            expiresAt: expect.any(Date),
          }),
        }),
      );
    });

    it('trava o evento antes de conferir duplicidade e vaga', async () => {
      prisma.registration.create.mockRejectedValue(new Error('parar aqui'));
      await expect(service.create(athlete, dto)).rejects.toThrow('parar aqui');
      expect(String(prisma.$queryRaw.mock.calls[0][0].join('?'))).toContain(
        'FOR UPDATE',
      );
      const lockOrder = prisma.$queryRaw.mock.invocationCallOrder[0];
      expect(lockOrder).toBeLessThan(
        prisma.registration.findFirst.mock.invocationCallOrder[0],
      );
      expect(lockOrder).toBeLessThan(
        prisma.registration.count.mock.invocationCallOrder[0] ?? Infinity,
      );
    });

    it('recusa a inscrição quando o percurso está lotado, contando pendentes', async () => {
      prisma.eventDistance.findFirst.mockResolvedValue({
        id: 'dist-1',
        totalVacancies: 50,
      });
      prisma.registration.count.mockResolvedValue(50);
      await expect(service.create(athlete, dto)).rejects.toMatchObject({
        response: { code: 'DISTANCE_SOLD_OUT' },
      });
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it('recusa a inscrição quando o evento tem lotes e nenhum está aberto', async () => {
      prisma.eventLot.findMany.mockResolvedValue([
        {
          id: 'lote-1',
          number: 1,
          status: LotStatus.CLOSED,
          startsAt: null,
          endsAt: null,
          totalVacancies: 10,
          soldCount: 10,
        },
      ]);
      prisma.registration.groupBy.mockResolvedValue([
        { lotId: 'lote-1', _count: { _all: 10 } },
      ]);
      await expect(service.create(athlete, dto)).rejects.toMatchObject({
        response: { code: 'LOT_UNAVAILABLE' },
      });
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });
  });

  describe('dono da inscrição', () => {
    it.each<[string, (s: RegistrationsService) => Promise<unknown>]>([
      ['ver', (s) => s.findOne(athlete, 'reg-de-outro')],
      ['cancelar', (s) => s.cancel(athlete, 'reg-de-outro', {})],
    ])('não deixa %s a inscrição de outro atleta', async (_acao, call) => {
      await expect(call(service)).rejects.toThrow(NotFoundException);
      expect(prisma.registration.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'reg-de-outro', userId: athlete.id },
        }),
      );
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });

    it('não deixa cancelar inscrição já concluída', async () => {
      prisma.registration.findFirst.mockResolvedValue({
        id: 'reg-1',
        status: RegistrationStatus.COMPLETED,
      });
      await expect(service.cancel(athlete, 'reg-1', {})).rejects.toThrow(
        'Inscrição não pode ser cancelada',
      );
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });
  });
});
