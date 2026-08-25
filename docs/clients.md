# Clients da API

A mesma API (`/api/v1`) atende três superfícies oficiais.

| Client | Pasta | Papel |
|--------|-------|-------|
| Mobile | `bora_vamo_app` (Expo) | Atleta: descoberta, inscrição, pagamento, carteira/QR, treinos, ranking |
| Web produtor | `bora-ou-vamo-web` → `/produtor/*` | Painel do organizador |
| Web admin | `bora-ou-vamo-web` → `/admin/*` | Plataforma (KYC, e-mails, logs, status) |

## Papéis (JWT `role`)

| Role | Uso |
|------|-----|
| `ATHLETE` | Default no cadastro; rotas do app |
| `ORGANIZER` | Painel web do produtor (`@AuthRoles(ORGANIZER)`) |
| `ADMIN` | Painel plataforma; bypass de role no `RolesGuard` |

A resposta de login/register/refresh inclui `user.role`.

## Superfície por client

### Público (mobile + site)

| Rota | Status |
|------|--------|
| `GET /events`, `/events/featured`, `/events/:id`, `/events/:id/distances` | implementado |
| `GET /events/:id/checkout` | implementado |
| `GET /events/calendar`, `/events/nearby`, `/events/:id/route` | implementado |
| `GET /health`, `GET /health/ready` | implementado |
| `GET /content/*` | stub |
| `POST /payments/webhooks/:provider` | implementado (público) |

### Atleta (mobile, JWT)

| Área | Rotas principais | Status |
|------|------------------|--------|
| Auth | `login`, `register`, `refresh`, `logout`, `me` | implementado |
| Auth avançado | phone, OTP, social, reset-password | stub |
| Perfil | `GET/PATCH /users/me` | implementado |
| Onboarding | `PUT /onboarding/modalities`, `/goal`, `POST /complete` | implementado |
| Settings | `GET /settings`, `PATCH app/notifications/privacy` | implementado |
| Inscrições | `GET/POST /registrations`, cancel | implementado |
| Pagamentos | `POST /payments/quote`, `/coupons/validate`, `/checkout`, `GET :id/status` | implementado |
| Treinos | `GET /workouts`, `/week`, `/history`, `POST /sessions`, `PATCH .../finish` | implementado |
| Gamificação | `GET /gamification/me`, `/achievements` | implementado |
| Comunidade | `GET /athletes`, `GET /athletes/:id`, `GET /ranking` | implementado |
| Comunidade | `feed`, `clubs`, `chats` | stub |
| Notificações / search / media | — | stub |

O app Expo (`bora_vamo_app`) consome a API com `USE_API=true` em `src/services/api/config.ts` (base `http://localhost:3000/api/v1` ou `EXPO_PUBLIC_API_URL`).

### Organizador (web `/produtor`, JWT + role)

Prefixos sob tags Swagger `organizer-*` / `organizations`:

- Organização, KYC, equipe, conta bancária
- CRUD de eventos do produtor + publish/cancel
- Checkout builder (`GET/POST /organizer/events/:id/checkout*`)
- Dashboard / KPIs
- Inscritos + export
- Check-in (QR / manual)
- Financeiro / repasses
- Cupons e campanhas (e-mail real via Resend; push ainda sem provedor)

Cadastro de organizador: `POST /auth/register/organizer` (não usar `POST /organizations` para criar conta).

### Platform admin (web `/admin`, JWT + role ADMIN)

Ver [`platform-admin.md`](./platform-admin.md):

- KYC review
- Templates de e-mail
- Logs (`SystemLog`)
- Status Railway / GitLab / API
- Gestão de admins

## CORS (dev)

Incluir no `.env` (ver `.env.example`):

- Expo: `http://localhost:8081`, `http://localhost:19006`
- Next: preferir `http://localhost:3001` (API Nest usa `3000`)

## Dinheiro e datas

- Valores monetários: **centavos** (`integer`)
- Datas: ISO-8601 UTC
- Preços no formulário web: decimal BR (`25,55`) convertido para centavos no client
