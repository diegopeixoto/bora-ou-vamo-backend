/**
 * Porta do gateway de pagamento. O resto do sistema fala só com esta
 * interface; a implementação real é o Pagar.me (`pagarme.gateway.ts`) e a
 * de desenvolvimento é o sandbox (`sandbox.gateway.ts`), escolhidas por
 * `PAYMENT_PROVIDER`.
 */
export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

/** Handler opcional para eventos de estorno recebidos por webhook. */
export const PAYMENT_REFUND_EVENT_HANDLER = Symbol(
  'PAYMENT_REFUND_EVENT_HANDLER',
);

export type GatewayChargeStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export type GatewayMethod = 'pix' | 'credit_card';

export interface GatewayCustomer {
  name: string;
  email: string;
  /** CPF ou CNPJ, só dígitos. */
  document: string;
  /** Telefone com DDD, só dígitos (10 ou 11). */
  phone: string;
}

export interface GatewayBillingAddress {
  /** "número, rua, bairro" — formato pedido pelo Pagar.me em `line_1`. */
  line1: string;
  line2?: string;
  zipCode: string;
  city: string;
  state: string;
  country: string;
}

export interface CreateChargeInput {
  /** Id do Payment local; vira `code` do pedido e vai em `metadata`. */
  paymentId: string;
  registrationId: string;
  amountCents: number;
  description: string;
  method: GatewayMethod;
  customer: GatewayCustomer;
  /** Chave de idempotência repassada ao gateway. */
  idempotencyKey: string;
  pix?: { expiresInSeconds: number };
  card?: {
    /** Token gerado no navegador com a chave pública do gateway. */
    token: string;
    installments: number;
    billingAddress: GatewayBillingAddress;
  };
}

export interface GatewayCharge {
  /** Id do pedido no gateway (Pagar.me: `or_...`). */
  gatewayPaymentId: string;
  /** Id da cobrança no gateway (Pagar.me: `ch_...`). Usado no estorno. */
  gatewayChargeId: string | null;
  status: GatewayChargeStatus;
  amountCents: number | null;
  /** Pix copia e cola (BR Code). */
  pixPayload: string | null;
  pixExpiresAt: Date | null;
  /** Motivo legível quando `status` é `failed`. */
  failureReason: string | null;
  /** Id do Payment local devolvido pelo gateway (`metadata.payment_id`). */
  paymentId: string | null;
  raw: unknown;
}

export interface RefundChargeInput {
  gatewayChargeId: string;
  /** Omitido = estorno total. */
  amountCents?: number;
  idempotencyKey?: string;
}

export interface RefundChargeResult {
  status: 'refunded' | 'pending' | 'failed';
  gatewayRefundId?: string;
  raw: unknown;
}

export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  rawBody?: Buffer;
}

export type GatewayWebhookEvent =
  | {
      kind: 'charge';
      /** Id do pedido no gateway, a ser reconsultado antes de confiar. */
      gatewayPaymentId: string;
      type: string;
    }
  | {
      kind: 'refund';
      gatewayPaymentId: string;
      gatewayChargeId: string;
      status: 'refunded' | 'partially_refunded' | 'failed';
      amountCents: number | null;
      type: string;
      raw: unknown;
    }
  | { kind: 'ignored'; type: string };

export interface PaymentGateway {
  /** Nome gravado em `Payment.gatewayProvider`. */
  readonly provider: string;
  /** Chave pública para tokenizar cartão no navegador, se houver. */
  readonly publicKey: string | null;

  createCharge(input: CreateChargeInput): Promise<GatewayCharge>;
  /** Consulta o estado atual do pedido direto no gateway. */
  getCharge(gatewayPaymentId: string): Promise<GatewayCharge>;
  refundCharge(input: RefundChargeInput): Promise<RefundChargeResult>;
  /**
   * Autentica e interpreta um webhook. Lança `UnauthorizedException` se a
   * origem não puder ser verificada.
   */
  parseWebhook(request: WebhookRequest): GatewayWebhookEvent;
}

export interface PaymentRefundEventHandler {
  handleGatewayRefundEvent(input: {
    gatewayPaymentId: string;
    gatewayChargeId: string;
    status: 'refunded' | 'partially_refunded' | 'failed';
    amountCents: number | null;
    raw: unknown;
  }): Promise<void>;
}

/** Erro de comunicação ou de regra devolvido pelo gateway. */
export class PaymentGatewayError extends Error {
  constructor(
    message: string,
    readonly statusCode: number | null,
    readonly raw: unknown,
  ) {
    super(message);
    this.name = 'PaymentGatewayError';
  }
}
