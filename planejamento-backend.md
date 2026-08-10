# Planejamento Backend — Bora ou Vamo

> App: Expo + React Native (dados hoje 100% mockados)  
> Referências frontend: [`PLANEJAMENTO.md`](./PLANEJAMENTO.md) · [`PROGRESSO.md`](./PROGRESSO.md)  
> Fontes técnicas (Context7): NestJS Docs, NestJS Throttler, Prisma, Express security patterns  
> Atualizado em: 04/08/2026

---

## 1. Objetivo

Substituir os mocks (`src/mocks/*`) por uma API REST versionada, segura e escalável, cobrindo:

| Domínio | Origem no app |
|---------|---------------|
| Autenticação / Onboarding | `auth.ts`, telas auth |
| Perfil / Preferências | `profileStore`, `settingsStore` |
| Eventos / Mapa / Filtros | `appData.ts` |
| Inscrições / Ingressos | `registrationStore` |
| Pagamentos / Cupons / Cartões | `paymentStore` |
| Treinos / Sessões | `workoutStore` |
| Comunidade / Chat / Clubes | `communityStore` |
| Gamificação / Ranking | `gamificationStore` |
| Notificações | `mockNotifications` |

---

## 2. Stack

| Camada | Tecnologia | Motivo |
|--------|------------|--------|
| Runtime | Node.js 22 LTS | Estável, alinhado ao ecossistema TS |
| Framework | **NestJS** | Módulos, DI, Guards, Pipes, Filters — padrão enterprise |
| Linguagem | TypeScript strict | Mesmo paradigma do app |
| Banco | **PostgreSQL** (decisão fechada) | Relacional, JSON/GIN, índices geo/filtros, maduro em produção |
| ORM | **Prisma** + PostgreSQL | Schema tipado, migrations, relações claras |
| Cache / filas | Redis + BullMQ | OTP, rate limit, jobs de pagamento/push |
| Auth | Passport + JWT (access + refresh) | Padrão NestJS (`@nestjs/jwt`, `JwtAuthGuard`) |
| Validação | `class-validator` + `ValidationPipe` global | DTOs por rota |
| Docs API | **Swagger / OpenAPI** (`@nestjs/swagger`) | Contrato vivo para o app + QA |
| Upload | S3-compatible (R2/S3) | Fotos de perfil, eventos, feed |
| Pagamentos | Gateway BR (Mercado Pago / PagSeguro) | PIX, boleto, cartão |
| Push | Expo Push / FCM | Notificações do app |
| Realtime (fase 2) | Socket.IO ou Nest WebSockets | Chat |

### 2.1 PostgreSQL (decisão fechada)

- Provider Prisma: `provider = "postgresql"`
- Connection: `DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/bora_vamo?schema=public`
- Extensões úteis no setup: `pgcrypto` (uuid), opcional `postgis` (fase mapa avançado)
- Migrations versionadas via Prisma Migrate — sem schema drift manual
- Ambientes: DB separado para `local` / `staging` / `production`

### Por que NestJS (e não Express puro)

Express continua válido (Helmet, CORS, error middleware), mas NestJS adiciona de fábrica:

- Arquitetura modular por domínio
- `JwtAuthGuard` / `LocalAuthGuard` (Passport)
- `ThrottlerGuard` global (`@nestjs/throttler`)
- Pipes de validação e exception filters padronizados
- Escalabilidade por módulos sem virar “spaghetti” de routers

---

## 2.2 Swagger / OpenAPI (obrigatório)

Documentação interativa da API com `@nestjs/swagger`, alinhada ao NestJS OpenAPI (Context7).

### Objetivos

- Contrato único entre backend e app mobile
- Testar rotas no browser (Bearer JWT)
- Exportar `openapi.json` para gerar client TS no app (opcional)
- Toda rota da seção 7 **deve** aparecer no Swagger antes do merge

### Pacotes

```bash
npm i @nestjs/swagger
```

### Bootstrap (`main.ts`)

```typescript
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Bora ou Vamo API')
    .setDescription('API REST do app Bora ou Vamo — atletas, eventos, pagamentos, treinos e comunidade')
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', in: 'header' },
      'access-token',
    )
    .addTag('health')
    .addTag('auth')
    .addTag('onboarding')
    .addTag('users')
    .addTag('settings')
    .addTag('events')
    .addTag('search')
    .addTag('registrations')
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

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

### URLs

| Ambiente | UI Swagger | Spec JSON |
|----------|------------|-----------|
| Local | `http://localhost:3000/docs` | `http://localhost:3000/docs/json` |
| Staging | `https://api-staging.../docs` | `https://api-staging.../docs/json` |
| Production | **desabilitado** ou protegido (basic auth / IP allowlist) | export no CI |

