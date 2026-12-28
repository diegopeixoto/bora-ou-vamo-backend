/**
 * O que o estorno precisa do gateway de pagamento. É um recorte da porta
 * `PaymentGateway` (src/modules/payments/gateway/payment-gateway.ts) da
 * integração com o Pagar.me: quando ela estiver no ar, o RefundsModule passa
 * a registrar `{ provide: REFUND_GATEWAY, useExisting: PAYMENT_GATEWAY }`.
 */
export const REFUND_GATEWAY = Symbol('REFUND_GATEWAY');

export type RefundChargeInput = {
  /** Provider gravado no pagamento (`Payment.gatewayProvider`). */
  provider: string | null;
  /** Id da cobrança no gateway (ch_... no Pagar.me). */
  gatewayChargeId: string;
  /** Omitido = estorno total. */
  amountCents?: number;
  idempotencyKey?: string;
};

export type RefundChargeResult = {
  status: 'refunded' | 'pending' | 'failed';
  gatewayRefundId?: string;
  /** Motivo legível quando `failed`. */
  message?: string;
  raw?: unknown;
};

export interface RefundGateway {
  refundCharge(input: RefundChargeInput): Promise<RefundChargeResult>;
}

/** Evento de estorno vindo do webhook do gateway. */
export type GatewayRefundEvent = {
  gatewayPaymentId: string;
  gatewayChargeId: string;
  status: 'refunded' | 'partially_refunded' | 'failed';
  amountCents: number | null;
  raw?: unknown;
};
