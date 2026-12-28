import { Module, forwardRef } from '@nestjs/common';
import { EmailModule } from '../../email/email.module';
import { PayoutsModule } from '../../payouts/payouts.module';
import { PaymentsModule } from '../payments.module';
import { AdminRefundsController } from './admin-refunds.controller';
import { RefundsScheduler } from './refunds.scheduler';
import { RefundsService } from './refunds.service';

@Module({
  // PaymentsModule entrega o gateway (PAYMENT_GATEWAY) e recebe de volta o
  // RefundsService como handler dos webhooks de estorno: por isso o forwardRef.
  imports: [EmailModule, PayoutsModule, forwardRef(() => PaymentsModule)],
  controllers: [AdminRefundsController],
  providers: [RefundsService, RefundsScheduler],
  exports: [RefundsService],
})
export class RefundsModule {}