Em produção: não expor UI pública sem proteção. Preferir gerar artefato OpenAPI no pipeline.

### Convenções por controller / DTO

| Decorator | Uso |
|-----------|-----|
| `@ApiTags('events')` | Agrupar endpoints do módulo |
| `@ApiBearerAuth('access-token')` | Rotas autenticadas |
| `@ApiOperation({ summary })` | Descrição curta da operação |
| `@ApiResponse({ status, type })` | Respostas de sucesso/erro |
| `@ApiProperty()` / `@ApiPropertyOptional()` | Campos dos DTOs (obrigatório para modelos no Swagger) |
| `@ApiQuery` / `@ApiParam` | Query/path params |
| `@ApiBody` | Quando o body não for inferido pelo DTO |
| `@ApiUnauthorizedResponse` | 401 documentado |
| `@ApiForbiddenResponse` | 403 documentado |

### Decorator composto de auth (padrão do projeto)

```typescript
import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

export function Auth() {
  return applyDecorators(
    UseGuards(JwtAuthGuard),
    ApiBearerAuth('access-token'),
    ApiUnauthorizedResponse({ description: 'Unauthorized' }),
  );
}
```

### Exemplo mínimo de controller documentado

```typescript
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  @Post('login')
  @ApiOperation({ summary: 'Login com e-mail e senha' })
  @ApiResponse({ status: 200, description: 'Tokens + usuário' })
  @ApiResponse({ status: 401, description: 'Credenciais inválidas' })
  login(@Body() dto: LoginDto) { /* ... */ }

  @Get('me')
  @Auth()
  @ApiOperation({ summary: 'Usuário autenticado' })
  me(@Req() req: AuthenticatedRequest) { /* ... */ }
}
```

```typescript
export class LoginDto {
  @ApiProperty({ example: 'atleta@bora.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '********', minLength: 6 })
  @IsString()
  @MinLength(6)
  password: string;
}
```

### Tags Swagger ↔ módulos

| Tag | Módulo Nest |
|-----|-------------|
| `health` | HealthModule |
| `auth` | AuthModule |
| `onboarding` | OnboardingModule |
| `users` | UsersModule |
| `settings` | SettingsModule |
| `events` | EventsModule |
| `search` | SearchModule |
| `registrations` | RegistrationsModule |
| `payments` | PaymentsModule |
| `workouts` | WorkoutsModule |
| `feed` / `athletes` / `clubs` / `chats` / `ranking` | CommunityModule (ou submódulos) |
| `gamification` | GamificationModule |
| `notifications` | NotificationsModule |
| `media` | MediaModule |
| `content` | ContentModule |

### DoD Swagger (por PR de feature)

- [ ] Controller com `@ApiTags`
- [ ] Rotas auth com `@Auth()` / `@ApiBearerAuth`
- [ ] DTOs com `@ApiProperty` em todos os campos públicos
- [ ] Status 2xx/4xx relevantes documentados
- [ ] Spec acessível em `/docs` no ambiente local/staging

---

## 3. Arquitetura

### 3.1 Estilo

**Modular monolith** (NestJS) com bounded contexts claros.  
Cada domínio = Module + Controller + Service + Repository (Prisma).  
Evolução futura: extrair Payments / Chat / Notifications como serviços se a carga exigir.

```
┌─────────────┐     HTTPS/TLS      ┌──────────────────────────────┐
│ App RN/Expo │ ─────────────────► │ API Gateway / Load Balancer  │
└─────────────┘                    └──────────────┬───────────────┘
                                                  │
                                       ┌──────────▼──────────┐
                                       │   NestJS (API v1)   │
                                       │  Guards · Pipes ·   │
                                       │  Interceptors       │
                                       └──────────┬──────────┘
                          ┌───────────────────────┼───────────────────────┐
                          ▼                       ▼                       ▼
                   PostgreSQL                  Redis                   S3/R2
                   (Prisma)              (cache/OTP/filas)           (mídia)
                                              │
                                              ▼
                                         BullMQ workers
                                    (webhooks, push, XP)
```

