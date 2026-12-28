import { HttpException } from '@nestjs/common';
import {
  EventStatus,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  RegistrationStatus,
  Role,
} from '@prisma/client';
import { createConfigMock } from '../../testing/config-mock';
import {
  asPrismaService,
  createPrismaMock,
  PrismaMock,
} from '../../testing/prisma-mock';
import { PaymentsService } from '../payments/payments.service';
import { PublicCheckoutPurchaseRequestDto } from './dto/public-checkout.dto';
import { PublicCheckoutService } from './public-checkout.service';

const TOKEN = 'tok_publico';
const VALID_CPF = '529.982.247-25';
const OPEN_STATUSES = {
  in: [RegistrationStatus.PENDING_PAYMENT, RegistrationStatus.CONFIRMED],
};

type Counts = { confirmed: number; eventOpen: number; distanceOpen: number };
type Json = Record<string, unknown>;

function lot(overrides: Json = {}) {
  return {
    id: 'lot-1',
    number: 1,
    name: '1º lote',
    priceCents: 10000,
    status: LotStatus.ACTIVE,
    endsAt: null,
    totalVacancies: null,
    soldCount: 0,
    ...overrides,
  };
}

function checkoutRow(event: Json = {}, checkout: Json = {}) {
  return {
    id: 'chk-1',
    eventId: 'ev-1',
    publicToken: TOKEN,
    active: true,
    published: {},
    publishedVersionId: null,
    ...checkout,
    event: {
      id: 'ev-1',
      slug: 'corrida-teste',
      title: 'Corrida Teste',
      status: EventStatus.PUBLISHED,
      deletedAt: null,
      coverUrl: null,
      startsAt: new Date('2030-03-01T09:00:00Z'),
      startTime: '06:00',
      city: 'Salvador',
      state: 'BA',
      place: 'Farol',
      priceFromCents: 10000,
      registrationOpensAt: null,
      registrationClosesAt: null,
      allowCoupons: true,
      acceptPix: true,
      acceptCard: true,
      acceptBoleto: false,
      maxCardInstallments: 1,
      distances: [
        { id: 'dist-1', label: '10 km', priceCents: 10000, totalVacancies: 100 },
      ],
      lots: [lot()],
      ...event,
    },
  };
}

function purchaseDto(
  overrides: Partial<PublicCheckoutPurchaseRequestDto> = {},
): PublicCheckoutPurchaseRequestDto {
  return {
    name: 'Ana Souza',
    email: 'Ana@Teste.com',
    emailConfirmation: 'ana@teste.com',
    cpf: VALID_CPF,
    phone: '(71) 99999-0000',
    distanceId: 'dist-1',
    method: PaymentMethod.PIX,
    shirtSize: 'M',
    emergencyName: 'Bia',
    emergencyPhone: '71988880000',
    waiverAccepted: true,
    ...overrides,
  };
}

function storedPayment(overrides: Json = {}) {
  return {
    id: 'pay-1',
    registrationId: 'reg-1',
    method: PaymentMethod.PIX,
    status: PaymentStatus.PENDING,
    amountCents: 10000,
    feeCents: 0,
    discountCents: 0,
    pixPayload: 'pix',
    boletoUrl: null,
    boletoBarcode: null,
    createdAt: new Date('2026-01-10T12:00:00Z'),
    registration: {
      extras: [],
      athleteProfile: { name: 'Ana Souza', email: 'ana@teste.com', phone: '71999990000' },
      distance: { label: '10 km', priceCents: 10000 },
      user: { passwordHash: null },
      event: {
        title: 'Corrida Teste',
        slug: 'corrida-teste',
        checkout: { publicToken: TOKEN },
      },
    },
    ...overrides,
  };
}

async function errorCode(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const response = error.getResponse();
    return {
      status: error.getStatus(),
      code:
        typeof response === 'object'
          ? (response as { code?: string }).code
          : undefined,
      message: error.message,
    };
  }
  throw new Error('Era esperado um erro, mas a chamada passou');
}

