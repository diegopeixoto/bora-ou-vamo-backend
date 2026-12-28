import { Logger, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import {
  CreateChargeInput,
  GatewayCharge,
  GatewayChargeStatus,
  GatewayWebhookEvent,
  PaymentGateway,
  PaymentGatewayError,
  RefundChargeInput,
  RefundChargeResult,
  WebhookRequest,
} from './payment-gateway';

export interface PagarmeOptions {
  secretKey: string;
  publicKey: string | null;
  /** Basic auth configurado no webhook do painel do Pagar.me. */
  webhookUser: string;
  webhookPassword: string;
  /** Nome na fatura do cartão (até 13 caracteres para clientes PSP). */
  statementDescriptor: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

type Json = Record<string, unknown>;

const REFUND_EVENTS: Record<
  string,
  'refunded' | 'partially_refunded' | 'failed'
> = {
  'charge.refunded': 'refunded',
  'charge.partial_canceled': 'partially_refunded',
  'charge.refund_failed': 'failed',
};

/**
 * Cliente da API v5 do Pagar.me (https://api.pagar.me/core/v5).
 * Um pedido fechado com um único pagamento por inscrição.
 */
export class PagarmeGateway implements PaymentGateway {
  readonly provider = 'pagarme';
  readonly publicKey: string | null;

  private readonly logger = new Logger(PagarmeGateway.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: PagarmeOptions) {
    this.publicKey = options.publicKey;
    this.baseUrl = (options.baseUrl ?? 'https://api.pagar.me/core/v5').replace(
      /\/$/,
      '',
    );
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createCharge(input: CreateChargeInput): Promise<GatewayCharge> {
    const payment: Json = { payment_method: input.method };

    if (input.method === 'pix') {
      payment.pix = { expires_in: input.pix?.expiresInSeconds ?? 900 };
    } else {
      if (!input.card) {
        throw new PaymentGatewayError('Dados do cartão ausentes', null, null);
      }
      const address = input.card.billingAddress;
      payment.credit_card = {
        installments: input.card.installments,
        statement_descriptor: this.options.statementDescriptor.slice(0, 13),
        operation_type: 'auth_and_capture',
        card_token: input.card.token,
        card: {
          billing_address: {
            line_1: address.line1,
            ...(address.line2 ? { line_2: address.line2 } : {}),
            zip_code: address.zipCode,
            city: address.city,
            state: address.state,
            country: address.country,
          },
        },
      };
    }

    const phone = input.customer.phone.replace(/\D/g, '');
    const document = input.customer.document.replace(/\D/g, '');

    const body: Json = {
      code: input.paymentId,
      closed: true,
      items: [
        {
          code: input.registrationId,
          amount: input.amountCents,
          description: input.description.slice(0, 256),
          quantity: 1,
        },
      ],
      customer: {
        name: input.customer.name.slice(0, 64),
        email: input.customer.email,
        type: document.length > 11 ? 'company' : 'individual',
        document,
        document_type: document.length > 11 ? 'CNPJ' : 'CPF',
        phones: {
          mobile_phone: {
            country_code: '55',
            area_code: phone.slice(0, 2),
            number: phone.slice(2),
          },
        },
      },
      payments: [payment],
      metadata: {
        payment_id: input.paymentId,
        registration_id: input.registrationId,
      },
    };

    const order = await this.request('POST', '/orders', body, {
      'Idempotency-Key': input.idempotencyKey,
    });
    return this.toCharge(order);
  }

  async getCharge(gatewayPaymentId: string): Promise<GatewayCharge> {
    const order = await this.request(
      'GET',
      `/orders/${encodeURIComponent(gatewayPaymentId)}`,
    );
    return this.toCharge(order);
  }

  async refundCharge(input: RefundChargeInput): Promise<RefundChargeResult> {
    const charge = await this.request(
      'DELETE',
      `/charges/${encodeURIComponent(input.gatewayChargeId)}`,
      input.amountCents != null ? { amount: input.amountCents } : undefined,
      input.idempotencyKey
        ? { 'Idempotency-Key': input.idempotencyKey }
        : undefined,
    );
    const status = this.str(charge.status);
    const transaction = this.obj(charge.last_transaction);
    const refunded = status === 'canceled' || status === 'refunded';
    const pending =
      status === 'processing' ||
      this.str(transaction.status) === 'pending_refund' ||
      this.str(transaction.status) === 'waiting_cancellation';
    return {
      status: refunded ? 'refunded' : pending ? 'pending' : 'failed',
      gatewayRefundId: this.str(transaction.id) ?? undefined,
      raw: charge,
    };
  }

  parseWebhook(request: WebhookRequest): GatewayWebhookEvent {
    this.assertWebhookAuth(request.headers.authorization);

    const payload = this.obj(request.body);
    const type = this.str(payload.type) ?? '';
    const data = this.obj(payload.data);
    const dataId = this.str(data.id);

    if (type.startsWith('order.')) {
      if (!dataId) return { kind: 'ignored', type };
      return { kind: 'charge', gatewayPaymentId: dataId, type };
    }

    if (type.startsWith('charge.')) {
      const orderId = this.str(this.obj(data.order).id);
      if (!orderId || !dataId) return { kind: 'ignored', type };

      const refundStatus = REFUND_EVENTS[type];
      if (refundStatus) {
        const amount =
          this.num(data.canceled_amount) ?? this.num(data.amount) ?? null;
        return {
          kind: 'refund',
          gatewayPaymentId: orderId,
          gatewayChargeId: dataId,
          status: refundStatus,
          amountCents: amount,
          type,
          raw: payload,
        };
      }
      return { kind: 'charge', gatewayPaymentId: orderId, type };
    }

    return { kind: 'ignored', type };
  }

  private assertWebhookAuth(header: string | string[] | undefined) {
    const value = Array.isArray(header) ? header[0] : header;
    const expected = `Basic ${Buffer.from(
      `${this.options.webhookUser}:${this.options.webhookPassword}`,
    ).toString('base64')}`;
    const received = Buffer.from(value ?? '');
    const wanted = Buffer.from(expected);
    if (
      received.length !== wanted.length ||
      !timingSafeEqual(received, wanted)
    ) {
      throw new UnauthorizedException('Webhook não autorizado');
    }
  }

  private toCharge(order: Json): GatewayCharge {
    const charges = Array.isArray(order.charges) ? order.charges : [];
    const charge = this.obj(charges[charges.length - 1]);
    const transaction = this.obj(charge.last_transaction);
    const metadata = this.obj(order.metadata);
    const status = this.mapStatus(
      this.str(charge.status) ?? this.str(order.status),
    );
    const expiresAt = this.str(transaction.expires_at);

    return {
      gatewayPaymentId: this.str(order.id) ?? '',
      gatewayChargeId: this.str(charge.id),
      status,
      amountCents: this.num(charge.amount) ?? this.num(order.amount),
      pixPayload: this.str(transaction.qr_code),
      pixExpiresAt: expiresAt ? new Date(expiresAt) : null,
      failureReason:
        status === 'failed' ? this.failureReason(transaction) : null,
      paymentId: this.str(metadata.payment_id) ?? this.str(order.code),
      raw: order,
    };
  }

  private mapStatus(status: string | null): GatewayChargeStatus {
    switch (status) {
      case 'paid':
      case 'overpaid':
        return 'paid';
      case 'failed':
      case 'underpaid':
        return 'failed';
      case 'canceled':
        return 'cancelled';
      case 'refunded':
      case 'chargedback':
        return 'refunded';
      default:
        return 'pending';
    }
  }

  private failureReason(transaction: Json): string {
    const acquirer = this.str(transaction.acquirer_message);
    if (acquirer) return acquirer;
    const errors = this.obj(transaction.gateway_response).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      const message = this.str(this.obj(errors[0]).message);
      if (message) return message;
    }
    return 'Pagamento recusado';
  }

  private async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: Json,
    headers?: Record<string, string>,
  ): Promise<Json> {
    const auth = Buffer.from(`${this.options.secretKey}:`).toString('base64');
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      this.logger.error(
        `Pagar.me ${method} ${path} sem resposta: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
      throw new PaymentGatewayError(
        'Gateway de pagamento indisponível',
        null,
        null,
      );
    }

    const text = await response.text();
    let json: Json = {};
    try {
      json = text ? (JSON.parse(text) as Json) : {};
    } catch {
      json = { raw: text };
    }

    if (!response.ok) {
      const message = this.str(json.message) ?? `HTTP ${response.status}`;
      // Nunca logar o corpo enviado: pode conter token de cartão e CPF.
      this.logger.warn(
        `Pagar.me ${method} ${path} respondeu ${response.status}: ${message}`,
      );
      throw new PaymentGatewayError(message, response.status, json);
    }

    return json;
  }

  private obj(value: unknown): Json {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Json)
      : {};
  }

  private str(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null;
  }

  private num(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
}