### 3.2 Camadas (por módulo)

```
Controller  →  valida DTO, auth, status HTTP
Service     →  regras de negócio / orquestração
Repository  →  Prisma (acesso a dados)
Domain      →  entities, enums, erros de domínio
Infra       →  gateway pagamento, e-mail/SMS, storage, push
```

### 3.3 Padrões de projeto

| Padrão | Onde |
|--------|------|
| **Module / DI** | NestJS modules |
| **DTO + ValidationPipe** | entrada de todas as rotas |
| **Repository** | encapsular Prisma |
| **Strategy** | auth (local, Google, Apple); pagamento (pix/card/boleto) |
| **Facade** | `CheckoutService` (cupom + fee + gateway + inscrição) |
| **Observer / Events** | `EventEmitter` interno → XP, notificações, webhooks |
| **CQRS leve** | leituras pesadas (ranking, feed) vs comandos de escrita |
| **Idempotency-Key** | POST pagamento / inscrição |
| **Outbox** | eventos de domínio persistidos + worker |

### 3.4 Estrutura de pastas sugerida

```
apps/api/
  src/
    main.ts
    app.module.ts
    common/           # filters, interceptors, guards, decorators, dto base
    config/           # ConfigModule (env tipado)
    prisma/
    modules/
      auth/
      users/
      events/
      registrations/
      payments/
      workouts/
      community/
      gamification/
      notifications/
      media/
      health/
    jobs/             # processors BullMQ
```

---

## 4. Segurança (obrigatório desde o dia 1)

Baseado em práticas NestJS (Helmet, CORS, Throttler) + Express security patterns.

| Controle | Implementação |
|----------|---------------|
| HTTPS only | TLS no edge; HSTS |
| Headers | `helmet()` global |
| CORS | whitelist de origins (Expo web + apps); `credentials` se necessário |
| Rate limit | `ThrottlerModule` global + limites mais rígidos em `/auth/*` e `/otp/*` |
| Auth | JWT access curto (15m) + refresh rotativo (7–30d) em httpOnly (web) / SecureStore (mobile) |
| Senha | `argon2id` (ou bcrypt custo ≥ 12) — nunca plaintext |
| OTP | 6 dígitos, TTL 5–10 min, máx. tentativas, armazenado só hash no Redis |
| Tokens sociais | validar ID token Google/Apple no servidor |
| Validação | `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` |
| Autorização | Roles (`ATHLETE`, `ORGANIZER`, `ADMIN`) + ownership checks |
| Pagamentos | **nunca** persistir PAN/CVV; tokenização no gateway; webhooks com assinatura |
| Upload | MIME allowlist, tamanho máx., vírus scan opcional, URLs assinadas |
| Secrets | env via vault/CI; nunca no repo |
| Logs | sem PII sensível; correlation-id por request |
| Erros | filter global — mensagem genérica em produção; sem stack para o client |
| LGPD | consentimentos, exportação/exclusão de conta, retenção documentada |

### 4.1 Rate limits sugeridos

| Grupo | Janela | Limite |
|-------|--------|--------|
| Global | 60s | 100 req / IP (ou user) |
| Login / OTP | 15 min | 5–10 tentativas |
| Forgot password | 1h | 3 por e-mail |
| Upload | 1 min | 10 |

### 4.2 Contrato de erro padrão

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["email must be an email"],
  "code": "VALIDATION_ERROR",
  "requestId": "uuid"
}
```

---

## 5. Modelo de dados (Prisma / PostgreSQL)

IDs: `uuid`. Timestamps: `createdAt` / `updatedAt`. Soft delete onde fizer sentido (`deletedAt`).

### 5.1 Entidades principais

```
User
  - id, email (unique), phone, passwordHash?, role, emailVerifiedAt, phoneVerifiedAt
  - providers: UserAuthProvider[] (google|apple|local)
  - profile: Profile (name, username unique, bio, city, birthDate, avatarUrl, privateProfile…)
  - prefs: UserPrefs (language, theme, units, onboardingDone)
  - notificationPrefs: NotificationPrefs
  - modalities: UserModality[]
  - goals: UserGoal[]

Event
  - title, description, startsAt, city, state, place, lat, lng
  - coverUrl, status (DRAFT|PUBLISHED|CANCELLED|FINISHED)
  - organizerId, modality tags, priceFrom
  - distances: EventDistance[] (label, priceCents)
  - route: EventRoute? (geojson / polyline, elevationProfile)

