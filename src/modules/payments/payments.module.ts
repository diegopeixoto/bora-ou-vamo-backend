import { Module, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { PaymentFeesModule } from '../payment-fees/payment-fees.module';
import { buildPaymentGatewayRegistry } from './gateway/gateway.factory';
import {
  PAYMENT_GATEWAY,
  PAYMENT_GATEWAYS,
  PAYMENT_REFUND_EVENT_HANDLER,
  PaymentGateway,
  PaymentGatewayRegistry,
} from './gateway/payment-gateway';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RefundsModule } from './refunds/refunds.module';
import { RefundsService } from './refunds/refunds.service';

@Module({
  imports: [
    AuthModule,
    EmailModule,
    PaymentFeesModule,
    forwardRef(() => RefundsModule),
  ],
  controllers: [PaymentsController],
  providers: [
    {
      provide: PAYMENT_GATEWAYS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): PaymentGatewayRegistry =>
        buildPaymentGatewayRegistry((key) => config.get<string>(key)),
    },
    {
      // Compatibilidade: gateway padrão (o do Pix). Código novo deve usar o
      // registro, que escolhe por meio de pagamento ou por provedor.
      provide: PAYMENT_GATEWAY,
      inject: [PAYMENT_GATEWAYS],
      useFactory: (registry: PaymentGatewayRegistry): PaymentGateway =>
        registry.forMethod('pix'),
    },
    // Webhooks de estorno do gateway são tratados pelo RefundsService.
    { provide: PAYMENT_REFUND_EVENT_HANDLER, useExisting: RefundsService },
    PaymentsService,
  ],
  exports: [PaymentsService, PAYMENT_GATEWAY, PAYMENT_GATEWAYS],
})
export class PaymentsModule {}
