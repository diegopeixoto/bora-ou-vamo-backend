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

| Módulo | Pasta | Tags Swagger / notas |
|--------|-------|----------------------|
| Health | `modules/health` | `health` — liveness + ready (DB/Redis) |
| Auth | `modules/auth` | `auth` |
| Onboarding | `modules/onboarding` | `onboarding` |
| Users | `modules/users` | `users` |
| Settings | `modules/settings` | `settings` |
| Events | `modules/events` | `events` |
| Organizer | `modules/organizer` | `organizations`, `organizer-*` |
| Platform admin | `modules/platform-admin` | KYC, admins, logs, status |
| System logs | `modules/system-logs` | persistência `SystemLog` (global) |
| Email | `modules/email` | `admin/emails` |
| Search | `modules/search` | `search` |
| Registrations | `modules/registrations` | `registrations` |
| Payments | `modules/payments` | `payments` |
| Workouts | `modules/workouts` | `workouts` |
| Community | `modules/community` | `feed`, `athletes`, `ranking`, `clubs`, `chats` |
| Gamification | `modules/gamification` | `gamification` |
| Notifications | `modules/notifications` | stub |
| Media | `modules/media` | stub |
| Content | `modules/content` | `content` |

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

Além de User/Org/Event/Registration/Payment:

- `EmailTemplate` — templates editáveis no admin
- `SystemLog` — logs/auditoria/monitor (`INFO` \| `WARN` \| `ERROR`)
- Índices de listagem em Event, Registration, Coupon, Campaign, Organization (KYC)

## Fases

Ver seção 12 de [`planejamento-backend.md`](../planejamento-backend.md).

| Fase | Foco |
|------|------|
| 0 | Fundação |
| 1 | Users, Events, Registrations, Payments (em andamento no organizer/web) |
| 2 | Workouts + Gamificação |
| 3 | Comunidade + Chat |
| 4 | LGPD, outbox, observabilidade avançada (Sentry/OTel) |