Registration
  - userId, eventId, distanceId, status (PENDING_PAYMENT|CONFIRMED|CANCELLED|COMPLETED|PAST)
  - qrCode (unique), kitInfo, paidAt, pricePaidCents
  - @@unique([userId, eventId]) ativo (parcial via regra de negócio)

Payment
  - registrationId, method (PIX|CARD|BOLETO), status, amountCents, feeCents, discountCents
  - gatewayProvider, gatewayPaymentId, idempotencyKey (unique)
  - pixPayload?, boletoUrl?, boletoBarcode?

Coupon
  - code (unique), type (PERCENT|FIXED), value, maxUses, expiresAt, active

SavedPaymentMethod
  - userId, brand, last4, holder, gatewayToken (nunca CVV)

Workout / WorkoutExercise / WorkoutSession / WorkoutHistory

Post / PostLike / Comment
Club / ClubMember
ChatThread / ChatMessage
Challenge / UserChallengeProgress
Achievement / UserAchievement
XpLedger (auditoria de XP)
Notification
TrainingPlace (POI)
```

### 5.2 Índices essenciais

- `Event(startsAt, city, status)`
- `Registration(userId, status)`
- `Post(createdAt desc)`
- `XpLedger(userId, createdAt)`
- `Notification(userId, read, createdAt)`
- GIN em tags/JSON se filtros avançados

### 5.3 Regras de XP (motor)

| Ação | XP (exemplo) |
|------|--------------|
| Completar treino | +50 |
| Inscrição confirmada | +30 |
| Check-in no evento | +100 |
| Desafio concluído | reward do desafio |
| Post curtido (cap diário) | +2 |

Tudo via `XpLedger` + job que recalcula `level` / badges.

---

## 6. Convenções da API

| Item | Padrão |
|------|--------|
| Base | `/api/v1` |
| Auth header | `Authorization: Bearer <accessToken>` |
| Paginação | `?page=1&limit=20` → `{ data, meta: { page, limit, total, totalPages } }` |
| Ordenação | `?sort=-startsAt` |
| Filtros | query params tipados |
| Datas | ISO-8601 UTC |
| Dinheiro | **centavos** (`integer`) |
| Idioma | `Accept-Language` ou prefs do user |
| Idempotência | header `Idempotency-Key` em POSTs financeiros |
| Health | `/api/v1/health` (público) |

### 6.1 Auth nas rotas

- **Public** — sem token
- **Auth** — JWT obrigatório
- **OptionalAuth** — personaliza resposta se logado
- **Role(ORGANIZER\|ADMIN)** — gestão de eventos/conteúdo

---

## 7. Catálogo completo de rotas

Legenda: 🟢 público · 🔒 autenticado · 👑 organizer/admin · ⚡ rate-limit reforçado

---

### 7.1 Health

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/health` | 🟢 | Liveness |
| GET | `/health/ready` | 🟢 | DB + Redis ready |

---

### 7.2 Auth

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/auth/register` | 🟢 ⚡ | Cadastro (nome, e-mail, senha) |
| POST | `/auth/register/phone` | 🔒 ⚡ | Vincular telefone (step 2) |
| POST | `/auth/otp/send` | 🟢 ⚡ | Enviar OTP (e-mail/SMS) |
| POST | `/auth/otp/verify` | 🟢 ⚡ | Verificar OTP |
| POST | `/auth/login` | 🟢 ⚡ | Login e-mail/senha → tokens |
| POST | `/auth/social/google` | 🟢 ⚡ | Login/cadastro Google |
| POST | `/auth/social/apple` | 🟢 ⚡ | Login/cadastro Apple |
| POST | `/auth/refresh` | 🟢 ⚡ | Renovar access token |
| POST | `/auth/logout` | 🔒 | Revogar refresh atual |
| POST | `/auth/logout-all` | 🔒 | Revogar todas as sessões |
| POST | `/auth/forgot-password` | 🟢 ⚡ | Disparar reset (resposta genérica) |
| POST | `/auth/reset-password` | 🟢 ⚡ | Nova senha via token/OTP |
| GET | `/auth/me` | 🔒 | Usuário + perfil resumido |

**Notas de usabilidade/segurança**

- `forgot-password` **não** revela se o e-mail existe (diferente do mock atual).
- Refresh tokens em tabela `Session` (deviceId, userAgent, revokedAt).
- Após cadastro: se `onboardingDone=false`, o app segue para modalidades/objetivo.

---

### 7.3 Onboarding

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| PUT | `/onboarding/modalities` | 🔒 | Salvar modalidades preferidas |
| PUT | `/onboarding/goal` | 🔒 | Objetivo (ex.: 10K, emagrecer…) |
| POST | `/onboarding/complete` | 🔒 | Marca `onboardingDone=true` |

---

### 7.4 Users / Profile

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/users/me` | 🔒 | Perfil completo + stats |
| PATCH | `/users/me` | 🔒 | Editar nome, bio, cidade, telefone, birthDate… |
| PATCH | `/users/me/username` | 🔒 | Alterar username (unique, rate limit) |
| POST | `/users/me/avatar` | 🔒 | Upload avatar → URL |
| DELETE | `/users/me` | 🔒 | Soft-delete / LGPD |
| GET | `/users/me/export` | 🔒 | Exportação de dados (LGPD) |
| GET | `/users/:username` | OptionalAuth | Perfil público (respeita `privateProfile`) |
| GET | `/users/:id/stats` | OptionalAuth | Contadores eventos/treinos/km |