describe('PublicCheckoutService', () => {
  let prisma: PrismaMock;
  let payments: {
    computeCheckoutQuote: jest.Mock;
    checkout: jest.Mock;
    gatewayPublicInfo: jest.Mock;
  };
  let service: PublicCheckoutService;
  let counts: Counts;

  /** Inscrições abertas do evento, lidas na checagem de duplicidade. */
  function mockOpenRegistrations(rows: Json[]) {
    prisma.registration.findMany.mockImplementation(
      ({ select }: { select: Json }) =>
        Promise.resolve(select.athleteProfile ? rows : []),
    );
  }

  function mockCheckout(event: Json = {}, checkout: Json = {}) {
    prisma.eventCheckout.findUnique.mockResolvedValue(checkoutRow(event, checkout));
  }

  beforeEach(() => {
    prisma = createPrismaMock();
    payments = {
      computeCheckoutQuote: jest.fn(),
      checkout: jest.fn().mockResolvedValue({ id: 'pay-1' }),
      gatewayPublicInfo: jest.fn().mockReturnValue({
        provider: 'pagarme',
        cardPublicKey: 'pk_test_abc',
        boletoAvailable: false,
      }),
    };
    service = new PublicCheckoutService(
      asPrismaService(prisma),
      payments as unknown as PaymentsService,
      createConfigMock({ JWT_ACCESS_SECRET: 'segredo-de-teste' }),
    );

    counts = { confirmed: 0, eventOpen: 0, distanceOpen: 0 };
    prisma.registration.count.mockImplementation(
      ({ where }: { where: Json }) => {
        if (where.distanceId) return Promise.resolve(counts.distanceOpen);
        if (where.status === RegistrationStatus.CONFIRMED) {
          return Promise.resolve(counts.confirmed);
        }
        return Promise.resolve(counts.eventOpen);
      },
    );
    mockOpenRegistrations([]);
    prisma.registration.create.mockResolvedValue({ id: 'reg-1' });
    prisma.payment.findUnique.mockResolvedValue(null);
    prisma.payment.findUniqueOrThrow.mockResolvedValue(storedPayment());
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'ana@teste.com',
      role: Role.ATHLETE,
      passwordHash: null,
    });
    prisma.profile.findUnique.mockResolvedValue(null);
    mockCheckout();
  });

  describe('disponibilidade do checkout', () => {
    const past = new Date(Date.now() - 86_400_000);
    const future = new Date(Date.now() + 86_400_000);

    it('abre um checkout ativo e publicado', async () => {
      const result = await service.getByToken(TOKEN);
      expect(result.preview).toMatchObject({
        eventId: 'ev-1',
        priceCents: 10000,
        remainingSpots: 100,
      });
      expect(result.distances).toEqual([
        { id: 'dist-1', label: '10 km', priceCents: 10000 },
      ]);
    });

    it('informa ao front o gateway e a chave pública para tokenizar o cartão', async () => {
      const result = await service.getByToken(TOKEN);
      expect(result.payment).toEqual({
        provider: 'pagarme',
        cardPublicKey: 'pk_test_abc',
        boletoAvailable: false,
      });
    });

    it('encontra o checkout pelo slug do evento quando o token não existe', async () => {
      prisma.eventCheckout.findUnique.mockResolvedValue(null);
      prisma.eventCheckout.findFirst.mockResolvedValue(checkoutRow());
      await expect(service.getByToken('corrida-teste')).resolves.toBeDefined();
      expect(prisma.eventCheckout.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { event: { slug: 'corrida-teste', deletedAt: null } },
        }),
      );
    });

    it.each<[string, Json, Json, number, string]>([
      ['checkout desativado', {}, { active: false }, 404, 'OFFER_UNAVAILABLE'],
      ['checkout nunca publicado', {}, { published: null }, 404, 'OFFER_CLOSED'],
      ['evento em rascunho', { status: EventStatus.DRAFT }, {}, 404, 'REGISTRATION_CLOSED'],
      ['evento cancelado', { status: EventStatus.CANCELLED }, {}, 404, 'REGISTRATION_CLOSED'],
      ['evento excluído', { deletedAt: past }, {}, 404, 'CHECKOUT_NOT_FOUND'],
      ['inscrições ainda não abertas', { registrationOpensAt: future }, {}, 404, 'OFFER_UNAVAILABLE'],
      [
        'inscrições encerradas e sem lote ativo',
        { registrationClosesAt: past, lots: [lot({ status: LotStatus.CLOSED })] },
        {},
        404,
        'REGISTRATION_CLOSED',
      ],
      [
        'inscrições encerradas e lote ativo esgotado',
        { registrationClosesAt: past, lots: [lot({ totalVacancies: 10, soldCount: 10 })] },
        {},
        404,
        'REGISTRATION_CLOSED',
      ],
      ['evento sem distâncias', { distances: [] }, {}, 404, 'PRODUCT_UNAVAILABLE'],
      [
        'evento sem forma de pagamento',
        { acceptPix: false, acceptCard: false, acceptBoleto: false },
        {},
        404,
        'PRODUCT_UNAVAILABLE',
      ],
    ])('bloqueia: %s', async (_caso, event, checkout, status, code) => {
      mockCheckout(event, checkout);
      await expect(errorCode(service.getByToken(TOKEN))).resolves.toMatchObject({
        status,
        code,
      });
    });

    it('bloqueia token vazio', async () => {
      await expect(errorCode(service.getByToken('  '))).resolves.toMatchObject({
        status: 400,
        code: 'CHECKOUT_INVALID',
      });
    });

    it('bloqueia checkout inexistente', async () => {
      prisma.eventCheckout.findUnique.mockResolvedValue(null);
      prisma.eventCheckout.findFirst.mockResolvedValue(null);
      await expect(errorCode(service.getByToken('nada'))).resolves.toMatchObject({
        status: 404,
        code: 'CHECKOUT_NOT_FOUND',
      });
    });
  });

  describe('vagas', () => {
    it('mostra as vagas restantes descontando as inscrições confirmadas', async () => {
      counts.confirmed = 97;
      const { preview } = await service.getByToken(TOKEN);
      expect(preview.remainingSpots).toBe(3);
    });

    it('não limita vagas quando nenhuma distância tem limite', async () => {
      mockCheckout({
        distances: [
          { id: 'dist-1', label: '10 km', priceCents: 10000, totalVacancies: null },
        ],
      });
      counts = { confirmed: 5000, eventOpen: 5000, distanceOpen: 5000 };
      const { preview } = await service.getByToken(TOKEN);
      expect(preview.remainingSpots).toBeNull();
      await expect(service.purchase(TOKEN, purchaseDto(), 'chave-1')).resolves.toBeDefined();
    });

    it('fecha o checkout quando as confirmadas ocupam todas as vagas', async () => {
      counts.confirmed = 100;
      await expect(errorCode(service.getByToken(TOKEN))).resolves.toMatchObject({
        code: 'PRODUCT_UNAVAILABLE',
      });
    });

    it('recusa a compra quando a distância está cheia, contando pendentes', async () => {
      mockCheckout({
        distances: [
          { id: 'dist-1', label: '10 km', priceCents: 10000, totalVacancies: 50 },
          { id: 'dist-2', label: '21 km', priceCents: 15000, totalVacancies: 50 },
        ],
      });
      counts = { confirmed: 40, eventOpen: 60, distanceOpen: 50 };
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
      expect(prisma.registration.count).toHaveBeenCalledWith({
        where: { distanceId: 'dist-1', status: OPEN_STATUSES },
      });
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(payments.checkout).not.toHaveBeenCalled();
    });

    it('recusa a compra quando o evento lotou, contando pendentes', async () => {
      counts = { confirmed: 90, eventOpen: 100, distanceOpen: 99 };
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(payments.checkout).not.toHaveBeenCalled();
    });

    it('trava o evento antes de contar as vagas dentro da transação', async () => {
      await service.purchase(TOKEN, purchaseDto(), 'chave-1');
      const lockOrder = prisma.$queryRaw.mock.invocationCallOrder[0];
      const createOrder = prisma.registration.create.mock.invocationCallOrder[0];
      const countCalls = prisma.registration.count.mock.calls;
      const txCountIndex = countCalls.findIndex(
        ([{ where }]: [{ where: Json }]) =>
          where.eventId === 'ev-1' && where.status !== RegistrationStatus.CONFIRMED,
      );
      const txCountOrder =
        prisma.registration.count.mock.invocationCallOrder[txCountIndex];

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(String(prisma.$queryRaw.mock.calls[0][0].join('?'))).toContain(
        'FOR UPDATE',
      );
      expect(lockOrder).toBeLessThan(txCountOrder);
      expect(txCountOrder).toBeLessThan(createOrder);
    });
  });

  describe('compra', () => {
    it('cria a inscrição aguardando pagamento, no lote ativo, e inicia o pagamento', async () => {
      const result = await service.purchase(TOKEN, purchaseDto(), ' chave-1 ');

      expect(prisma.registration.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          eventId: 'ev-1',
          distanceId: 'dist-1',
          lotId: 'lot-1',
          status: RegistrationStatus.PENDING_PAYMENT,
          pricePaidCents: 0,
          athleteProfile: expect.objectContaining({
            email: 'ana@teste.com',
            cpf: '52998224725',
            phone: '71999990000',
          }),
        }),
      });
      expect(payments.checkout).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'user-1', role: Role.ATHLETE }),
        expect.objectContaining({
          registrationId: 'reg-1',
          method: PaymentMethod.PIX,
        }),
        'chave-1',
        {
          customer: {
            name: 'Ana Souza',
            email: 'ana@teste.com',
            document: '52998224725',
            phone: '71999990000',
          },
          card: {
            token: undefined,
            installments: undefined,
            billingAddress: undefined,
          },
        },
      );
      expect(result).toMatchObject({
        paymentId: 'pay-1',
        purchaseStatus: 'pending',
        amountCents: 10000,
        needsPasswordSetup: true,
        redirectUrl: null,
      });
      expect(result.pixExpiresAt).toBe('2026-01-10T12:15:00.000Z');
    });

    it('cria o comprador como atleta sem senha', async () => {
      await service.purchase(TOKEN, purchaseDto(), 'chave-1');
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          email: 'ana@teste.com',
          role: Role.ATHLETE,
        }),
      });
      expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty(
        'passwordHash',
      );
    });

    it('exige o header Idempotency-Key', async () => {
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), undefined)),
      ).resolves.toMatchObject({
        status: 400,
        message: 'Header Idempotency-Key é obrigatório',
      });
    });

    it('devolve a compra existente quando a chave se repete, sem criar outra', async () => {
      prisma.payment.findUnique.mockResolvedValue(storedPayment());
      const result = await service.purchase(TOKEN, purchaseDto(), 'chave-1');
      expect(result.paymentId).toBe('pay-1');
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(payments.checkout).not.toHaveBeenCalled();
    });

    it('recusa chave de idempotência usada em outro checkout', async () => {
      const other = storedPayment();
      other.registration.event.checkout.publicToken = 'tok_outro';
      prisma.payment.findUnique.mockResolvedValue(other);
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({
        status: 400,
        message: 'Idempotency-Key já utilizada',
      });
    });

    it('exige login quando o e-mail já pertence a uma conta com senha', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-9',
        email: 'ana@teste.com',
        passwordHash: 'hash',
      });
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({
        status: 409,
        code: 'IDENTITY_VERIFICATION_REQUIRED',
      });
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it('recusa segunda inscrição com o mesmo CPF no evento', async () => {
      mockOpenRegistrations([
        {
          id: 'reg-antiga',
          userId: 'outro-usuario',
          status: RegistrationStatus.CONFIRMED,
          athleteProfile: { cpf: '52998224725' },
        },
      ]);
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({ status: 409, code: 'DUPLICATE_REGISTRATION' });
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(payments.checkout).not.toHaveBeenCalled();
    });

    it('recusa quem já tem inscrição confirmada no evento', async () => {
      mockOpenRegistrations([
        {
          id: 'reg-antiga',
          userId: 'user-1',
          status: RegistrationStatus.CONFIRMED,
          athleteProfile: null,
        },
      ]);
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(), 'chave-1')),
      ).resolves.toMatchObject({ status: 409, code: 'DUPLICATE_REGISTRATION' });
    });

    it('reaproveita a inscrição pendente do mesmo comprador', async () => {
      mockOpenRegistrations([
        {
          id: 'reg-pendente',
          userId: 'user-1',
          status: RegistrationStatus.PENDING_PAYMENT,
          athleteProfile: { cpf: '52998224725' },
        },
      ]);
      prisma.registration.findUniqueOrThrow.mockResolvedValue({ id: 'reg-pendente' });
      await service.purchase(TOKEN, purchaseDto(), 'chave-2');
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(payments.checkout).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ registrationId: 'reg-pendente' }),
        'chave-2',
        expect.objectContaining({
          customer: expect.objectContaining({ document: '52998224725' }),
        }),
      );
    });

    it('repassa o token do cartão, as parcelas e o endereço de cobrança ao pagamento', async () => {
      mockCheckout({ maxCardInstallments: 6 });
      const billingAddress = {
        zipCode: '40140-110',
        street: 'Av. Oceânica',
        number: '100',
        neighborhood: 'Barra',
        city: 'Salvador',
        state: 'BA',
      };
      await service.purchase(
        TOKEN,
        purchaseDto({
          method: PaymentMethod.CARD,
          cardToken: 'token_abc',
          installments: 3,
          billingAddress,
        }),
        'chave-3',
      );
      expect(payments.checkout).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ method: PaymentMethod.CARD }),
        'chave-3',
        expect.objectContaining({
          card: { token: 'token_abc', installments: 3, billingAddress },
        }),
      );
      // O token do cartão não é gravado na inscrição.
      expect(JSON.stringify(prisma.registration.create.mock.calls)).not.toContain(
        'token_abc',
      );
    });

    it.each<[string, Partial<PublicCheckoutPurchaseRequestDto>, string]>([
      ['nome curto', { name: 'An' }, 'Informe o nome completo'],
      ['e-mail inválido', { email: 'ana@', emailConfirmation: 'ana@' }, 'Informe um e-mail válido'],
      ['confirmação de e-mail diferente', { emailConfirmation: 'outra@teste.com' }, 'A confirmação do e-mail não confere'],
      ['CPF com dígito errado', { cpf: '529.982.247-26' }, 'Informe um CPF válido'],
      ['CPF com dígitos repetidos', { cpf: '111.111.111-11' }, 'Informe um CPF válido'],
      ['telefone curto', { phone: '9999' }, 'Informe um telefone válido'],
      ['distância de outro evento', { distanceId: 'dist-x' }, 'Distância inválida para este evento'],
      ['boleto não aceito', { method: PaymentMethod.BOLETO }, 'Boleto não aceito neste evento'],
      ['extra que não existe', { extraIds: ['fantasma'] }, 'Oferta adicional inválida para este checkout'],
      ['termo não aceito', { waiverAccepted: false }, 'Aceite o termo de responsabilidade'],
      ['sem contato de emergência', { emergencyName: ' ' }, 'Informe o contato de emergência'],
      ['sem tamanho de camiseta', { shirtSize: undefined }, 'Informe o tamanho da camiseta'],
    ])('valida os dados: %s', async (_caso, overrides, message) => {
      await expect(
        errorCode(service.purchase(TOKEN, purchaseDto(overrides), 'chave-1')),
      ).resolves.toMatchObject({ status: 400, message });
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it('recusa cupom inválido antes de criar qualquer registro', async () => {
      payments.computeCheckoutQuote.mockResolvedValue({ coupon: null });
      await expect(
        errorCode(
          service.purchase(TOKEN, purchaseDto({ couponCode: 'NADA' }), 'chave-1'),
        ),
      ).resolves.toMatchObject({
        status: 400,
        message: 'Cupom inválido ou expirado',
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });

  describe('consulta do pedido', () => {
    async function validAccessKey() {
      const purchase = await service.purchase(TOKEN, purchaseDto(), 'chave-1');
      return purchase.accessKey;
    }

    it('devolve o pedido para quem tem a chave de acesso', async () => {
      const accessKey = await validAccessKey();
      prisma.payment.findFirst.mockResolvedValue(
        storedPayment({ status: PaymentStatus.PAID }),
      );
      const result = await service.purchaseStatus(TOKEN, 'pay-1', accessKey);
      expect(result.purchaseStatus).toBe('paid');
      expect(prisma.payment.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'pay-1', registration: { eventId: 'ev-1' } },
        }),
      );
    });

    it.each([
      ['sem chave', undefined],
      ['chave errada', 'x'.repeat(32)],
      ['chave de tamanho diferente', 'curta'],
    ])('responde 404 %s', async (_caso, key) => {
      prisma.payment.findFirst.mockResolvedValue(storedPayment());
      await expect(
        errorCode(service.purchaseStatus(TOKEN, 'pay-1', key)),
      ).resolves.toMatchObject({ status: 404, code: 'CHECKOUT_NOT_FOUND' });
    });

    it('não aceita a chave de um pedido para consultar outro', async () => {
      const accessKey = await validAccessKey();
      prisma.payment.findFirst.mockResolvedValue(storedPayment({ id: 'pay-2' }));
      await expect(
        errorCode(service.purchaseStatus(TOKEN, 'pay-2', accessKey)),
      ).resolves.toMatchObject({ status: 404 });
    });
  });
});
