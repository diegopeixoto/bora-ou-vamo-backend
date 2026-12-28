import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CouponType,
  EventStatus,
  PaymentMethod,
  PaymentStatus,
  RegistrationStatus,
} from '@prisma/client';
import { createHmac } from 'crypto';
import { createConfigMock } from '../../testing/config-mock';
import {
  asPrismaService,
  createPrismaMock,
  PrismaMock,
} from '../../testing/prisma-mock';
import { AuthService } from '../auth/auth.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { EmailService } from '../email/email.service';
import { assignBibIfNeeded } from '../registrations/bib-assignment';
import { ReservationService } from '../reservations/reservation.service';
import { SandboxGateway } from './gateway/sandbox.gateway';
import { PaymentsService } from './payments.service';

jest.mock('../registrations/bib-assignment', () => ({
  assignBibIfNeeded: jest.fn(),
}));

const WEBHOOK_SECRET = 'segredo-de-teste';
const athlete: AuthenticatedUser = {
  id: 'user-1',
  email: 'atleta@teste.com',
  role: 'ATHLETE',
  sessionId: 'sessao-1',
};

function sign(raw: Buffer, secret = WEBHOOK_SECRET) {
  return createHmac('sha256', secret).update(raw).digest('hex');
}

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-1',
    registrationId: 'reg-1',
    method: PaymentMethod.PIX,
    status: PaymentStatus.PENDING,
    amountCents: 10000,
    feeCents: 0,
    discountCents: 0,
    couponId: null,
    pixPayload: 'pix',
    boletoUrl: null,
    boletoBarcode: null,
    createdAt: new Date('2026-01-10T12:00:00Z'),
    updatedAt: new Date('2026-01-10T12:00:00Z'),
    registration: { id: 'reg-1', userId: athlete.id },
    coupon: null,
    ...overrides,
  };
}