---

### 7.5 Preferences / Settings

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/settings` | 🔒 | Prefs app + notificação + privacy |
| PATCH | `/settings/app` | 🔒 | language, theme, units |
| PATCH | `/settings/notifications` | 🔒 | push, email, events, social, training |
| PATCH | `/settings/privacy` | 🔒 | privateProfile, shareActivity |
| PATCH | `/settings/security/password` | 🔒 ⚡ | Trocar senha (senha atual + nova) |

---

### 7.6 Events (descoberta)

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/events` | 🟢 | Lista/paginação + filtros |
| GET | `/events/featured` | 🟢 | Destaques home |
| GET | `/events/calendar` | 🟢 | Datas com eventos (`YYYY-MM-DD[]`) |
| GET | `/events/nearby` | 🟢 | `?lat=&lng=&radiusKm=` |
| GET | `/events/:id` | 🟢 | Detalhe |
| GET | `/events/:id/route` | 🟢 | Percurso + elevação |
| GET | `/events/:id/distances` | 🟢 | Categorias/preços |
| GET | `/catalog/modalities` | 🟢 | Corrida, Crossfit, Funcional… |
| GET | `/catalog/filters` | 🟢 | Cidades, distâncias, chips |

**Query `GET /events`**

```
?modality=corrida
&city=Salvador
&state=BA
&distance=10K
&from=2026-06-01
&to=2026-09-01
&q=salvador
&lat=&lng=&radiusKm=
&page=&limit=&sort=
```

**Gestão (organizer)**

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/events` | 👑 | Criar evento |
| PATCH | `/events/:id` | 👑 | Atualizar |
| POST | `/events/:id/publish` | 👑 | Publicar |
| POST | `/events/:id/cancel` | 👑 | Cancelar |
| PUT | `/events/:id/route` | 👑 | Upsert percurso |
| POST | `/events/:id/cover` | 👑 | Upload capa |

---

### 7.7 Search

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/search` | 🟢 | Busca unificada (`q`) → events, athletes, clubs |
| GET | `/search/suggest` | 🟢 | Autocomplete |

---

### 7.8 Registrations / Tickets (carteira)

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/registrations` | 🔒 | Minhas inscrições (`?status=upcoming\|past\|all`) |
| GET | `/registrations/:id` | 🔒 | Detalhe (ownership) |
| GET | `/registrations/by-event/:eventId` | 🔒 | Inscrição ativa no evento |
| POST | `/registrations` | 🔒 | Criar inscrição `PENDING_PAYMENT` |
| POST | `/registrations/:id/cancel` | 🔒 | Cancelar (regras de prazo) |
| GET | `/registrations/:id/ticket` | 🔒 | QR + kit + status |
| POST | `/registrations/:id/check-in` | 👑 | Check-in no evento (scanner) |

**Fluxo**

1. `POST /registrations` (eventId + distanceId)  
2. `POST /payments/checkout`  
3. Webhook confirma → status `CONFIRMED` + QR + notificação + XP  

---

### 7.9 Payments

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/payments/coupons/validate` | 🔒 | Validar cupom (`BORA10` etc.) |
| POST | `/payments/quote` | 🔒 | Calcular totals (inscription, discount, fee, total) |
| POST | `/payments/checkout` | 🔒 | Inicia pagamento (PIX/CARD/BOLETO) + Idempotency-Key |
| GET | `/payments/:id` | 🔒 | Status do pagamento |
| GET | `/payments/:id/pix` | 🔒 | Copia-e-cola / QR PIX |
| GET | `/payments/:id/boleto` | 🔒 | Linha digitável / PDF URL |
| POST | `/payments/webhooks/:provider` | 🟢* | Webhook assinado do gateway |
| GET | `/payments/methods` | 🔒 | Cartões tokenizados salvos |
| POST | `/payments/methods` | 🔒 | Salvar método (token do gateway) |
| DELETE | `/payments/methods/:id` | 🔒 | Remover cartão |

