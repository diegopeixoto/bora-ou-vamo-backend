import { Injectable } from '@nestjs/common';
import {
  RefundChargeInput,
  RefundChargeResult,
  RefundGateway,
} from './refund-gateway';

/**
 * Estorno de pagamentos do provider "sandbox" (dev/QA): não há dinheiro
 * envolvido, então só confirma. Pagamento de qualquer provider real é recusado
 * aqui — nunca marcar como devolvido um dinheiro que não foi devolvido.
 */
@Injectable()
export class SandboxRefundGateway implements RefundGateway {
  refundCharge(input: RefundChargeInput): Promise<RefundChargeResult> {
    if (input.provider && input.provider !== 'sandbox') {
      return Promise.resolve({
        status: 'failed',
        message: `Estorno indisponível: gateway "${input.provider}" não está conectado`,
      });
    }
    return Promise.resolve({
      status: 'refunded',
      gatewayRefundId: `sandbox_refund_${input.gatewayChargeId}`,
    });
  }
}
