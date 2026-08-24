import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cookieParser());

  const corsOrigins = configService.get<string>('CORS_ORIGINS', '');
  const allowedOrigins = corsOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const isDev = configService.get<string>('NODE_ENV') !== 'production';

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      if (
        isDev &&
        /^https:\/\/[a-z0-9-]+\.(ngrok-free\.app|ngrok\.app|ngrok\.io)$/i.test(
          origin,
        )
      ) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerEnabled = configService.get<boolean>('SWAGGER_ENABLED', false);
  if (swaggerEnabled && configService.get<string>('NODE_ENV') === 'production') {
    logger.warn(
      'Swagger (/docs) está habilitado em produção via SWAGGER_ENABLED=true — confirme que isso é intencional.',
    );
  }
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Bora ou Vamo API')
      .setDescription(
        [
          'API REST compartilhada pelos clients:',
          '- **Mobile** (`bora_vamo_app` / Expo) — atleta',
          '- **Web** (`bora-ou-vamo-web` / Next) — site público + painel do organizador',
          '',
          'Contrato: dinheiro em centavos (`integer`), datas ISO-8601 UTC, auth Bearer JWT.',
          'Roles: `ATHLETE` | `ORGANIZER` | `ADMIN`. Rotas de gestão usam `@AuthRoles(ORGANIZER)`.',
        ].join('\n'),
      )
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          in: 'header',
        },
        'access-token',
      )
      .addTag('health')
      .addTag('auth')
      .addTag('onboarding')
      .addTag('users')
      .addTag('settings')
      .addTag('events', 'Leitura pública / descoberta (mobile + site)')
      .addTag('organizer-events', 'CRUD de eventos do produtor (web admin)')
      .addTag('organizations', 'Organização, KYC, equipe e conta bancária (web admin)')
      .addTag('organizer-dashboard', 'KPIs do painel (web admin)')
      .addTag('organizer-checkin', 'Check-in operacional (web admin)')
      .addTag('organizer-finance', 'Extrato e repasses (web admin)')
      .addTag('organizer-coupons', 'Cupons do produtor (web admin)')
      .addTag('organizer-campaigns', 'Comunicação push/e-mail (web admin)')
      .addTag('platform-admin', 'Painel interno (ADMIN) — KYC e gestão de admins')
      .addTag(
        'platform-admin-emails',
        'Templates de e-mail Bora ou Vamo (header/footer + marcador BV)',
      )
      .addTag('platform-admin-logs', 'Logs e auditoria da plataforma (ADMIN)')
      .addTag('search')
      .addTag('registrations', 'Inscrições / carteira do atleta (mobile)')
      .addTag('payments')
      .addTag('workouts')
      .addTag('feed')
      .addTag('athletes')
      .addTag('ranking')
      .addTag('clubs')
      .addTag('chats')
      .addTag('gamification')
      .addTag('notifications')
      .addTag('media')
      .addTag('content')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document, {
      jsonDocumentUrl: 'docs/json',
      swaggerOptions: {
        persistAuthorization: true,
        tagsSorter: 'alpha',
        operationsSorter: 'alpha',
      },
    });
  }

  const port = configService.get<number>('PORT', 3000);
  await app.listen(port);
  logger.log(`API listening on port ${port}`);
}

void bootstrap();
