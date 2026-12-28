import { UnauthorizedException } from '@nestjs/common';
import { PagarmeGateway } from './pagarme.gateway';
import { CreateChargeInput, PaymentGatewayError } from './payment-gateway';

const WEBHOOK_AUTH = `Basic ${Buffer.from('bora:segredo').toString('base64')}`;

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

function order(charge: Record<string, unknown> = {}) {
  return {
    id: 'or_1',
    code: 'pay-1',
    status: 'pending',
    amount: 10000,
    metadata: { payment_id: 'pay-1' },
    charges: [{ id: 'ch_1', status: 'pending', amount: 10000, ...charge }],
  };
}

describe('PagarmeGateway', () => {
  let fetchImpl: jest.Mock;
  let gateway: PagarmeGateway;

  const customer = {
    name: 'Ana Souza',
    email: 'ana@teste.com',
    document: '529.982.247-25',
    phone: '71999990000',
  };

  function chargeInput(overrides: Partial<CreateChargeInput> = {}): CreateChargeInput {
    return {
      paymentId: 'pay-1',
      registrationId: 'reg-1',
      amountCents: 10000,
      description: 'Inscrição Corrida Teste',
      method: 'pix',
      customer,
      idempotencyKey: 'pay-1',
      pix: { expiresInSeconds: 600 },
      ...overrides,
    };
  }

  function sentRequest() {
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    return {
      url,
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null,
    };
  }

  beforeEach(() => {
    fetchImpl = jest.fn();
    gateway = new PagarmeGateway({
      secretKey: 'sk_test_abc',
      publicKey: 'pk_test_abc',
      webhookUser: 'bora',
      webhookPassword: 'segredo',
      statementDescriptor: 'BORAOUVAMO-NOME-LONGO',
      baseUrl: 'https://pagarme.teste/core/v5/',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  });

  describe('criação da cobrança', () => {
    it('cria o pedido de Pix com a chave secreta e a chave de idempotência', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          200,
          order({
            last_transaction: {
              qr_code: '000201pix',
              expires_at: '2026-01-10T12:10:00Z',
            },
          }),
        ),
      );

      const charge = await gateway.createCharge(chargeInput());
      const request = sentRequest();

      expect(request.url).toBe('https://pagarme.teste/core/v5/orders');
      expect(request.method).toBe('POST');
      expect(request.headers.Authorization).toBe(
        `Basic ${Buffer.from('sk_test_abc:').toString('base64')}`,
      );
      expect(request.headers['Idempotency-Key']).toBe('pay-1');
      expect(request.body).toMatchObject({
        code: 'pay-1',
        closed: true,
        items: [{ code: 'reg-1', amount: 10000, quantity: 1 }],
        customer: {
          type: 'individual',
          document: '52998224725',
          document_type: 'CPF',
          phones: {
            mobile_phone: {
              country_code: '55',
              area_code: '71',
              number: '999990000',
            },
          },
        },
        payments: [{ payment_method: 'pix', pix: { expires_in: 600 } }],
        metadata: { payment_id: 'pay-1', registration_id: 'reg-1' },
      });
      expect(charge).toMatchObject({
        gatewayPaymentId: 'or_1',
        gatewayChargeId: 'ch_1',
        status: 'pending',
        amountCents: 10000,
        pixPayload: '000201pix',
        pixExpiresAt: new Date('2026-01-10T12:10:00Z'),
        paymentId: 'pay-1',
      });
    });

    it('envia o cartão só como token, com parcelas e endereço de cobrança', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(200, order({ status: 'paid' })));

      const charge = await gateway.createCharge(
        chargeInput({
          method: 'credit_card',
          pix: undefined,
          card: {
            token: 'token_abc',
            installments: 3,
            billingAddress: {
              line1: '100, Av. Oceânica, Barra',
              zipCode: '40140110',
              city: 'Salvador',
              state: 'BA',
              country: 'BR',
            },
          },
        }),
      );

      expect(sentRequest().body?.payments).toEqual([
        {
          payment_method: 'credit_card',
          credit_card: {
            installments: 3,
            statement_descriptor: 'BORAOUVAMO-NO',
            operation_type: 'auth_and_capture',
            card_token: 'token_abc',
            card: {
              billing_address: {
                line_1: '100, Av. Oceânica, Barra',
                zip_code: '40140110',
                city: 'Salvador',
                state: 'BA',
                country: 'BR',
              },
            },
          },
        },
      ]);
      expect(charge.status).toBe('paid');
    });

    it('recusa cartão sem os dados do cartão, sem chamar a API', async () => {
      await expect(
        gateway.createCharge(chargeInput({ method: 'credit_card', pix: undefined })),
      ).rejects.toThrow(PaymentGatewayError);
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('devolve o motivo quando o cartão é recusado', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          200,
          order({
            status: 'failed',
            last_transaction: { acquirer_message: 'Saldo insuficiente' },
          }),
        ),
      );
      const charge = await gateway.createCharge(chargeInput());
      expect(charge).toMatchObject({
        status: 'failed',
        failureReason: 'Saldo insuficiente',
      });
    });

    it('propaga o status HTTP quando a API recusa o pedido', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(422, { message: 'The request is invalid.' }),
      );
      await expect(gateway.createCharge(chargeInput())).rejects.toMatchObject({
        statusCode: 422,
        message: 'The request is invalid.',
      });
    });

    it('trata falha de rede como gateway indisponível', async () => {
      fetchImpl.mockRejectedValue(new Error('timeout'));
      const error = await gateway
        .createCharge(chargeInput())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PaymentGatewayError);
      expect((error as PaymentGatewayError).statusCode).toBeNull();
    });
  });

  describe('consulta e estorno', () => {
    it.each([
      ['paid', 'paid'],
      ['overpaid', 'paid'],
      ['failed', 'failed'],
      ['underpaid', 'failed'],
      ['canceled', 'cancelled'],
      ['refunded', 'refunded'],
      ['chargedback', 'refunded'],
      ['processing', 'pending'],
    ])('lê a cobrança "%s" como %s', async (status, expected) => {
      fetchImpl.mockResolvedValue(jsonResponse(200, order({ status })));
      const charge = await gateway.getCharge('or_1');
      expect(sentRequest().url).toBe('https://pagarme.teste/core/v5/orders/or_1');
      expect(sentRequest().method).toBe('GET');
      expect(charge.status).toBe(expected);
    });

    it('estorna a cobrança, com valor parcial quando informado', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(200, {
          id: 'ch_1',
          status: 'canceled',
          last_transaction: { id: 'tran_9' },
        }),
      );
      const result = await gateway.refundCharge({
        gatewayChargeId: 'ch_1',
        amountCents: 2500,
        idempotencyKey: 'ref-1',
      });
      const request = sentRequest();
      expect(request.url).toBe('https://pagarme.teste/core/v5/charges/ch_1');
      expect(request.method).toBe('DELETE');
      expect(request.body).toEqual({ amount: 2500 });
      expect(request.headers['Idempotency-Key']).toBe('ref-1');
      expect(result).toMatchObject({
        status: 'refunded',
        gatewayRefundId: 'tran_9',
      });
    });
  });

  describe('webhook', () => {
    const parse = (body: unknown, authorization: string | undefined = WEBHOOK_AUTH) =>
      gateway.parseWebhook({ headers: { authorization }, body });

    it.each([
      ['sem cabeçalho', undefined],
      ['com senha errada', `Basic ${Buffer.from('bora:errada').toString('base64')}`],
      ['com outro esquema', 'Bearer abc'],
    ])('recusa aviso %s', (_caso, authorization) => {
      expect(() =>
        gateway.parseWebhook({
          headers: { authorization },
          body: { type: 'order.paid', data: { id: 'or_1' } },
        }),
      ).toThrow(UnauthorizedException);
    });

    it('lê o pedido em eventos order.*', () => {
      expect(parse({ type: 'order.paid', data: { id: 'or_1' } })).toEqual({
        kind: 'charge',
        gatewayPaymentId: 'or_1',
        type: 'order.paid',
      });
    });

    it('lê o pedido da cobrança em eventos charge.*', () => {
      expect(
        parse({
          type: 'charge.paid',
          data: { id: 'ch_1', order: { id: 'or_1' } },
        }),
      ).toEqual({ kind: 'charge', gatewayPaymentId: 'or_1', type: 'charge.paid' });
    });

    it.each([
      ['charge.refunded', 'refunded'],
      ['charge.partial_canceled', 'partially_refunded'],
      ['charge.refund_failed', 'failed'],
    ])('trata %s como evento de estorno', (type, status) => {
      expect(
        parse({
          type,
          data: { id: 'ch_1', canceled_amount: 2500, amount: 10000, order: { id: 'or_1' } },
        }),
      ).toMatchObject({
        kind: 'refund',
        gatewayPaymentId: 'or_1',
        gatewayChargeId: 'ch_1',
        status,
        amountCents: 2500,
      });
    });

    it.each([
      ['evento de outro tipo', { type: 'customer.created', data: { id: 'cus_1' } }],
      ['pedido sem id', { type: 'order.paid', data: {} }],
      ['cobrança sem pedido', { type: 'charge.paid', data: { id: 'ch_1' } }],
      ['corpo vazio', undefined],
    ])('ignora %s', (_caso, body) => {
      expect(parse(body).kind).toBe('ignored');
    });
  });
});