\* Público na rede, mas **autenticado pela assinatura do provedor**.

**Regras**

- Fee de serviço: ex. R$ 8,00 cartão/boleto; PIX fee 0 (como no mock).
- Nunca aceitar valor “do client” como verdade — recalcular no servidor.
- Checkout idempotente.

---

### 7.10 Workouts

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/workouts` | 🔒 | Biblioteca (`?category=&level=`) |
| GET | `/workouts/week` | 🔒 | Plano da semana (home treinos) |
| GET | `/workouts/:id` | 🔒 | Detalhe + exercícios |
| GET | `/exercises/:id` | 🔒 | Detalhe do exercício |
| POST | `/workouts/sessions` | 🔒 | Iniciar sessão |
| PATCH | `/workouts/sessions/:id` | 🔒 | Progresso (exerciseIndex) |
| POST | `/workouts/sessions/:id/finish` | 🔒 | Encerrar → summary + XP |
| GET | `/workouts/sessions/active` | 🔒 | Sessão ativa |
| GET | `/workouts/history` | 🔒 | Histórico |
| GET | `/workouts/summary/last` | 🔒 | Último resumo |

**Admin/content**

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/workouts` | 👑 | Criar treino |
| PATCH | `/workouts/:id` | 👑 | Atualizar |
| DELETE | `/workouts/:id` | 👑 | Soft-delete |

---

### 7.11 Community — Feed

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/feed` | 🔒 | Feed paginado |
| POST | `/feed` | 🔒 | Criar post |
| DELETE | `/feed/:id` | 🔒 | Apagar (owner/admin) |
| POST | `/feed/:id/like` | 🔒 | Like (idempotente) |
| DELETE | `/feed/:id/like` | 🔒 | Unlike |
| GET | `/feed/:id/comments` | 🔒 | Listar comentários |
| POST | `/feed/:id/comments` | 🔒 | Comentar |
| DELETE | `/comments/:id` | 🔒 | Apagar comentário |

---

### 7.12 Community — Athletes / Ranking

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/athletes` | 🔒 | Lista/busca atletas |
| GET | `/athletes/:id` | OptionalAuth | Perfil atleta |
| GET | `/ranking` | 🔒 | Ranking (`?scope=global\|club&clubId=`) |

---

### 7.13 Community — Clubs

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/clubs` | 🔒 | Listar (`?city=&modality=`) |
| GET | `/clubs/:id` | 🔒 | Detalhe |
| POST | `/clubs` | 🔒 | Criar clube |
| PATCH | `/clubs/:id` | 🔒 | Editar (owner) |
| POST | `/clubs/:id/join` | 🔒 | Entrar |
| POST | `/clubs/:id/leave` | 🔒 | Sair |
| GET | `/clubs/:id/members` | 🔒 | Membros |
| POST | `/clubs/:id/invite` | 🔒 | Convidar (fase 2) |

---

### 7.14 Chat

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/chats` | 🔒 | Threads do usuário |
| GET | `/chats/:athleteId` | 🔒 | Histórico 1:1 (cria thread se não existir) |
| POST | `/chats/:athleteId/messages` | 🔒 | Enviar mensagem |
| PATCH | `/chats/:threadId/read` | 🔒 | Marcar lidas |

**Fase 2:** WebSocket `chat.message`, typing, presence.

---

