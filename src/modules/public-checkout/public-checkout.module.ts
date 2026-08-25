import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { PublicCheckoutController } from './public-checkout.controller';
import { PublicCheckoutService } from './public-checkout.service';

@Module({
  imports: [PaymentsModule],
  controllers: [PublicCheckoutController],
  providers: [PublicCheckoutService],
})
export class PublicCheckoutModule {}
