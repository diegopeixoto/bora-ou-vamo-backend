import { UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { MercadoPagoGateway } from './mercadopago.gateway';
import { CreateChargeInput, PaymentGatewayError } from './payment-gateway';

const SECRET = 'segredo';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ORD1',
    status: 'processed',
    status_detail: 'accredited',
    total_amount: '129.90',
    total_paid_amount: '129.90',
    external_reference: 'pay-1',
    transactions: {
      payments: [{ id: 'PAY1', status: 'processed', amount: '129.90' }],
    },
    ...overrides,
  };
}

function signature(id: string, requestId = 'req-1', ts = '1700', secret = SECRET) {
  const hash = createHmac('sha256', secret)
    .update(`id:${id};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return `ts=${ts},v1=${hash}`;
}

describe('MercadoPagoGateway', () => {
  let fetchImpl: jest.Mock;
  let gateway: MercadoPagoGateway;

  function chargeInput(
    overrides: Partial<CreateChargeInput> = {},
  ): CreateChargeInput {
    return {
      paymentId: 'pay-1',
      registrationId: 'reg-1',
      amountCents: 12990,
      description: 'Inscrição Corrida · 10 km',
      method: 'credit_card',
      customer: {
        name: 'Ana Maria Souza',
        email: 'ana@teste.com',
        document: '529.982.247-25',
        phone: '71999990000',
      },
      idempotencyKey: 'pay-1',
      card: {
        token: 'tok_1',
        installments: 3,
        paymentMethodId: 'visa',
        billingAddress: {
          line1: '100, Av. Oceânica, Barra',
          zipCode: '40140110',
          city: 'Salvador',
          state: 'BA',
          country: 'BR',
        },
      },
      ...overrides,
    };
  }

  function sent(call = 0) {
    const [url, init] = fetchImpl.mock.calls[call] as [string, RequestInit];
    return {
      url,
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined,
    };
  }

  beforeEach(() => {
    fetchImpl = jest.fn();
    gateway = new MercadoPagoGateway({
      accessToken: 'APP_USR-token',
      publicKey: 'APP_USR-pk',
      webhookSecret: SECRET,
      statementDescriptor: 'BORAOUVAMO-NOME-LONGO',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  });

  describe('createCharge', () => {
    it('cria o pedido de cartão em modo automático e devolve a cobrança paga', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(201, order()));

      const charge = await gateway.createCharge(chargeInput());

      const request = sent();
      expect(request.url).toBe('https://api.mercadopago.com/v1/orders');
      expect(request.method).toBe('POST');
      expect(request.headers.Authorization).toBe('Bearer APP_USR-token');
      expect(request.headers['X-Idempotency-Key']).toBe('pay-1');
      expect(request.body).toMatchObject({
        type: 'online',
        processing_mode: 'automatic',
        total_amount: '129.90',
        external_reference: 'pay-1',
        payer: {
          email: 'ana@teste.com',
          first_name: 'Ana',
          last_name: 'Maria Souza',
          identification: { type: 'CPF', number: '52998224725' },
        },
      });
      expect(
        (request.body?.transactions as { payments: unknown[] }).payments,
      ).toEqual([
        {
          amount: '129.90',
          payment_method: {
            id: 'visa',
            type: 'credit_card',
            token: 'tok_1',
            installments: 3,
            statement_descriptor: 'BORAOUVAMO-NO',
          },
        },
      ]);
      expect(charge).toMatchObject({
        gatewayPaymentId: 'ORD1',
        gatewayChargeId: 'PAY1',
        status: 'paid',
        amountCents: 12990,
        paymentId: 'pay-1',
        failureReason: null,
      });
    });

    it('deixa pendente o pedido que ainda depende de análise ou ação', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          201,
          order({ status: 'action_required', status_detail: 'in_review' }),
        ),
      );
      await expect(gateway.createCharge(chargeInput())).resolves.toMatchObject({
        status: 'pending',
      });
    });

    it('trata o 402 de cartão recusado como cobrança que falhou, com o motivo', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(402, {
          errors: [{ code: 'failed', message: 'rejected' }],
          data: order({
            id: 'ORD2',
            status: 'failed',
            status_detail: 'failed',
            transactions: {
              payments: [
                {
                  id: 'PAY2',
                  status: 'failed',
                  status_detail: 'insufficient_amount',
                },
              ],
            },
          }),
        }),
      );

      await expect(gateway.createCharge(chargeInput())).resolves.toMatchObject({
        gatewayPaymentId: 'ORD2',
        status: 'failed',
        failureReason: 'Cartão sem limite disponível',
      });
    });

    it('propaga o erro quando o Mercado Pago rejeita os dados', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(400, { errors: [{ message: 'invalid token' }] }),
      );
      const error = await gateway
        .createCharge(chargeInput())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PaymentGatewayError);
      expect((error as PaymentGatewayError).statusCode).toBe(400);
      expect((error as PaymentGatewayError).message).toBe('invalid token');
    });

    it('vira erro de gateway quando a rede falha', async () => {
      fetchImpl.mockRejectedValue(new Error('timeout'));
      const error = await gateway
        .createCharge(chargeInput())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PaymentGatewayError);
      expect((error as PaymentGatewayError).statusCode).toBeNull();
    });

    it('recusa Pix e cartão sem bandeira antes de chamar a API', async () => {
      await expect(
        gateway.createCharge(chargeInput({ method: 'pix', card: undefined })),
      ).rejects.toBeInstanceOf(PaymentGatewayError);
      const input = chargeInput();
      await expect(
        gateway.createCharge({
          ...input,
          card: { ...input.card!, paymentMethodId: undefined },
        }),
      ).rejects.toBeInstanceOf(PaymentGatewayError);
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('getCharge', () => {
    it('consulta o pedido e mapeia os estados', async () => {
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ status: 'processed', status_detail: 'accredited' }, 'paid'],
        [{ status: 'processed', status_detail: 'partially_refunded' }, 'paid'],
        [{ status: 'refunded', status_detail: 'refunded' }, 'refunded'],
        [{ status: 'failed' }, 'failed'],
        [{ status: 'canceled' }, 'cancelled'],
        [{ status: 'expired' }, 'cancelled'],
        [{ status: 'processing' }, 'pending'],
      ];
      for (const [fields, expected] of cases) {
        fetchImpl.mockResolvedValueOnce(jsonResponse(200, order(fields)));
        const charge = await gateway.getCharge('ORD1');
        expect(charge.status).toBe(expected);
      }
      expect(sent().url).toBe('https://api.mercadopago.com/v1/orders/ORD1');
      expect(sent().method).toBe('GET');
    });
  });

  describe('refundCharge', () => {
    it('estorna o pedido inteiro com corpo vazio', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          201,
          order({
            status: 'refunded',
            status_detail: 'refunded',
            transactions: {
              refunds: [{ id: 'REF1', status: 'processed', amount: '129.90' }],
            },
          }),
        ),
      );

      const result = await gateway.refundCharge({
        gatewayChargeId: 'PAY1',
        gatewayPaymentId: 'ORD1',
        idempotencyKey: 'refund_pay-1',
      });

      const request = sent();
      expect(request.url).toBe(
        'https://api.mercadopago.com/v1/orders/ORD1/refund',
      );
      expect(request.headers['X-Idempotency-Key']).toBe('refund_pay-1');
      expect(request.body).toEqual({});
      expect(result).toMatchObject({
        status: 'refunded',
        gatewayRefundId: 'REF1',
      });
    });

    it('envia a transação e o valor no estorno parcial e fica pendente enquanto processa', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          201,
          order({
            status_detail: 'partially_refunded',
            transactions: { refunds: [{ id: 'REF2', status: 'processing' }] },
          }),
        ),
      );

      const result = await gateway.refundCharge({
        gatewayChargeId: 'PAY1',
        gatewayPaymentId: 'ORD1',
        amountCents: 800,
      });

      expect(sent().body).toEqual({
        transactions: [{ id: 'PAY1', amount: '8.00' }],
      });
      expect(sent().headers['X-Idempotency-Key']).toEqual(expect.any(String));
      expect(result.status).toBe('pending');
    });

    it('falha quando o estorno é rejeitado ou falta o id do pedido', async () => {
      fetchImpl.mockResolvedValue(
        jsonResponse(
          201,
          order({ transactions: { refunds: [{ id: 'REF3', status: 'failed' }] } }),
        ),
      );
      await expect(
        gateway.refundCharge({ gatewayChargeId: 'PAY1', gatewayPaymentId: 'ORD1' }),
      ).resolves.toMatchObject({ status: 'failed' });
      await expect(
        gateway.refundCharge({ gatewayChargeId: 'PAY1' }),
      ).rejects.toBeInstanceOf(PaymentGatewayError);
    });
  });

  describe('parseWebhook', () => {
    const body = {
      type: 'order',
      action: 'order.processed',
      data: { id: 'ORD01ABC', status: 'processed', status_detail: 'accredited' },
    };
    const headers = (value: string) => ({
      'x-signature': value,
      'x-request-id': 'req-1',
    });

    it('aceita a assinatura calculada com o data.id da query em minúsculas', () => {
      expect(
        gateway.parseWebhook({
          headers: headers(signature('ord01abc')),
          body,
          query: { 'data.id': 'ORD01ABC', type: 'order' },
        }),
      ).toEqual({
        kind: 'charge',
        gatewayPaymentId: 'ORD01ABC',
        type: 'order.processed',
      });
    });

    it('aceita a assinatura com o id como veio, usando o corpo sem a query', () => {
      expect(
        gateway.parseWebhook({ headers: headers(signature('ORD01ABC')), body })
          .kind,
      ).toBe('charge');
    });

    it('recusa assinatura de outra chave, de outro pedido, malformada ou ausente', () => {
      const invalid = [
        headers(signature('ORD01ABC', 'req-1', '1700', 'outra-chave')),
        headers(signature('OUTRO')),
        headers('ts=1700,v1=zz'),
        headers('v1=abcd'),
        {},
      ];
      for (const candidate of invalid) {
        expect(() =>
          gateway.parseWebhook({ headers: candidate, body }),
        ).toThrow(UnauthorizedException);
      }
    });

    it('recusa quando o request-id assinado não é o recebido', () => {
      expect(() =>
        gateway.parseWebhook({
          headers: {
            'x-signature': signature('ORD01ABC', 'req-1'),
            'x-request-id': 'req-2',
          },
          body,
        }),
      ).toThrow(UnauthorizedException);
    });

    it('transforma pedido reembolsado em evento de estorno com o valor devolvido', () => {
      const event = gateway.parseWebhook({
        headers: headers(signature('ORD01ABC')),
        body: {
          type: 'order',
          action: 'order.refunded',
          data: {
            id: 'ORD01ABC',
            status: 'refunded',
            status_detail: 'refunded',
            transactions: {
              payments: [{ id: 'PAY9' }],
              refunds: [{ amount: '100.00' }, { amount: '29.90' }],
            },
          },
        },
      });
      expect(event).toMatchObject({
        kind: 'refund',
        gatewayPaymentId: 'ORD01ABC',
        gatewayChargeId: 'PAY9',
        status: 'refunded',
        amountCents: 12990,
      });
    });

    it('marca reembolso parcial como parcial', () => {
      const event = gateway.parseWebhook({
        headers: headers(signature('ORD01ABC')),
        body: {
          type: 'order',
          action: 'order.processed',
          data: {
            id: 'ORD01ABC',
            status: 'processed',
            status_detail: 'partially_refunded',
            transactions: { payments: [{ id: 'PAY9' }], refunds: [{ amount: '8.00' }] },
          },
        },
      });
      expect(event).toMatchObject({
        kind: 'refund',
        status: 'partially_refunded',
        amountCents: 800,
      });
    });

    it('ignora notificações que não são de pedido', () => {
      expect(
        gateway.parseWebhook({
          headers: headers(signature('123')),
          body: { type: 'payment', action: 'payment.updated', data: { id: '123' } },
        }),
      ).toEqual({ kind: 'ignored', type: 'payment.updated' });
    });
  });
});
