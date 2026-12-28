import { Module } from '@nestjs/common';
import { EmailModule } from '../../email/email.module';
import { PayoutsModule } from '../../payouts/payouts.module';
import { AdminRefundsController } from './admin-refunds.controller';
import { REFUND_GATEWAY } from './refund-gateway';
import { RefundsScheduler } from './refunds.scheduler';
import { RefundsService } from './refunds.service';
import { SandboxRefundGateway } from './sandbox-refund.gateway';

@Module({
  imports: [EmailModule, PayoutsModule],
  controllers: [AdminRefundsController],
  providers: [
    RefundsService,
    RefundsScheduler,
    // Troca por `useExisting: PAYMENT_GATEWAY` quando a integração do
    // Pagar.me (src/modules/payments/gateway) estiver no ar.
    { provide: REFUND_GATEWAY, useClass: SandboxRefundGateway },
  ],
  exports: [RefundsService],
})
export class RefundsModule {}
