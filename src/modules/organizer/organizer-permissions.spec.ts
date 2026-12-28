import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EventStatus } from '@prisma/client';
import {
  asPrismaService,
  createPrismaMock,
  PrismaMock,
} from '../../testing/prisma-mock';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { EmailService } from '../email/email.service';
import { RefundsService } from '../payments/refunds/refunds.service';
import { createConfigMock } from '../../testing/config-mock';
import { ReservationService } from '../reservations/reservation.service';
import { OrganizerService } from './organizer.service';

const organizer: AuthenticatedUser = {
  id: 'user-a',
  email: 'produtor@a.com',
  role: 'ORGANIZER',
  sessionId: 'sessao-1',
};
const FOREIGN_EVENT = 'evento-da-org-b';

describe('OrganizerService: isolamento entre organizações', () => {
  let prisma: PrismaMock;
  let service: OrganizerService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new OrganizerService(
      asPrismaService(prisma),
      { sendByKey: jest.fn() } as unknown as EmailService,
      new ReservationService(asPrismaService(prisma), createConfigMock()),
      {} as unknown as RefundsService,
    );
    prisma.organizationMember.findFirst.mockResolvedValue({
      userId: organizer.id,
      organizationId: 'org-a',
    });
    // O evento existe, mas pertence a outra organização: a busca filtrada
    // pela organização do usuário não encontra nada.
    prisma.event.findFirst.mockImplementation(
      ({ where }: { where: { organizationId?: string } }) =>
        Promise.resolve(
          where.organizationId === undefined
            ? {
                id: FOREIGN_EVENT,
                organizationId: 'org-b',
                status: EventStatus.PUBLISHED,
              }
            : null,
        ),
    );
  });

  function expectNoRegistrationAccess() {
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
    expect(prisma.registration.findFirst).not.toHaveBeenCalled();
    expect(prisma.registration.count).not.toHaveBeenCalled();
    expect(prisma.registration.update).not.toHaveBeenCalled();
  }

  it.each<[string, (s: OrganizerService) => Promise<unknown>]>([
    ['listar inscritos', (s) => s.listRegistrations(organizer, FOREIGN_EVENT, {})],
    ['exportar inscritos', (s) => s.exportRegistrations(organizer, FOREIGN_EVENT)],
    ['ver progresso do check-in', (s) => s.checkInProgress(organizer, FOREIGN_EVENT)],
    [
      'fazer check-in por QR',
      (s) => s.checkInByQr(organizer, FOREIGN_EVENT, { qrCode: 'BV-ABCD1234' }),
    ],
    [
      'fazer check-in manual',
      (s) => s.checkInManual(organizer, FOREIGN_EVENT, { bib: '101' }),
    ],
    [
      'definir número de peito',
      (s) => s.setRegistrationBib(organizer, FOREIGN_EVENT, 'reg-1', { bib: '101' }),
    ],
  ])('não deixa %s em evento de outra organização', async (_acao, call) => {
    await expect(call(service)).rejects.toThrow(NotFoundException);
    expect(prisma.event.findFirst).toHaveBeenCalledWith({
      where: { id: FOREIGN_EVENT, organizationId: 'org-a', deletedAt: null },
    });
    expectNoRegistrationAccess();
  });

  it('não deixa ver o detalhe de evento de outra organização', async () => {
    await expect(service.findOneEvent(organizer, FOREIGN_EVENT)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.event.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-a' }),
      }),
    );
  });

  it('não deixa cancelar evento de outra organização', async () => {
    await expect(service.cancelEvent(organizer, FOREIGN_EVENT)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it('não deixa editar cupom de outra organização', async () => {
    prisma.coupon.findFirst.mockResolvedValue(null);
    await expect(
      service.updateCoupon(organizer, 'cupom-da-org-b', { active: false }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.coupon.findFirst).toHaveBeenCalledWith({
      where: { id: 'cupom-da-org-b', organizationId: 'org-a' },
    });
    expect(prisma.coupon.update).not.toHaveBeenCalled();
  });

  it('não deixa apontar um cupom para evento de outra organização', async () => {
    prisma.coupon.findFirst.mockResolvedValue({
      id: 'cupom-a',
      code: 'BORA10',
      organizationId: 'org-a',
    });
    await expect(
      service.updateCoupon(organizer, 'cupom-a', { eventId: FOREIGN_EVENT }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.coupon.update).not.toHaveBeenCalled();
  });

  it('bloqueia organizador sem organização', async () => {
    prisma.organizationMember.findFirst.mockResolvedValue(null);
    await expect(
      service.listRegistrations(organizer, FOREIGN_EVENT, {}),
    ).rejects.toThrow('Organização não encontrada para este usuário');
    expect(prisma.event.findFirst).not.toHaveBeenCalled();
  });
});
