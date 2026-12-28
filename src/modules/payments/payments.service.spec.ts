import {
  BadRequestException,
  ForbiddenException,
  HttpException,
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
import {
  FeeRule,
  computeBuyerFeeCents,
  findFeeRule,
} from '../payment-fees/payment-fees.rules';
import { PaymentFeesService } from '../payment-fees/payment-fees.service';
import { assignBibIfNeeded } from '../registrations/bib-assignment';
import {
  GatewayCharge,
  PaymentGateway,
  PaymentGatewayError,
  PaymentGatewayRegistry,
  PaymentRefundEventHandler,
} from './gateway/payment-gateway';
import { SandboxGateway } from './gateway/sandbox.gateway';
import { ReservationService } from '../reservations/reservation.service';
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

  // Tabela de taxas do Pagar.me que a migração grava (PaymentFeeRule).
  const feeRules: FeeRule[] = [
    { provider: 'pagarme', method: PaymentMethod.PIX, installmentsFrom: 1, installmentsTo: 1, percent: 0.89, fixedCents: 35, payoutDelayDays: 2, chargeBuyer: true },
    { provider: 'pagarme', method: PaymentMethod.BOLETO, installmentsFrom: 1, installmentsTo: 1, percent: 0, fixedCents: 334, payoutDelayDays: 2, chargeBuyer: true },
    { provider: 'pagarme', method: PaymentMethod.CARD, installmentsFrom: 1, installmentsTo: 1, percent: 3.7, fixedCents: 70, payoutDelayDays: 2, chargeBuyer: true },
    { provider: 'pagarme', method: PaymentMethod.CARD, installmentsFrom: 2, installmentsTo: 12, percent: 4.1, fixedCents: 70, payoutDelayDays: 2, chargeBuyer: true },
  ];
  const paymentFees = {
    buyerFeeCents: async (input: {
      provider?: string | null;
      method: PaymentMethod;
      installments?: number;
      baseCents: number;
    }) =>
      computeBuyerFeeCents(
        findFeeRule(feeRules, input.provider, input.method, input.installments),
        input.baseCents,
      ),
  };

  function build(
    config: Record<string, unknown> = {},
    gateway: PaymentGateway = new SandboxGateway(true),
    refundHandler?: PaymentRefundEventHandler,
    cardGateway: PaymentGateway = gateway,
  ) {
    // Um gateway para todos os meios, salvo quando o teste separa o cartão.
    const gateways = new PaymentGatewayRegistry(
      cardGateway === gateway ? [gateway] : [gateway, cardGateway],
      { pix: gateway.provider, credit_card: cardGateway.provider },
    );
    return new PaymentsService(
      asPrismaService(prisma),
      createConfigMock(config),
      emailService as unknown as EmailService,
      authService as unknown as AuthService,
      new ReservationService(asPrismaService(prisma), createConfigMock()),
      gateways,
      paymentFees as unknown as PaymentFeesService,
      refundHandler,
    );
  }

  /** Cobrança como o gateway real devolve em createCharge/getCharge. */
  function gatewayCharge(overrides: Partial<GatewayCharge> = {}): GatewayCharge {
    return {
      gatewayPaymentId: 'or_1',
      gatewayChargeId: 'ch_1',
      status: 'pending',
      amountCents: 10000,
      pixPayload: null,
      pixExpiresAt: null,
      failureReason: null,
      paymentId: 'pay-1',
      raw: null,
      ...overrides,
    };
  }

  /** Gateway real falso (Pagar.me), com cada chamada controlada pelo teste. */
  function fakeGateway() {
    return {
      provider: 'pagarme',
      publicKey: 'pk_test_abc',
      createCharge: jest.fn().mockResolvedValue(gatewayCharge()),
      getCharge: jest.fn().mockResolvedValue(gatewayCharge()),
      refundCharge: jest.fn(),
      parseWebhook: jest.fn(),
    };
  }

  /** Estado do banco em que `applyGatewayStatus` consegue mudar o pagamento. */
  function mockPaymentTransition(row = paymentRow()) {
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });
    prisma.payment.findUniqueOrThrow.mockResolvedValue(row);
  }

  beforeEach(() => {
    prisma = createPrismaMock();
    emailService = { sendByKey: jest.fn() };
    authService = {
      webOrigin: jest.fn().mockReturnValue('https://web.teste'),
      sendPasswordSetupEmail: jest.fn(),
    };
    // Sem lote por padrão: vale o preço do percurso.
    prisma.eventLot.findFirst.mockResolvedValue(null);
    prisma.eventLot.findMany.mockResolvedValue([]);
    prisma.registration.groupBy.mockResolvedValue([]);
    mockReservedRegistration();
  });

  /** A inscrição segue pendente: o checkout só grava o prazo da reserva. */
  function expectOnlyHoldDeadline() {
    expect(prisma.registration.update).toHaveBeenCalledTimes(1);
    expect(prisma.registration.update).toHaveBeenCalledWith({
      where: { id: 'reg-1' },
      data: { expiresAt: expect.any(Date) },
    });
  }

  /** Inscrição como a reserva de vagas lê ao gravar o prazo e ao confirmar. */
  function mockReservedRegistration(overrides: Record<string, unknown> = {}) {
    const row = {
      id: 'reg-1',
      userId: athlete.id,
      eventId: 'ev-1',
      distanceId: 'dist-1',
      lotId: null,
      status: RegistrationStatus.PENDING_PAYMENT,
      createdAt: new Date(),
      expiredAt: null,
      ...overrides,
    };
    prisma.registration.findUnique.mockResolvedValue(row);
    prisma.registration.findUniqueOrThrow.mockResolvedValue(row);
  }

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

    it('cobra do comprador o custo do gateway no PIX (0,89% + R$ 0,35)', async () => {
      mockDistance(10000);
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.PIX,
      );
      expect(quote).toMatchObject({
        inscriptionCents: 10000,
        discountCents: 0,
        feeCents: 126,
        totalCents: 10126,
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
      // Cartão à vista: teto((13000 + 70) / (1 - 0,037)).
      expect(quote).toMatchObject({ inscriptionCents: 13000, totalCents: 13573 });
      expect(prisma.eventLot.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { eventId: 'ev-1', status: 'ACTIVE' },
        }),
      );
    });

    it.each([
      [PaymentMethod.CARD, 1, 457],
      [PaymentMethod.CARD, 3, 501],
      [PaymentMethod.BOLETO, undefined, 334],
    ])(
      'cobra a taxa da tabela em %s (%s parcelas)',
      async (method, installments, feeCents) => {
        mockDistance(10000);
        const quote = await build().computeCheckoutQuote(
          'ev-1',
          'dist-1',
          method,
          undefined,
          undefined,
          installments,
        );
        expect(quote.feeCents).toBe(feeCents);
        expect(quote.totalCents).toBe(10000 + feeCents);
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
      // Taxa sobre o valor já com desconto: teto((9000 + 35) / (1 - 0,0089)).
      expect(quote.totalCents).toBe(9117);
      expect(prisma.coupon.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ code: 'BORA10', active: true }),
        }),
      );
    });

    it('limita o cupom de valor fixo ao preço da inscrição; sem valor a cobrar não há taxa', async () => {
      mockDistance(5000);
      mockCoupon({ type: CouponType.FIXED, value: 9000 });
      const quote = await build().computeCheckoutQuote(
        'ev-1',
        'dist-1',
        PaymentMethod.CARD,
        'GRANDE',
      );
      expect(quote.discountCents).toBe(5000);
      expect(quote.feeCents).toBe(0);
      expect(quote.totalCents).toBe(0);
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
      expect(quote.totalCents).toBe(10126);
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
      // Extras entram na base da taxa: teto((14000 + 35) / (1 - 0,0089)).
      expect(quote.totalCents).toBe(14162);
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
        qrCode: 'BV-ABCD1234',
        extras: null,
        payment: null,
        athleteProfile: null,
        distance: { label: '10 km' },
        user: {
          email: athlete.email,
          phone: '71999990000',
          profile: { name: 'Ana Souza' },
        },
        event: {
          title: 'Corrida Teste',
          status: EventStatus.PUBLISHED,
          acceptPix: true,
          acceptCard: true,
          acceptBoleto: false,
          maxCardInstallments: 6,
        },
        ...overrides,
      });
      prisma.eventDistance.findFirst.mockResolvedValue({
        id: 'dist-1',
        priceCents: 10000,
        event: { allowCoupons: true },
      });
      prisma.payment.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) => {
          // O checkout relê o pagamento depois de falar com o gateway.
          prisma.payment.findUniqueOrThrow.mockResolvedValue(paymentRow(data));
          return Promise.resolve(paymentRow(data));
        },
      );
    }

    const billingAddress = {
      zipCode: '40140-110',
      street: 'Av. Oceânica',
      number: '100',
      neighborhood: 'Barra',
      city: 'Salvador',
      state: 'ba',
    };
    const buyer = {
      customer: {
        name: 'Ana Souza',
        email: athlete.email,
        document: '529.982.247-25',
        phone: '(71) 99999-0000',
      },
    };
    const cardDto = {
      ...dto,
      method: PaymentMethod.CARD,
      cardToken: 'token_abc',
      installments: 3,
      billingAddress,
    };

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
              amountCents: method === PaymentMethod.PIX ? 10126 : 10457,
            }),
          }),
        );
        expectOnlyHoldDeadline();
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
          data: expect.objectContaining({ amountCents: 8007, feeCents: 107 }),
        }),
      );
    });

    it('boleto segura a vaga por mais tempo que Pix', async () => {
      mockRegistration({
        event: {
          title: 'Corrida Teste',
          status: EventStatus.PUBLISHED,
          acceptPix: true,
          acceptCard: true,
          acceptBoleto: true,
          maxCardInstallments: 1,
        },
      });
      const heldFor = async (method: PaymentMethod, key: string) => {
        prisma.registration.update.mockClear();
        const before = Date.now();
        await build().checkout(athlete, { ...dto, method }, key);
        const { expiresAt } = prisma.registration.update.mock.calls[0][0].data as {
          expiresAt: Date;
        };
        return Math.round((expiresAt.getTime() - before) / 60_000);
      };
      expect(await heldFor(PaymentMethod.PIX, 'chave-pix')).toBe(20);
      expect(await heldFor(PaymentMethod.BOLETO, 'chave-boleto')).toBe(5 * 24 * 60);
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

    it('nunca apaga um pagamento já pago para criar outro', async () => {
      mockRegistration({
        payment: { id: 'pay-pago', status: PaymentStatus.PAID },
      });
      await expect(build().checkout(athlete, dto, 'chave-3')).rejects.toThrow(
        'Esta inscrição já foi paga',
      );
      expect(prisma.payment.delete).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('confirma direto, sem cobrar no gateway, quando o cupom zera o valor', async () => {
      mockRegistration();
      prisma.event.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        allowCoupons: true,
      });
      prisma.coupon.findFirst.mockResolvedValue({
        id: 'cup-1',
        type: CouponType.PERCENT,
        value: 100,
        maxUses: null,
        usedCount: 0,
      });
      prisma.payment.updateMany.mockResolvedValue({ count: 1 });
      const gateway = fakeGateway();
      await build({}, gateway).checkout(
        athlete,
        { ...dto, couponCode: 'GRATIS' },
        'chave-4',
        buyer,
      );
      expect(gateway.createCharge).not.toHaveBeenCalled();
      expect(prisma.registration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: RegistrationStatus.CONFIRMED }),
        }),
      );
    });

    describe('com o gateway real', () => {
      it('cria o Pix no gateway e guarda o código, a validade e os ids', async () => {
        mockRegistration();
        const gateway = fakeGateway();
        const expiresAt = new Date('2026-01-10T12:15:00Z');
        gateway.createCharge.mockResolvedValue(
          gatewayCharge({ pixPayload: '000201pix', pixExpiresAt: expiresAt }),
        );

        await build({ PIX_EXPIRES_IN_SECONDS: 600 }, gateway).checkout(
          athlete,
          dto,
          'chave-1',
          buyer,
        );

        expect(prisma.payment.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: PaymentStatus.PENDING,
              gatewayProvider: 'pagarme',
            }),
          }),
        );
        expect(gateway.createCharge).toHaveBeenCalledWith(
          expect.objectContaining({
            paymentId: 'pay-1',
            registrationId: 'reg-1',
            amountCents: 10126,
            method: 'pix',
            idempotencyKey: 'pay-1',
            pix: { expiresInSeconds: 600 },
            customer: {
              name: 'Ana Souza',
              email: athlete.email,
              document: '52998224725',
              phone: '71999990000',
            },
          }),
        );
        expect(prisma.payment.update).toHaveBeenCalledWith({
          where: { id: 'pay-1' },
          data: expect.objectContaining({
            gatewayPaymentId: 'or_1',
            gatewayChargeId: 'ch_1',
            pixPayload: '000201pix',
            pixExpiresAt: expiresAt,
          }),
        });
        // Pix nasce pendente: quem confirma é o webhook.
        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
        expectOnlyHoldDeadline();
      });

      it('confirma a inscrição quando o cartão é aprovado na hora', async () => {
        mockRegistration();
        prisma.payment.updateMany.mockResolvedValue({ count: 1 });
        const gateway = fakeGateway();
        gateway.createCharge.mockResolvedValue(
          gatewayCharge({ status: 'paid', amountCents: 10501 }),
        );

        await build({}, gateway).checkout(athlete, cardDto, 'chave-1', buyer);

        expect(gateway.createCharge).toHaveBeenCalledWith(
          expect.objectContaining({
            method: 'credit_card',
            // 3x: faixa de 2 a 12 parcelas da tabela (4,1% + R$ 0,70).
            amountCents: 10501,
            card: {
              token: 'token_abc',
              installments: 3,
              billingAddress: {
                line1: '100, Av. Oceânica, Barra',
                line2: undefined,
                zipCode: '40140110',
                city: 'Salvador',
                state: 'BA',
                country: 'BR',
              },
            },
          }),
        );
        expect(prisma.payment.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ installments: 3 }),
          }),
        );
        expect(prisma.registration.update).toHaveBeenCalledWith({
          where: { id: 'reg-1' },
          data: expect.objectContaining({
            status: RegistrationStatus.CONFIRMED,
          }),
        });
      });

      describe('cartão em outro provedor (Mercado Pago)', () => {
        function mercadoPago() {
          return { ...fakeGateway(), provider: 'mercadopago', publicKey: 'APP_USR-pk' };
        }

        it('cobra o cartão no provedor do cartão e grava quem cobrou', async () => {
          mockRegistration();
          prisma.payment.updateMany.mockResolvedValue({ count: 1 });
          const feeSpy = jest.spyOn(paymentFees, 'buyerFeeCents');
          const pagarme = fakeGateway();
          const mp = mercadoPago();
          mp.createCharge.mockResolvedValue(
            gatewayCharge({
              gatewayPaymentId: 'ORD1',
              gatewayChargeId: 'PAY1',
              status: 'paid',
              amountCents: 99999,
            }),
          );

          await build({}, pagarme, undefined, mp).checkout(
            athlete,
            { ...cardDto, cardPaymentMethodId: 'visa', cardIssuerId: '25' },
            'chave-1',
            buyer,
          );

          expect(pagarme.createCharge).not.toHaveBeenCalled();
          expect(mp.createCharge).toHaveBeenCalledWith(
            expect.objectContaining({
              method: 'credit_card',
              card: expect.objectContaining({
                token: 'token_abc',
                installments: 3,
                paymentMethodId: 'visa',
                issuerId: '25',
              }),
            }),
          );
          expect(prisma.payment.create).toHaveBeenCalledWith(
            expect.objectContaining({
              data: expect.objectContaining({ gatewayProvider: 'mercadopago' }),
            }),
          );
          // A taxa do comprador sai da tabela de quem cobra o cartão.
          expect(feeSpy).toHaveBeenCalledWith(
            expect.objectContaining({
              provider: 'mercadopago',
              method: PaymentMethod.CARD,
            }),
          );
          feeSpy.mockRestore();
        });

        it('recusa cartão sem a bandeira, que o Mercado Pago exige', async () => {
          mockRegistration();
          const mp = mercadoPago();

          await expect(
            build({}, fakeGateway(), undefined, mp).checkout(
              athlete,
              cardDto,
              'chave-1',
              buyer,
            ),
          ).rejects.toThrow('Bandeira do cartão não identificada');
          expect(mp.createCharge).not.toHaveBeenCalled();
        });

        it('mantém o Pix no provedor padrão', async () => {
          mockRegistration();
          const feeSpy = jest.spyOn(paymentFees, 'buyerFeeCents');
          const pagarme = fakeGateway();
          const mp = mercadoPago();

          await build({}, pagarme, undefined, mp).checkout(
            athlete,
            dto,
            'chave-1',
            buyer,
          );

          expect(pagarme.createCharge).toHaveBeenCalledWith(
            expect.objectContaining({ method: 'pix' }),
          );
          expect(mp.createCharge).not.toHaveBeenCalled();
          expect(feeSpy).toHaveBeenCalledWith(
            expect.objectContaining({ provider: 'pagarme' }),
          );
          feeSpy.mockRestore();
        });

        it('informa ao site o provedor e a chave do cartão', () => {
          expect(
            build({}, fakeGateway(), undefined, mercadoPago()).gatewayPublicInfo(),
          ).toEqual({
            provider: 'pagarme',
            cardProvider: 'mercadopago',
            cardPublicKey: 'APP_USR-pk',
            boletoAvailable: false,
          });
        });

        it('entrega o webhook ao provedor da rota e só confirma cobrança dele', async () => {
          const pagarme = fakeGateway();
          const mp = mercadoPago();
          mp.parseWebhook.mockReturnValue({
            kind: 'charge',
            gatewayPaymentId: 'ORD1',
            type: 'order.processed',
          });
          mp.getCharge.mockResolvedValue(
            gatewayCharge({ gatewayPaymentId: 'ORD1', status: 'paid' }),
          );
          prisma.payment.findFirst.mockResolvedValue(null);
          const query = { 'data.id': 'ORD1', type: 'order' };

          await expect(
            build({}, pagarme, undefined, mp).webhook(
              'mercadopago',
              {},
              undefined,
              undefined,
              { 'x-signature': 'ts=1,v1=ab' },
              query,
            ),
          ).resolves.toEqual({ success: true });

          expect(pagarme.parseWebhook).not.toHaveBeenCalled();
          expect(mp.parseWebhook).toHaveBeenCalledWith(
            expect.objectContaining({ query }),
          );
          expect(pagarme.getCharge).not.toHaveBeenCalled();
          expect(prisma.payment.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
              where: expect.objectContaining({ gatewayProvider: 'mercadopago' }),
            }),
          );
        });
      });

      it('responde 402 PAYMENT_DECLINED quando o cartão é recusado, sem confirmar', async () => {
        mockRegistration();
        prisma.payment.updateMany.mockResolvedValue({ count: 1 });
        const gateway = fakeGateway();
        gateway.createCharge.mockResolvedValue(
          gatewayCharge({ status: 'failed', failureReason: 'Saldo insuficiente' }),
        );

        const error = await build({}, gateway)
          .checkout(athlete, cardDto, 'chave-1', buyer)
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(HttpException);
        expect((error as HttpException).getStatus()).toBe(402);
        expect((error as HttpException).getResponse()).toMatchObject({
          code: 'PAYMENT_DECLINED',
        });
        expect(prisma.payment.updateMany).toHaveBeenCalledWith({
          where: { id: 'pay-1', status: PaymentStatus.PENDING },
          data: {
            status: PaymentStatus.FAILED,
            failureReason: 'Saldo insuficiente',
          },
        });
        expectOnlyHoldDeadline();
      });

      it.each([
        [422, 'PAYMENT_REJECTED', 422],
        [500, undefined, 503],
        [401, undefined, 503],
        [null, undefined, 503],
      ])(
        'apaga o pagamento quando o gateway falha com %s e libera nova tentativa',
        async (gatewayStatus, code, httpStatus) => {
          mockRegistration();
          const gateway = fakeGateway();
          gateway.createCharge.mockRejectedValue(
            new PaymentGatewayError('falhou', gatewayStatus, null),
          );
          prisma.payment.delete.mockResolvedValue({});

          const error = await build({}, gateway)
            .checkout(athlete, cardDto, 'chave-1', buyer)
            .catch((e: unknown) => e);

          expect((error as HttpException).getStatus()).toBe(httpStatus);
          if (code) {
            expect((error as HttpException).getResponse()).toMatchObject({ code });
          }
          expect(prisma.payment.delete).toHaveBeenCalledWith({
            where: { id: 'pay-1' },
          });
          expect(prisma.payment.updateMany).not.toHaveBeenCalled();
        },
      );

      it.each([
        ['sem token do cartão', { cardToken: undefined }, 'Dados do cartão ausentes'],
        [
          'sem endereço de cobrança',
          { billingAddress: undefined },
          'Informe o endereço de cobrança do cartão',
        ],
        ['com parcelas acima do limite do evento', { installments: 7 }, 'Número de parcelas inválido'],
        [
          'com CEP inválido',
          { billingAddress: { ...billingAddress, zipCode: '123' } },
          'CEP de cobrança inválido',
        ],
      ])('recusa cartão %s antes de criar o pagamento', async (_caso, overrides, message) => {
        mockRegistration();
        const gateway = fakeGateway();
        await expect(
          build({}, gateway).checkout(
            athlete,
            { ...cardDto, ...overrides },
            'chave-1',
            buyer,
          ),
        ).rejects.toThrow(message);
        expect(prisma.payment.create).not.toHaveBeenCalled();
        expect(gateway.createCharge).not.toHaveBeenCalled();
      });

      it('exige CPF do comprador', async () => {
        mockRegistration();
        const gateway = fakeGateway();
        await expect(
          build({}, gateway).checkout(athlete, dto, 'chave-1'),
        ).rejects.toThrow('Informe o CPF para concluir o pagamento');
        expect(prisma.payment.create).not.toHaveBeenCalled();
      });

      it('não oferece boleto', async () => {
        mockRegistration({
          event: {
            title: 'Corrida Teste',
            status: EventStatus.PUBLISHED,
            acceptPix: true,
            acceptCard: true,
            acceptBoleto: true,
            maxCardInstallments: 1,
          },
        });
        const gateway = fakeGateway();
        await expect(
          build({}, gateway).checkout(
            athlete,
            { ...dto, method: PaymentMethod.BOLETO },
            'chave-1',
            buyer,
          ),
        ).rejects.toThrow('Boleto ainda não está disponível');
        expect(build({}, gateway).gatewayPublicInfo()).toEqual({
          provider: 'pagarme',
          cardProvider: 'pagarme',
          cardPublicKey: 'pk_test_abc',
          boletoAvailable: false,
        });
      });
    });

    it('avisa que o pagamento está indisponível quando não há gateway em produção', async () => {
      mockRegistration();
      prisma.payment.delete.mockResolvedValue({});
      await expect(
        build({}, new SandboxGateway(false)).checkout(athlete, dto, 'chave-1'),
      ).rejects.toThrow('Pagamento indisponível: gateway não configurado');
      expect(prisma.payment.delete).toHaveBeenCalledWith({
        where: { id: 'pay-1' },
      });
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

      it('confirma a inscrição quando o pagamento é aprovado', async () => {
        prisma.payment.findFirst.mockResolvedValue(paymentRow());
        mockPaymentTransition();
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
          }),
        });
        expect(assignBibIfNeeded).toHaveBeenCalledWith(prisma, 'reg-1');
        expect(prisma.coupon.update).not.toHaveBeenCalled();
      });

      it('trava o evento antes de confirmar a inscrição', async () => {
        prisma.payment.findFirst.mockResolvedValue(paymentRow());
        mockPaymentTransition();
        await deliver();
        expect(String(prisma.$queryRaw.mock.calls[0][0].join('?'))).toContain(
          'FOR UPDATE',
        );
        expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
          prisma.registration.update.mock.invocationCallOrder[0],
        );
      });

      describe('pagamento que chega depois de a reserva expirar', () => {
        function mockLatePayment(
          registration: Record<string, unknown>,
          occupied: number,
        ) {
          const row = paymentRow({
            status: PaymentStatus.CANCELLED,
            couponId: 'cup-1',
          });
          prisma.payment.findFirst.mockResolvedValue(row);
          mockPaymentTransition(row);
          mockReservedRegistration({
            status: RegistrationStatus.CANCELLED,
            ...registration,
          });
          prisma.registration.findFirst.mockResolvedValue(null);
          prisma.eventDistance.findFirst.mockResolvedValue({
            id: 'dist-1',
            totalVacancies: 1,
          });
          prisma.registration.count.mockResolvedValue(occupied);
          (assignBibIfNeeded as jest.Mock).mockClear();
        }

        it('reativa e confirma a inscrição quando ainda há vaga', async () => {
          mockLatePayment({ expiredAt: new Date() }, 0);
          await deliver();
          expect(prisma.registration.update).toHaveBeenCalledWith({
            where: { id: 'reg-1' },
            data: expect.objectContaining({
              status: RegistrationStatus.CONFIRMED,
              expiresAt: null,
              expiredAt: null,
              cancelledAt: null,
            }),
          });
          expect(assignBibIfNeeded).toHaveBeenCalledWith(prisma, 'reg-1');
          expect(prisma.coupon.update).toHaveBeenCalled();
        });

        it('sem vaga, deixa o pagamento PAID marcado para estorno e não confirma', async () => {
          mockLatePayment({ expiredAt: new Date() }, 1);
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

        it('não reabre inscrição cancelada pelo atleta', async () => {
          mockLatePayment({ expiredAt: null }, 0);
          await deliver();
          expect(prisma.payment.update).toHaveBeenCalledWith({
            where: { id: 'pay-1' },
            data: { failureReason: 'refund_due:CANCELLED' },
          });
          expect(prisma.registration.update).not.toHaveBeenCalled();
        });

        it('não confirma se o atleta já tem outra inscrição ativa no evento', async () => {
          mockLatePayment({ expiredAt: new Date() }, 0);
          prisma.registration.findFirst.mockResolvedValue({ id: 'reg-nova' });
          await deliver();
          expect(prisma.payment.update).toHaveBeenCalledWith({
            where: { id: 'pay-1' },
            data: { failureReason: 'refund_due:DUPLICATE' },
          });
          expect(prisma.registration.update).not.toHaveBeenCalled();
        });
      });

      it('conta o uso do cupom quando o pagamento é aprovado', async () => {
        prisma.payment.findFirst.mockResolvedValue(
          paymentRow({ couponId: 'cup-1' }),
        );
        mockPaymentTransition(paymentRow({ couponId: 'cup-1' }));
        await deliver();
        expect(prisma.coupon.update).toHaveBeenCalledWith({
          where: { id: 'cup-1' },
          data: { usedCount: { increment: 1 } },
        });
      });

      it('só procura o pagamento entre os do próprio provider', async () => {
        prisma.payment.findFirst.mockResolvedValue(null);
        await expect(deliver()).rejects.toThrow(NotFoundException);
        expect(prisma.payment.findFirst).toHaveBeenCalledWith({
          where: expect.objectContaining({ gatewayProvider: 'gateway' }),
        });
      });

      it('envia o e-mail de inscrição confirmada', async () => {
        prisma.payment.findFirst.mockResolvedValue(paymentRow());
        mockPaymentTransition();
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
        prisma.payment.findFirst.mockResolvedValue(
          paymentRow({ status: PaymentStatus.PAID, couponId: 'cup-1' }),
        );
        // O banco não encontra pagamento em estado que ainda possa virar pago.
        prisma.payment.updateMany.mockResolvedValue({ count: 0 });
        await expect(deliver()).resolves.toEqual({ success: true });
        expect(prisma.registration.update).not.toHaveBeenCalled();
        expect(assignBibIfNeeded).not.toHaveBeenCalled();
        expect(prisma.coupon.update).not.toHaveBeenCalled();
        expect(emailService.sendByKey).not.toHaveBeenCalled();
      });

      it.each([
        ['failed', PaymentStatus.FAILED],
        ['canceled', PaymentStatus.CANCELLED],
      ])(
        'mantém a inscrição aguardando pagamento quando chega "%s"',
        async (status, expected) => {
          prisma.payment.findFirst.mockResolvedValue(paymentRow());
          prisma.payment.updateMany.mockResolvedValue({ count: 1 });
          await deliver({ paymentId: 'pay-1', status });
          // Só um pagamento pendente pode falhar; um já pago não volta atrás.
          expect(prisma.payment.updateMany).toHaveBeenCalledWith({
            where: { id: 'pay-1', status: PaymentStatus.PENDING },
            data: { status: expected, failureReason: null },
          });
          expect(prisma.registration.update).not.toHaveBeenCalled();
          expect(emailService.sendByKey).not.toHaveBeenCalled();
        },
      );

      it('recusa status desconhecido sem alterar nada', async () => {
        prisma.payment.findFirst.mockResolvedValue(paymentRow());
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

    describe('gateway real (Pagar.me)', () => {
      const headers = { authorization: 'Basic abc' };
      const event = { type: 'order.paid', data: { id: 'or_1' } };
      const pagarmePayment = () =>
        paymentRow({
          gatewayProvider: 'pagarme',
          gatewayPaymentId: 'or_1',
          gatewayChargeId: 'ch_1',
        });

      function setup(refundHandler?: PaymentRefundEventHandler) {
        const gateway = fakeGateway();
        gateway.parseWebhook.mockReturnValue({
          kind: 'charge',
          gatewayPaymentId: 'or_1',
          type: 'order.paid',
        });
        const service = build({}, gateway, refundHandler);
        const deliver = () =>
          service.webhook('pagarme', event, undefined, undefined, headers);
        return { gateway, deliver };
      }

      it('entrega cabeçalhos e corpo ao gateway, sem depender do segredo genérico', async () => {
        const { gateway, deliver } = setup();
        gateway.parseWebhook.mockReturnValue({ kind: 'ignored', type: 'x' });
        await expect(deliver()).resolves.toEqual({ success: true });
        expect(gateway.parseWebhook).toHaveBeenCalledWith({
          headers,
          body: event,
          rawBody: undefined,
          query: {},
        });
        expect(gateway.getCharge).not.toHaveBeenCalled();
      });

      it('recusa o aviso que o gateway não autentica, sem tocar no banco', async () => {
        const { gateway, deliver } = setup();
        gateway.parseWebhook.mockImplementation(() => {
          throw new UnauthorizedException('Webhook não autorizado');
        });
        await expect(deliver()).rejects.toThrow(UnauthorizedException);
        expect(gateway.getCharge).not.toHaveBeenCalled();
        expect(prisma.payment.findFirst).not.toHaveBeenCalled();
      });

      it('confirma a inscrição quando o gateway diz que o pedido foi pago', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(gatewayCharge({ status: 'paid' }));
        prisma.payment.findFirst.mockResolvedValue(pagarmePayment());
        mockPaymentTransition(pagarmePayment());

        await expect(deliver()).resolves.toEqual({ success: true });

        expect(gateway.getCharge).toHaveBeenCalledWith('or_1');
        expect(prisma.payment.findFirst).toHaveBeenCalledWith({
          where: expect.objectContaining({ gatewayProvider: 'pagarme' }),
        });
        expect(prisma.registration.update).toHaveBeenCalledWith({
          where: { id: 'reg-1' },
          data: expect.objectContaining({
            status: RegistrationStatus.CONFIRMED,
            pricePaidCents: 10000,
          }),
        });
      });

      it('não confirma quando o aviso diz "pago" mas o gateway ainda vê pendente', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(gatewayCharge({ status: 'pending' }));
        prisma.payment.findFirst.mockResolvedValue(pagarmePayment());

        await expect(deliver()).resolves.toEqual({ success: true });

        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
        expect(prisma.registration.update).not.toHaveBeenCalled();
      });

      it('não confirma pedido pago com valor menor que o esperado', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(
          gatewayCharge({ status: 'paid', amountCents: 9999 }),
        );
        prisma.payment.findFirst.mockResolvedValue(pagarmePayment());

        await expect(deliver()).resolves.toEqual({ success: true });

        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
        expect(prisma.registration.update).not.toHaveBeenCalled();
      });

      it('confirma uma vez só quando o mesmo aviso chega repetido', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(gatewayCharge({ status: 'paid' }));
        prisma.payment.findFirst.mockResolvedValue(pagarmePayment());
        prisma.payment.findUniqueOrThrow.mockResolvedValue(pagarmePayment());
        prisma.payment.updateMany
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValue({ count: 0 });

        await deliver();
        await deliver();

        expect(prisma.registration.update).toHaveBeenCalledTimes(1);
        expect(assignBibIfNeeded).toHaveBeenCalledTimes(1);
      });

      it('grava os ids do gateway quando o aviso chega antes da resposta do checkout', async () => {
        const { gateway, deliver } = setup();
        const paymentId = '7f1c0f2e-6c1b-4a0e-9d3a-2b1f0e9d8c7b';
        gateway.getCharge.mockResolvedValue(
          gatewayCharge({ status: 'paid', paymentId }),
        );
        const row = paymentRow({ id: paymentId, gatewayProvider: 'pagarme' });
        prisma.payment.findFirst.mockResolvedValue(row);
        mockPaymentTransition(row);

        await deliver();

        expect(prisma.payment.findFirst).toHaveBeenCalledWith({
          where: {
            gatewayProvider: 'pagarme',
            OR: [
              { gatewayPaymentId: 'or_1' },
              { id: paymentId, gatewayPaymentId: null },
            ],
          },
        });
        expect(prisma.payment.update).toHaveBeenCalledWith({
          where: { id: paymentId },
          data: { gatewayPaymentId: 'or_1', gatewayChargeId: 'ch_1' },
        });
      });

      it('marca como falho o pagamento pendente que o gateway recusou', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(
          gatewayCharge({ status: 'failed', failureReason: 'Recusado' }),
        );
        prisma.payment.findFirst.mockResolvedValue(pagarmePayment());
        prisma.payment.updateMany.mockResolvedValue({ count: 1 });

        await deliver();

        expect(prisma.payment.updateMany).toHaveBeenCalledWith({
          where: { id: 'pay-1', status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.FAILED, failureReason: 'Recusado' },
        });
        expect(prisma.registration.update).not.toHaveBeenCalled();
      });

      it('responde sucesso para pedido que não é nosso, sem alterar nada', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockResolvedValue(gatewayCharge({ status: 'paid' }));
        prisma.payment.findFirst.mockResolvedValue(null);

        await expect(deliver()).resolves.toEqual({ success: true });
        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      });

      it('responde 503 quando não consegue consultar o gateway, para ele reenviar', async () => {
        const { gateway, deliver } = setup();
        gateway.getCharge.mockRejectedValue(
          new PaymentGatewayError('fora do ar', 500, null),
        );
        const error = await deliver().catch((e: unknown) => e);
        expect((error as HttpException).getStatus()).toBe(503);
        expect(prisma.payment.findFirst).not.toHaveBeenCalled();
      });

      it('encaminha o aviso de estorno ao handler de reembolso, sem confirmar nada', async () => {
        const handler = { handleGatewayRefundEvent: jest.fn() };
        const { gateway, deliver } = setup(handler);
        gateway.parseWebhook.mockReturnValue({
          kind: 'refund',
          gatewayPaymentId: 'or_1',
          gatewayChargeId: 'ch_1',
          status: 'refunded',
          amountCents: 10000,
          type: 'charge.refunded',
          raw: event,
        });

        await expect(deliver()).resolves.toEqual({ success: true });

        expect(handler.handleGatewayRefundEvent).toHaveBeenCalledWith({
          gatewayPaymentId: 'or_1',
          gatewayChargeId: 'ch_1',
          status: 'refunded',
          amountCents: 10000,
          raw: event,
        });
        expect(gateway.getCharge).not.toHaveBeenCalled();
        expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      });

      it('não deixa o webhook do sandbox confirmar cobrança do gateway real', async () => {
        const { gateway } = setup();
        const service = build(
          { NODE_ENV: 'development', PAYMENTS_SANDBOX_ENABLED: true },
          gateway,
        );
        prisma.payment.findFirst.mockResolvedValue(null);
        await expect(
          service.webhook('sandbox', body, raw, undefined),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.payment.findFirst).toHaveBeenCalledWith({
          where: expect.objectContaining({ gatewayProvider: 'sandbox' }),
        });
        expect(gateway.parseWebhook).not.toHaveBeenCalled();
      });
    });
  });
});