describe('PaymentsService', () => {
  let prisma: PrismaMock;
  let emailService: { sendByKey: jest.Mock };
  let authService: { webOrigin: jest.Mock; sendPasswordSetupEmail: jest.Mock };

  function build(config: Record<string, unknown> = {}) {
    return new PaymentsService(
      asPrismaService(prisma),
      createConfigMock(config),
      emailService as unknown as EmailService,
      authService as unknown as AuthService,
      new ReservationService(asPrismaService(prisma), createConfigMock()),
      new SandboxGateway(true),
    );
  }

  beforeEach(() => {
    prisma = createPrismaMock();
    emailService = { sendByKey: jest.fn() };
    authService = {
      webOrigin: jest.fn().mockReturnValue('https://web.teste'),
      sendPasswordSetupEmail: jest.fn(),
    };
    // Sem lote aberto por padrão: vale o preço do percurso.
    prisma.eventLot.findFirst.mockResolvedValue(null);
    prisma.eventLot.findMany.mockResolvedValue([]);
  });

  describe('cálculo do valor', () => {
    function mockDistance(priceCents: number, allowCoupons = true) {
      prisma.eventDistance.findFirst.mockResolvedValue({
        id: 'dist-1',
        priceCents,
        event: { allowCoupons },
      });
      prisma.event.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        allowCoupons,
      });
    }

    function mockCoupon(coupon: Record<string, unknown> | null) {
      prisma.coupon.findFirst.mockResolvedValue(
        coupon && { id: 'cup-1', maxUses: null, usedCount: 0, ...coupon },
      );
    }

    it('não cobra taxa no PIX', async () => {
      mockDistance(10000);
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
      );
      expect(quote).toMatchObject({
        inscriptionCents: 10000,
        discountCents: 0,
        feeCents: 0,
        totalCents: 10000,
      });
    });

    it('cobra o preço do lote aberto no lugar do preço do percurso', async () => {
      mockDistance(10000);
      prisma.eventLot.findFirst.mockResolvedValue({ priceCents: 13000 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.CARD,
      );
      expect(quote).toMatchObject({ inscriptionCents: 13000, totalCents: 13800 });
      expect(prisma.eventLot.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { eventId: 'ev-1', status: 'ACTIVE' },
        }),
      );
    });

    it.each([PaymentMethod.CARD, PaymentMethod.BOLETO])(
      'cobra taxa de R$ 8,00 em %s',
      async (method) => {
        mockDistance(10000);
        const quote = await build().computeCheckoutQuote('ev-1', 'dist-1', method);
        expect(quote.feeCents).toBe(800);
        expect(quote.totalCents).toBe(10800);
      },
    );

    it('aplica cupom percentual sobre a inscrição', async () => {
      mockDistance(10000);
      mockCoupon({ type: CouponType.PERCENT, value: 10 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
        ' bora10 ',
      );
      expect(quote.discountCents).toBe(1000);
      expect(quote.totalCents).toBe(9000);
      expect(prisma.coupon.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ code: 'BORA10', active: true }),
        }),
      );
    });

    it('limita o cupom de valor fixo ao preço da inscrição, mantendo a taxa', async () => {
      mockDistance(5000);
      mockCoupon({ type: CouponType.FIXED, value: 9000 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.CARD,
        'GRANDE',
      );
      expect(quote.discountCents).toBe(5000);
      expect(quote.totalCents).toBe(800);
    });

    it('ignora cupom que já atingiu o limite de usos', async () => {
      mockDistance(10000);
      mockCoupon({ type: CouponType.PERCENT, value: 50, maxUses: 5, usedCount: 5 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
        'ESGOTADO',
      );
      expect(quote.coupon).toBeNull();
      expect(quote.totalCents).toBe(10000);
    });

    it('ignora cupom quando o evento não aceita cupons', async () => {
      mockDistance(10000, false);
      mockCoupon({ type: CouponType.PERCENT, value: 50 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
        'BORA50',
      );
      expect(quote.coupon).toBeNull();
      expect(prisma.coupon.findFirst).not.toHaveBeenCalled();
    });

    it('soma apenas os extras habilitados do checkout publicado', async () => {
      mockDistance(10000);
      prisma.eventCheckout.findUnique.mockResolvedValue({
        published: {
          extras: [
            { id: 'camiseta', title: 'Camiseta', priceCents: 4000, enabled: true },
            { id: 'medalha', title: 'Medalha', priceCents: 2500, enabled: false },
            { id: 'foto', title: 'Fotos', priceCents: 1500, enabled: true },
          ],
        },
      });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
        undefined,
        ['camiseta', 'medalha'],
      );
      expect(quote.extrasCents).toBe(4000);
      expect(quote.totalCents).toBe(14000);
    });

    it('falha quando a distância não pertence ao evento', async () => {
      prisma.eventDistance.findFirst.mockResolvedValue(null);
      await expect(
        build().computeCheckoutQuote('ev-1', 'outra', PaymentMethod.PIX),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('checkout', () => {
    const dto = { registrationId: 'reg-1', method: PaymentMethod.PIX };

    function mockRegistration(overrides: Record<string, unknown> = {}) {
      prisma.registration.findFirst.mockResolvedValue({
        id: 'reg-1',
        userId: athlete.id,
        eventId: 'ev-1',
        distanceId: 'dist-1',
        status: RegistrationStatus.PENDING_PAYMENT,
        lotId: null,
        qrCode: 'BV-ABCD1234',
        extras: null,
        athleteProfile: null,
        payment: null,
        distance: { label: '10 km' },
        user: { email: athlete.email, phone: null, profile: { name: 'Ana' } },
        event: {
          title: 'Corrida Teste',
          status: EventStatus.PUBLISHED,
          acceptPix: true,
          acceptCard: true,
          acceptBoleto: false,
          maxCardInstallments: 1,
        },
        ...overrides,
      });
      // Lido pela reserva ao gravar o prazo do meio de pagamento.
      prisma.registration.findUnique.mockResolvedValue({
        status: RegistrationStatus.PENDING_PAYMENT,
        createdAt: new Date(),
      });
      prisma.payment.findUniqueOrThrow.mockImplementation(() =>
        Promise.resolve(
          paymentRow(
            prisma.payment.create.mock.calls[0]?.[0].data as Record<string, unknown>,
          ),
        ),
      );
      prisma.eventDistance.findFirst.mockResolvedValue({
        id: 'dist-1',
        priceCents: 10000,
        event: { allowCoupons: true },
      });
      prisma.payment.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve(paymentRow(data)),
      );
    }

    it('exige o header Idempotency-Key', async () => {
      await expect(build().checkout(athlete, dto, '  ')).rejects.toThrow(
        'Header Idempotency-Key é obrigatório',
      );
    });

    it('devolve o mesmo pagamento quando a chave se repete', async () => {
      prisma.payment.findUnique.mockResolvedValue(paymentRow());
      const result = await build().checkout(athlete, dto, 'chave-1');
      expect(result.id).toBe('pay-1');
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('recusa chave de idempotência já usada por outro usuário', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        paymentRow({ registration: { id: 'reg-9', userId: 'outro' } }),
      );
      await expect(build().checkout(athlete, dto, 'chave-1')).rejects.toThrow(
        'Idempotency-Key já utilizada',
      );
    });

    it('só enxerga inscrições do próprio usuário', async () => {
      prisma.registration.findFirst.mockResolvedValue(null);
      await expect(build().checkout(athlete, dto, 'chave-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.registration.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'reg-1', userId: athlete.id },
        }),
      );
    });

    it('recusa inscrição cancelada', async () => {
      mockRegistration({ status: RegistrationStatus.CANCELLED });
      await expect(build().checkout(athlete, dto, 'chave-1')).rejects.toThrow(
        'Inscrição cancelada',
      );
    });

    it('recusa método de pagamento não aceito pelo evento', async () => {
      mockRegistration();
      await expect(
        build().checkout(
          athlete,
          { ...dto, method: PaymentMethod.BOLETO },
          'chave-1',
        ),
      ).rejects.toThrow('Boleto não aceito neste evento');
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('recusa evento que não está publicado', async () => {
      mockRegistration({
        event: {
          status: EventStatus.CANCELLED,
          acceptPix: true,
          acceptCard: true,
          acceptBoleto: true,
        },
      });
      await expect(build().checkout(athlete, dto, 'chave-1')).rejects.toThrow(
        'Evento não disponível',
      );
    });

    it.each([PaymentMethod.PIX, PaymentMethod.CARD])(
      'cria o pagamento em %s como pendente, nunca já pago',
      async (method) => {
        mockRegistration();
        const result = await build().checkout(
          athlete,
          { ...dto, method },
          ' chave-1 ',
        );
        expect(result.status).toBe(PaymentStatus.PENDING);
        expect(prisma.payment.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              registrationId: 'reg-1',
              status: PaymentStatus.PENDING,
              idempotencyKey: 'chave-1',
              amountCents: method === PaymentMethod.PIX ? 10000 : 10800,
            }),
          }),
        );
        // A inscrição continua pendente: só o prazo da reserva é gravado.
        expect(prisma.registration.update).toHaveBeenCalledTimes(1);
        expect(prisma.registration.update).toHaveBeenCalledWith({
          where: { id: 'reg-1' },
          data: { expiresAt: expect.any(Date) },
        });
      },
    );

    it('cobra o preço do lote em que a inscrição entrou', async () => {
      mockRegistration({ lotId: 'lot-1' });
      prisma.eventLot.findFirst.mockResolvedValue({ priceCents: 7900 });
      await build().checkout(athlete, dto, 'chave-1');
      expect(prisma.eventLot.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'lot-1', eventId: 'ev-1' } }),
      );
      expect(prisma.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amountCents: 7900 }),
        }),
      );
    });

    it('recusa cobrar de novo uma inscrição já paga', async () => {
      mockRegistration({
        payment: { id: 'pay-pago', status: PaymentStatus.PAID },
      });
      await expect(build().checkout(athlete, dto, 'chave-3')).rejects.toThrow(
        'Esta inscrição já foi paga',
      );
      expect(prisma.payment.delete).not.toHaveBeenCalled();
    });

    it('substitui o pagamento anterior ao trocar de método', async () => {
      mockRegistration({
        payment: { id: 'pay-antigo', status: PaymentStatus.PENDING },
      });
      await build().checkout(athlete, dto, 'chave-2');
      expect(prisma.payment.delete).toHaveBeenCalledWith({
        where: { id: 'pay-antigo' },
      });
      expect(prisma.payment.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('webhook', () => {
    const body = { paymentId: 'pay-1', status: 'paid' };
    const raw = Buffer.from(JSON.stringify(body));
    const realGateway = { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET };

    describe('autenticidade', () => {
      it('recusa o provider sandbox em produção, mesmo habilitado', async () => {
        const service = build({
          NODE_ENV: 'production',
          PAYMENTS_SANDBOX_ENABLED: true,
        });
        await expect(
          service.webhook('sandbox', body, raw, undefined),
        ).rejects.toThrow(ForbiddenException);
        expect(prisma.payment.findFirst).not.toHaveBeenCalled();
      });

      it('recusa o provider sandbox quando não está habilitado', async () => {
        await expect(
          build({ NODE_ENV: 'development' }).webhook('sandbox', body, raw, undefined),
        ).rejects.toThrow(ForbiddenException);
      });

      it('recusa tudo quando o segredo do webhook não está configurado', async () => {
        await expect(
          build().webhook('gateway', body, raw, sign(raw)),
        ).rejects.toThrow(UnauthorizedException);
      });

      it('recusa requisição sem assinatura', async () => {
        await expect(
          build(realGateway).webhook('gateway', body, raw, undefined),
        ).rejects.toThrow('Assinatura do webhook ausente');
      });

      it('recusa assinatura feita com outro segredo', async () => {
        await expect(
          build(realGateway).webhook('gateway', body, raw, sign(raw, 'errado')),
        ).rejects.toThrow('Assinatura do webhook inválida');
      });

      it('recusa assinatura de um corpo diferente do recebido', async () => {
        const tampered = Buffer.from(
          JSON.stringify({ paymentId: 'pay-2', status: 'paid' }),
        );
        await expect(
          build(realGateway).webhook('gateway', body, tampered, sign(raw)),
        ).rejects.toThrow('Assinatura do webhook inválida');
        expect(prisma.payment.findFirst).not.toHaveBeenCalled();
      });
    });

    describe('efeitos', () => {
      function deliver(payload: Record<string, unknown> = body) {
        const rawBody = Buffer.from(JSON.stringify(payload));
        return build(realGateway).webhook(
          'gateway',
          payload,
          rawBody,
          sign(rawBody),
        );
      }

      /** Pagamento encontrado pelo webhook e inscrição lida pela reserva. */
      function mockPending(
        payment: Record<string, unknown> = {},
        registration: Record<string, unknown> = {},
      ) {
        const row = paymentRow(payment);
        prisma.payment.findFirst.mockResolvedValue(row);
        prisma.payment.findUniqueOrThrow.mockResolvedValue(row);
        prisma.payment.updateMany.mockResolvedValue({
          count: (row.status as PaymentStatus) === PaymentStatus.PAID ? 0 : 1,
        });
        const reg = {
          id: 'reg-1',
          userId: athlete.id,
          eventId: 'ev-1',
          distanceId: 'dist-1',
          lotId: null,
          status: RegistrationStatus.PENDING_PAYMENT,
          expiredAt: null,
          ...registration,
        };
        prisma.registration.findUnique.mockResolvedValue(reg);
        prisma.registration.findUniqueOrThrow.mockResolvedValue(reg);
        prisma.registration.findFirst.mockResolvedValue(null);
        prisma.registration.groupBy.mockResolvedValue([]);
        prisma.eventDistance.findFirst.mockResolvedValue({
          id: 'dist-1',
          totalVacancies: 1,
        });
        prisma.registration.count.mockResolvedValue(0);
      }

      it('só procura pagamentos do mesmo provider que enviou o aviso', async () => {
        mockPending();
        await deliver();
        expect(prisma.payment.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ gatewayProvider: 'gateway' }),
          }),
        );
      });

      it('confirma a inscrição quando o pagamento é aprovado', async () => {
        mockPending();
        await expect(deliver()).resolves.toEqual({ success: true });

        expect(prisma.payment.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'pay-1',
            status: {
              in: [
                PaymentStatus.PENDING,
                PaymentStatus.FAILED,
                PaymentStatus.CANCELLED,
              ],
            },
          },
          data: { status: PaymentStatus.PAID, failureReason: null },
        });
        expect(prisma.registration.update).toHaveBeenCalledWith({
          where: { id: 'reg-1' },
          data: expect.objectContaining({
            status: RegistrationStatus.CONFIRMED,
            pricePaidCents: 10000,
            paidAt: expect.any(Date),
            expiresAt: null,
          }),
        });
        expect(assignBibIfNeeded).toHaveBeenCalledWith(prisma, 'reg-1');
        expect(prisma.coupon.update).not.toHaveBeenCalled();
      });

      it('trava o evento antes de confirmar a inscrição', async () => {
        mockPending();
        await deliver();
        expect(String(prisma.$queryRaw.mock.calls[0][0].join('?'))).toContain(
          'FOR UPDATE',
        );
        expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
          prisma.registration.update.mock.invocationCallOrder[0],
        );
      });

      it('conta o uso do cupom quando o pagamento é aprovado', async () => {
        mockPending({ couponId: 'cup-1' });
        await deliver();
        expect(prisma.coupon.update).toHaveBeenCalledWith({
          where: { id: 'cup-1' },
          data: { usedCount: { increment: 1 } },
        });
      });

      it('envia o e-mail de inscrição confirmada', async () => {
        mockPending();
        prisma.payment.findUnique.mockResolvedValue({
          ...paymentRow({ status: PaymentStatus.PAID }),
          registration: {
            qrCode: 'BV-ABCD1234',
            bib: '101',
            kitInfo: null,
            distance: { label: '10 km' },
            user: {
              id: athlete.id,
              email: athlete.email,
              passwordHash: 'hash',
              profile: { name: 'Ana' },
            },
            event: {
              title: 'Corrida Teste',
              startsAt: new Date('2026-03-01T09:00:00Z'),
              startTime: '06:00',
              place: 'Farol',
              city: 'Salvador',
              state: 'BA',
              coverUrl: null,
            },
          },
        });
        await deliver();
        expect(emailService.sendByKey).toHaveBeenCalledWith(
          expect.objectContaining({
            key: 'registration-confirmed',
            to: athlete.email,
            variables: expect.objectContaining({
              nome: 'Ana',
              evento: 'Corrida Teste',
              numeroPeito: '101',
              link: 'https://web.teste/ingressos',
            }),
          }),
        );
      });

      it('não confirma de novo um pagamento que já estava pago', async () => {
        mockPending({ status: PaymentStatus.PAID, couponId: 'cup-1' });
        await expect(deliver()).resolves.toEqual({ success: true });
        expect(prisma.registration.update).not.toHaveBeenCalled();
        expect(prisma.coupon.update).not.toHaveBeenCalled();
        expect(emailService.sendByKey).not.toHaveBeenCalled();
      });

      it('reativa a inscrição expirada quando o pagamento chega e ainda há vaga', async () => {
        mockPending(
          { status: PaymentStatus.CANCELLED },
          { status: RegistrationStatus.CANCELLED, expiredAt: new Date() },
        );
        await deliver();
        expect(prisma.registration.update).toHaveBeenCalledWith({
          where: { id: 'reg-1' },
          data: expect.objectContaining({
            status: RegistrationStatus.CONFIRMED,
            expiredAt: null,
            cancelledAt: null,
          }),
        });
        expect(assignBibIfNeeded).toHaveBeenCalledWith(prisma, 'reg-1');
      });

      it('marca para estorno o pagamento que chega depois da expiração e sem vaga', async () => {
        mockPending(
          { status: PaymentStatus.CANCELLED, couponId: 'cup-1' },
          { status: RegistrationStatus.CANCELLED, expiredAt: new Date() },
        );
        prisma.registration.count.mockResolvedValue(1);
        (assignBibIfNeeded as jest.Mock).mockClear();

        await expect(deliver()).resolves.toEqual({ success: true });

        expect(prisma.payment.update).toHaveBeenCalledWith({
          where: { id: 'pay-1' },
          data: { failureReason: 'refund_due:SOLD_OUT' },
        });
        expect(prisma.registration.update).not.toHaveBeenCalled();
        expect(assignBibIfNeeded).not.toHaveBeenCalled();
        expect(prisma.coupon.update).not.toHaveBeenCalled();
        expect(emailService.sendByKey).not.toHaveBeenCalled();
      });

      it('não reabre inscrição cancelada pelo atleta quando o pagamento chega', async () => {
        mockPending(
          { status: PaymentStatus.CANCELLED },
          { status: RegistrationStatus.CANCELLED, expiredAt: null },
        );
        await deliver();
        expect(prisma.payment.update).toHaveBeenCalledWith({
          where: { id: 'pay-1' },
          data: { failureReason: 'refund_due:CANCELLED' },
        });
        expect(prisma.registration.update).not.toHaveBeenCalled();
      });

      it.each([
        ['failed', PaymentStatus.FAILED],
        ['canceled', PaymentStatus.CANCELLED],
      ])(
        'mantém a inscrição aguardando pagamento quando chega "%s"',
        async (status, expected) => {
          mockPending();
          await deliver({ paymentId: 'pay-1', status });
          expect(prisma.payment.updateMany).toHaveBeenCalledWith({
            where: { id: 'pay-1', status: PaymentStatus.PENDING },
            data: { status: expected, failureReason: null },
          });
          // A vaga segue reservada até o prazo; quem libera é o job.
          expect(prisma.registration.update).not.toHaveBeenCalled();
          expect(emailService.sendByKey).not.toHaveBeenCalled();
        },
      );

      it('recusa status desconhecido sem alterar nada', async () => {
        mockPending();
        await expect(
          deliver({ paymentId: 'pay-1', status: 'whatever' }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      });

      it('responde 404 quando o pagamento não existe', async () => {
        prisma.payment.findFirst.mockResolvedValue(null);
        await expect(deliver()).rejects.toThrow(NotFoundException);
      });
    });
  });
});
