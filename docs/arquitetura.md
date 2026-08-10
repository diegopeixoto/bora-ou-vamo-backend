# Arquitetura

## Estilo

**Modular monolith** (NestJS) com bounded contexts por domínio.

```
Mobile (Expo) ──┐
                ├──HTTPS──► NestJS API (/api/v1)
Web (Next)    ──┘              │
          ┌────────────────────┼────────────────────┐
          ▼                    ▼                    ▼
     PostgreSQL              Redis               S3 (MinIO em dev)
      (Prisma)     (throttle + ready check)        (mídia)
                               │
                               ▼
                    @nestjs/schedule (crons)
```

## Stack

| Camada | Tecnologia |
|--------|------------|
| Runtime | Node.js ≥ 20 |
| Framework | NestJS 11 |
| Linguagem | TypeScript strict |
| Banco | PostgreSQL + Prisma |
| Cache / rate limit | Redis (`REDIS_URL`) + `@nest-lab/throttler-storage-redis` |
| Jobs / cron | `@nestjs/schedule` (campanhas agendadas, monitor externo) |
| Auth | Passport + JWT |
| E-mail | Resend (`updates.aquarela.email`) |
| Storage | S3-compatible (MinIO no Docker em dev) |
| Docs API | Swagger / OpenAPI |
| Validação | class-validator + ValidationPipe |

## Estrutura de pastas

```
src/
  main.ts                 # trust proxy, Helmet, CORS, requestId, Swagger
  app.module.ts           # root module
  common/                 # filters, interceptors, middleware, utils (IP)
  config/                 # ConfigModule + validação de env
  prisma/                 # PrismaModule / PrismaService
  redis/                  # cliente Redis global (opcional)
  modules/                # domínios
prisma/
  schema.prisma
  migrations/
  seed.ts
docker-compose.yml
```

## Camadas por módulo

```
Controller  →  valida DTO, auth, status HTTP
Service     →  regras de negócio / orquestração
Prisma      →  acesso a dados
Infra       →  e-mail, storage, status externos
```

## Módulos atuais

| Módulo | Pasta | Status | Notas |
|--------|-------|--------|-------|
| Health | `modules/health` | implementado | liveness + ready (DB/Redis) |
| Auth | `modules/auth` | parcial | JWT ok; OTP/social/reset stub |
| Onboarding | `modules/onboarding` | implementado | modalities, goal, complete |
| Users | `modules/users` | implementado | `GET/PATCH /users/me` |
| Settings | `modules/settings` | implementado | app / notifications / privacy |
| Events | `modules/events` | implementado | público + calendar/nearby/route |
| Registrations | `modules/registrations` | implementado | CRUD inscrição + cancel |
| Payments | `modules/payments` | implementado | quote, cupom, checkout, webhook |
| Workouts | `modules/workouts` | implementado | biblioteca + sessões |
| Gamification | `modules/gamification` | implementado | XP + conquistas |
| Community | `modules/community` | parcial | athletes + ranking ok; feed/clubs/chats stub |
| Organizer | `modules/organizer` | implementado | org, eventos, check-in, finance, cupons, campanhas |
| Platform admin | `modules/platform-admin` | implementado | KYC, admins, logs, status |
| System logs | `modules/system-logs` | implementado | via `GET /admin/logs` |
| Email | `modules/email` | implementado | templates admin + Resend |
| Search | `modules/search` | stub | |
| Notifications | `modules/notifications` | stub | |
| Media | `modules/media` | stub | |
| Content | `modules/content` | stub | help/terms/privacy |

## Segurança e observabilidade no bootstrap

- `helmet()` global
- `trust proxy` (IP real atrás de proxy)
- Middleware `x-request-id`
- CORS via `CORS_ORIGINS`
- `ThrottlerGuard` global (Redis se disponível; senão memória)
- `ValidationPipe` com `whitelist` + `forbidNonWhitelisted` + `transform`
- `HttpExceptionFilter` → contrato de erro + grava `SystemLog` em 4xx/5xx
- `RequestLoggingInterceptor` → log HTTP no stdout
- Decorator `@Auth()` / `@AuthRoles(...roles)`

## Domínio Prisma (destaques)

**Core:** `User`, `Profile`, `UserPrefs`, `Session`, `UserAuthProvider`

**Org / evento:** `Organization`, `OrganizationMember`, `OrganizationBankAccount`, `Event`, `EventDistance`, `EventLot`, `EventRoute`, `Coupon`, `Campaign`, `EventPayout`

**Inscrição / pagamento:** `Registration`, `Payment`, `SavedPaymentMethod`

**Treinos / XP:** `Workout`, `WorkoutExercise`, `WorkoutSession`, `UserStats`, `Achievement`, `UserAchievement`, `XpLedger`

**Ops:** `EmailTemplate`, `SystemLog`

## Fases (planejamento)

Ver seção 12 de [`planejamento-backend.md`](../planejamento-backend.md).

| Fase | Foco | Situação |
|------|------|----------|
| 0 | Fundação | feita |
| 1 | Users, Events, Registrations, Payments (+ organizer) | feita |
| 2 | Workouts + Gamificação | feita |
| 3 | Comunidade + Chat | parcial (athletes/ranking); feed/clubs/chats pendente |
| 4 | LGPD, outbox, observabilidade avançada (Sentry/OTel) | pendente |
