import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';
import { AppConfigModule } from './config/config.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { RequestLoggingInterceptor } from './common/interceptors/request-logging.interceptor';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { REDIS_CLIENT } from './redis/redis.constants';
import { AuthModule } from './modules/auth/auth.module';
import { CommunityModule } from './modules/community/community.module';
import { ContentModule } from './modules/content/content.module';
import { EmailModule } from './modules/email/email.module';
import { EventsModule } from './modules/events/events.module';
import { GamificationModule } from './modules/gamification/gamification.module';
import { HealthModule } from './modules/health/health.module';
import { MediaModule } from './modules/media/media.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { OrganizerModule } from './modules/organizer/organizer.module';
import { PaymentFeesModule } from './modules/payment-fees/payment-fees.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { RefundsModule } from './modules/payments/refunds/refunds.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { PlatformAdminModule } from './modules/platform-admin/platform-admin.module';
import { PublicCheckoutModule } from './modules/public-checkout/public-checkout.module';
import { RegistrationsModule } from './modules/registrations/registrations.module';
import { ReservationsModule } from './modules/reservations/reservations.module';
import { SearchModule } from './modules/search/search.module';
import { SettingsModule } from './modules/settings/settings.module';
import { SystemLogsModule } from './modules/system-logs/system-logs.module';
import { UsersModule } from './modules/users/users.module';
import { WorkoutsModule } from './modules/workouts/workouts.module';

@Module({
  imports: [
    AppConfigModule,
    RedisModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (configService: ConfigService, redis: Redis | null) => {
        const throttlers = [
          {
            ttl: Number(configService.get('THROTTLE_TTL') ?? 60_000),
            limit: Number(configService.get('THROTTLE_LIMIT') ?? 100),
          },
        ];

        if (!redis) {
          if (configService.get<string>('NODE_ENV') === 'production') {
            // Storage em memória não é compartilhado entre instâncias —
            // em produção com mais de um processo/pod isso esvazia o rate
            // limit de login/OTP na prática. Falhar o boot é melhor do que
            // subir silenciosamente sem essa proteção.
            throw new Error(
              'Redis indisponível em produção — o rate limiter não pode cair para armazenamento em memória (não é compartilhado entre instâncias).',
            );
          }
          return { throttlers };
        }

        return {
          throttlers,
          storage: new ThrottlerStorageRedisService(redis),
        };
      },
    }),
    PrismaModule,
    ReservationsModule,
    SystemLogsModule,
    HealthModule,
    AuthModule,
    OnboardingModule,
    UsersModule,
    SettingsModule,
    EventsModule,
    OrganizerModule,
    PlatformAdminModule,
    SearchModule,
    RegistrationsModule,
    PaymentFeesModule,
    PaymentsModule,
    RefundsModule,
    PayoutsModule,
    PublicCheckoutModule,
    WorkoutsModule,
    CommunityModule,
    GamificationModule,
    NotificationsModule,
    MediaModule,
    ContentModule,
    EmailModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLoggingInterceptor,
    },
  ],
})
export class AppModule {}
