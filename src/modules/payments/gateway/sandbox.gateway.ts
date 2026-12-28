import { ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  CreateChargeInput,
  GatewayCharge,
  GatewayWebhookEvent,
  PaymentGateway,
  PaymentGatewayError,
  RefundChargeInput,
  RefundChargeResult,
  WebhookRequest,
} from './payment-gateway';

/**
 * Gateway de simulação para desenvolvimento e QA. Não cobra nada: gera um
 * Pix fictício e fica pendente até alguém chamar
 * `POST /payments/webhooks/sandbox` com `{ paymentId, status }`.
 */
export class SandboxGateway implements PaymentGateway {
  readonly provider = 'sandbox';
  readonly publicKey = null;

  constructor(private readonly enabled: boolean) {}

  createCharge(input: CreateChargeInput): Promise<GatewayCharge> {
    this.assertEnabled();
    const id = `sandbox_${randomBytes(6).toString('hex')}`;
    const amount = (input.amountCents / 100).toFixed(2);
    const pix = input.method === 'pix';
    return Promise.resolve({
      gatewayPaymentId: id,
      gatewayChargeId: `${id}_ch`,
      status: 'pending',
      amountCents: input.amountCents,
      pixPayload: pix
        ? `00020126580014BR.GOV.BCB.PIX0136${id}52040000530398654${String(
            amount.length,
          ).padStart(2, '0')}${amount}5802BR5913BORA OU VAMO6009SALVADOR62070503***6304ABCD`
        : null,
      pixExpiresAt: pix
        ? new Date(Date.now() + (input.pix?.expiresInSeconds ?? 900) * 1000)
        : null,
      failureReason: null,
      paymentId: input.paymentId,
      raw: null,
    });
  }

  getCharge(): Promise<GatewayCharge> {
    return Promise.reject(
      new PaymentGatewayError('Sandbox não guarda cobranças', null, null),
    );
  }

  refundCharge(input: RefundChargeInput): Promise<RefundChargeResult> {
    this.assertEnabled();
    return Promise.resolve({
      status: 'refunded',
      gatewayRefundId: `${input.gatewayChargeId}_refund`,
      raw: null,
    });
  }

  parseWebhook(_request: WebhookRequest): GatewayWebhookEvent {
    // O webhook do sandbox traz o status no próprio corpo e é tratado
    // direto no PaymentsService; não passa por aqui.
    return { kind: 'ignored', type: 'sandbox' };
  }

  private assertEnabled() {
    if (!this.enabled) {
      throw new ServiceUnavailableException(
        'Pagamento indisponível: gateway não configurado',
      );
    }
  }
}