### 7.15 Gamification

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/gamification/me` | 🔒 | level, xp, xpGoal, streak |
| GET | `/gamification/achievements` | 🔒 | Badges + unlocked |
| GET | `/gamification/challenges` | 🔒 | Desafios ativos |
| GET | `/gamification/challenges/:id` | 🔒 | Detalhe + progresso |
| GET | `/gamification/performance` | 🔒 | Stats do mês (km, treinos, pace, kcal) |
| GET | `/gamification/ledger` | 🔒 | Extrato de XP |
| GET | `/training-places` | 🔒 | Locais (`?lat=&lng=`) |

---

### 7.16 Notifications

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/notifications` | 🔒 | Lista (`?section=hoje\|semana`) |
| GET | `/notifications/unread-count` | 🔒 | Badge |
| PATCH | `/notifications/:id/read` | 🔒 | Marcar lida |
| POST | `/notifications/read-all` | 🔒 | Marcar todas |
| POST | `/devices` | 🔒 | Registrar push token Expo |
| DELETE | `/devices/:id` | 🔒 | Remover device |

---

### 7.17 Media

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/media/upload-url` | 🔒 | Presigned URL (contentType, purpose) |
| POST | `/media/confirm` | 🔒 | Confirmar upload e persistir URL |

---

### 7.18 Help / Legal (conteúdo)

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/content/help` | 🟢 | FAQ / help center |
| GET | `/content/terms` | 🟢 | Termos |
| GET | `/content/privacy` | 🟢 | Privacidade |

---

## 8. Mapeamento mock → API

| Mock / tela | Endpoints |
|-------------|-----------|
| `mockLogin` / LoginScreen | `POST /auth/login` |
| Cadastro multi-step | `POST /auth/register` → phone → otp |
| ForgotPassword | `POST /auth/forgot-password` + reset |
| Onboarding modalidades/goal | `/onboarding/*` |
| Home eventos | `GET /events/featured`, `GET /events` |
| Filters / Search | `GET /events?...`, `GET /search` |
| EventDetail + Map + route | `GET /events/:id`, `/route` |
| Payment / Pix / Card / Boleto | `/payments/*` |
| RegistrationConfirmed / Ticket / MyEvents | `/registrations/*` |
| EditProfile / Perfil | `/users/me` |
| Settings* | `/settings/*` |
| Notifications | `/notifications` |
| Treinos flow | `/workouts/*` |
| Comunidade / Comments / Chat / Clubs | `/feed`, `/comments`, `/chats`, `/clubs` |
| Ranking / Achievements / Challenge / Performance | `/gamification/*`, `/ranking` |
| TrainingPlaces | `GET /training-places` |

---

## 9. Exemplos de request/response

### Login

`POST /api/v1/auth/login`

```json
{
  "email": "atleta@bora.com",
  "password": "********"
}
```

```json
{
  "accessToken": "eyJ...",
  "refreshToken": "eyJ...",
  "expiresIn": 900,
  "user": {
    "id": "uuid",
    "name": "Marina Santos",
    "email": "atleta@bora.com",
    "onboardingDone": true
  }
}
```

### Quote de pagamento

`POST /api/v1/payments/quote`

```json
{
  "eventId": "uuid",
  "distanceId": "uuid",
  "method": "pix",
  "couponCode": "BORA10"
}
```

```json
{
  "inscriptionCents": 12000,
  "discountCents": 1000,
  "feeCents": 0,
  "totalCents": 11000,
  "currency": "BRL"
}
```

### Criar inscrição

`POST /api/v1/registrations`

```json
{
  "eventId": "uuid",
  "distanceId": "uuid"
}
```

---

## 10. Jobs assíncronos (BullMQ)

| Fila | Job | Trigger |
|------|-----|---------|
| `payments` | reconciliar status | webhook / polling |
| `notifications` | push/e-mail | domínio (inscrito, like, nível…) |
| `gamification` | aplicar XP + badges | treino finalizado, check-in… |
| `otp` | limpeza TTL | schedule |
| ` Ranking` | materializar ranking | periódico |

---

## 11. Observabilidade e qualidade

- Logs estruturados (pino) + `requestId`
- Métricas: latência, 4xx/5xx, fila depth
- Tracing OpenTelemetry (opcional)
- Testes: unit (services) + e2e (supertest) nos fluxos críticos (auth, checkout, inscrição)
- CI: lint, typecheck, test, migrate
- Ambientes: `local` · `staging` · `production`

---

## 12. Fases de implementação

### Fase 0 — Fundação (1–2 sprints)

