import { Module } from '@nestjs/common';
import { AdminPaymentFeesController } from './admin-payment-fees.controller';
import { PaymentFeesService } from './payment-fees.service';

@Module({
  controllers: [AdminPaymentFeesController],
  providers: [PaymentFeesService],
  exports: [PaymentFeesService],
})
export class PaymentFeesModule {}
