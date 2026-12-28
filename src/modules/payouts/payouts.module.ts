import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { PayoutsScheduler } from './payouts.scheduler';
import { PayoutsService } from './payouts.service';

@Module({
  imports: [EmailModule],
  providers: [PayoutsService, PayoutsScheduler],
  exports: [PayoutsService],
})
export class PayoutsModule {}
