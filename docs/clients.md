# Clients da API

A mesma API (`/api/v1`) atende três superfícies oficiais.

| Client | Pasta | Papel |
|--------|-------|-------|
| Mobile | `bora_vamo_app` (Expo) | Atleta: descoberta, inscrição, pagamento, carteira/QR, treinos, feed |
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

- `GET /events`, `/events/featured`, `/events/:id`, `/events/:id/distances`
- Conteúdo institucional (`/content/*`) quando existir
- `GET /health`, `GET /health/ready`

### Atleta (mobile, JWT)

- Auth, onboarding, users, settings
- `GET /events/calendar`, `/events/nearby`, `/events/:id/route`
- Registrations + payments (quote, cupom, checkout, status)
- Workouts, community, gamification, notifications

### Organizador (web `/produtor`, JWT + role)

Prefixos sob tags Swagger `organizer-*` / `organizations`:

- Organização, KYC, equipe, conta bancária
- CRUD de eventos do produtor + publish
- Dashboard / KPIs
- Check-in
- Financeiro / repasses
- Cupons e campanhas (e-mail real via Resend; push ainda sem provedor)

### Platform admin (web `/admin`, JWT + role ADMIN)

Ver [`platform-admin.md`](./platform-admin.md):

- KYC review
- Templates de e-mail
- Logs (`SystemLog`)
- Status Railway / GitLab / API
- Gestão de admins

## CORS (dev)

Incluir no `.env`:

- Expo: `http://localhost:8081`, `http://localhost:19006`
- Next: preferir `http://localhost:3001` (API Nest usa `3000`)

## Dinheiro e datas

- Valores monetários: **centavos** (`integer`)
- Datas: ISO-8601 UTC
- Preços no formulário web: decimal BR (`25,55`) convertido para centavos no client