- Repo NestJS + Prisma + **PostgreSQL** + Redis
- Config, Helmet, CORS, Throttler, ValidationPipe, ExceptionFilter
- Health + **Swagger em `/docs`** (Bearer JWT + tags por domínio + `/docs/json`)
- Auth local (register/login/refresh/logout) + OTP stub

### Fase 1 — Core produto atleta

- Users/Profile/Settings
- Events (CRUD organizer + list/filter público)
- Registrations + Tickets (QR)
- Payments sandbox (PIX mock → gateway real)
- Notificações in-app

### Fase 2 — Treinos + Gamificação

- Workouts + sessions + history
- XP ledger + achievements + challenges
- Performance aggregations
- Ranking

### Fase 3 — Comunidade

- Feed, likes, comments
- Clubs join/leave
- Chat REST → depois WebSocket
- Push notifications

### Fase 4 — Endurecimento

- LGPD (export/delete)
- Idempotência e outbox
- Rate limits finos
- Observabilidade + load test no checkout
- Social login Google/Apple produção

---

## 13. Integração com o app (frontend)

1. Criar `src/services/api/` (client HTTP + interceptors de token).
2. Trocar stores mock por adapters que chamam a API (manter interfaces parecidas).
3. SecureStore para tokens; refresh automático em 401.
4. Feature flag `USE_MOCKS` durante a transição.
5. Tipagem OpenAPI → gerar clients TS (opcional).

Ordem sugerida de migração no app:

1. Auth  
2. Events + Detail  
3. Checkout + Registrations  
4. Profile/Settings  
5. Workouts  
6. Community/Gamification  

---

## 14. Variáveis de ambiente (resumo)

```
NODE_ENV=
PORT=
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/bora_vamo?schema=public
REDIS_URL=
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=30d
CORS_ORIGINS=
THROTTLE_TTL=
THROTTLE_LIMIT=
SWAGGER_ENABLED=true
PAYMENT_PROVIDER=
PAYMENT_WEBHOOK_SECRET=
S3_ENDPOINT=
S3_BUCKET=
S3_ACCESS_KEY=
S3_SECRET_KEY=
SMTP_URL=          # ou provedor transacional
SMS_PROVIDER=
EXPO_ACCESS_TOKEN=
```

---

## 15. Critérios de pronto (DoD backend)

- [ ] Todas as rotas da seção 7 documentadas no Swagger (`/docs` + `/docs/json`)
- [ ] Swagger com Bearer JWT (`access-token`) e tags por domínio
- [ ] Auth com access/refresh + rate limit em login/OTP
- [ ] Checkout recalcula preço no servidor + webhook idempotente
- [ ] Ownership em registrations, payments, chats, posts
- [ ] Helmet + CORS + ValidationPipe whitelist
- [ ] PostgreSQL + migrations Prisma versionadas
- [ ] Testes e2e dos fluxos: login, inscrição, pagamento PIX, finalizar treino
- [ ] App consegue desligar mocks nos fluxos críticos sem regressão visual

---

## 16. Decisões

### Fechadas

| Item | Decisão |
|------|---------|
| Banco de dados | **PostgreSQL** + Prisma |
| Docs da API | **Swagger/OpenAPI** em `/docs` (UI) e `/docs/json` (spec) |

### Em aberto (perguntar antes de implementar)

1. Gateway de pagamento preferido (Mercado Pago vs outro)?
2. SMS OTP (Twilio/Zenvia) ou só e-mail no MVP?
3. Organizers terão painel web separado?
4. Chat realtime no MVP ou só REST?
5. Hospedagem alvo (Railway, Fly, AWS, GCP)?
6. Backend no mesmo monorepo (`apps/api`) ou repositório separado?

---

## 17. Referências consultadas (Context7)

- NestJS — Authentication / Passport / JWT Guards  
- NestJS — Helmet, CORS, rate limiting (`@nestjs/throttler`)  
- NestJS — Middleware ordering, Validation / file pipes  
- NestJS — OpenAPI/Swagger (`DocumentBuilder`, `SwaggerModule`, `@ApiTags`, `@ApiBearerAuth`, `@ApiProperty`)  
- Prisma — schema PostgreSQL, relations, indexes, enums  
- Express — Helmet/CORS, error middleware após rotas, auth middleware patterns  

---

> Este documento é o contrato de planejamento. Nenhuma rota de produção deve ser implementada fora deste catálogo sem atualizar este arquivo.
