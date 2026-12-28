import { Module, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { PaymentFeesModule } from '../payment-fees/payment-fees.module';
import { PagarmeGateway } from './gateway/pagarme.gateway';
import {
  PAYMENT_GATEWAY,
  PAYMENT_REFUND_EVENT_HANDLER,
  PaymentGateway,
} from './gateway/payment-gateway';
import { SandboxGateway } from './gateway/sandbox.gateway';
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
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService): PaymentGateway => {
        if (config.get<string>('PAYMENT_PROVIDER') === 'pagarme') {
          return new PagarmeGateway({
            secretKey: config.getOrThrow<string>('PAGARME_SECRET_KEY'),
            publicKey: config.get<string>('PAGARME_PUBLIC_KEY') || null,
            webhookUser: config.getOrThrow<string>('PAGARME_WEBHOOK_USER'),
            webhookPassword: config.getOrThrow<string>(
              'PAGARME_WEBHOOK_PASSWORD',
            ),
            baseUrl: config.get<string>('PAGARME_BASE_URL') || undefined,
            statementDescriptor:
              config.get<string>('PAGARME_STATEMENT_DESCRIPTOR') ||
              'BORAOUVAMO',
          });
        }
        // Sandbox nunca cobra de verdade; em produção ele recusa criar
        // cobrança em vez de entregar um Pix fictício ao atleta.
        return new SandboxGateway(
          config.get<string>('NODE_ENV') !== 'production',
        );
      },
    },
    // Webhooks de estorno do gateway são tratados pelo RefundsService.
    { provide: PAYMENT_REFUND_EVENT_HANDLER, useExisting: RefundsService },
    PaymentsService,
  ],
  exports: [PaymentsService, PAYMENT_GATEWAY],
})
export class PaymentsModule {}
