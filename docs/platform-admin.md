# Platform admin (ADMIN)

Rotas sob `/api/v1/admin/*` com `@AuthRoles(Role.ADMIN)`.  
UI: `bora-ou-vamo-web` → `/admin/*`.

Todas as listagens usam paginação (`page` / `limit`) com resposta `{ data, meta }` quando aplicável.

---

## Visão geral e busca

| Método | Rota | Função |
|--------|------|--------|
| `GET` | `/admin/overview` | KPIs, filas KYC, receita, atividade recente |
| `GET` | `/admin/search?q=` | Busca global (orgs, eventos, pedidos) |

---

## Operação

| Método | Rota | Função |
|--------|------|--------|
| `GET` | `/admin/organizadores` | Lista orgs (`status`, `q`) |
| `GET` | `/admin/organizadores/:id` | Detalhe + métricas |
| `POST` | `/admin/organizadores/:id/suspend` | Suspende org (`reason`) |
| `POST` | `/admin/organizadores/:id/unsuspend` | Remove suspensão |
| `PATCH` | `/admin/organizadores/:id/fee` | Taxa plataforma `%` |
| `GET` | `/admin/eventos` | Eventos da plataforma |
| `GET` | `/admin/inscricoes` | Inscrições / pedidos |
| `GET` | `/admin/kyc` | Fila KYC |
| `POST` | `/admin/kyc/:organizationId/approve` | Aprova KYC (opcional `platformFeePercent`) |
| `POST` | `/admin/kyc/:organizationId/reject` | Reprova KYC |

Organização suspensa **não consegue login** como organizador.

---

## Financeiro

| Método | Rota | Função |
|--------|------|--------|
| `GET` | `/admin/financeiro?groupBy=organization\|event` | GMV / taxas |
| `GET` | `/admin/repasses` | Lista repasses |
| `POST` | `/admin/repasses/:id/release` | Libera repasse |
| `POST` | `/admin/repasses/:id/block` | Bloqueia (`reason`) → `PayoutStatus.BLOCKED` |
| `GET` | `/admin/disputas` | Disputas / estornos |
| `PATCH` | `/admin/disputas/:id` | Status + `note` |
| `GET` | `/admin/suporte` | Tickets |
| `PATCH` | `/admin/suporte/:id` | Status / prioridade / assignee |

---

## Sistema

| Método | Rota | Função |
|--------|------|--------|
| `GET` | `/admin/emails` | Templates (módulo e-mail) |
| `GET` | `/admin/logs` | Logs HTTP / audit / monitor |
| `GET` | `/admin/status` | API + Railway + GitLab |
| `GET` / `POST` | `/admin/users` | Listar / criar ADMIN |
| `GET` / `PATCH` | `/admin/configuracoes` | Segurança da plataforma |

---

## Segurança (`PlatformSettings` + auth)

Modelo singleton `PlatformSettings` (`id=default`):

| Campo | Default schema | Efeito |
|-------|----------------|--------|
| `require2fa` | `true` | Flag para UI/enforço futuro de TOTP (`User.totpSecret` / `totpEnabledAt`) |
| `sessionHours` | `8` | TTL do refresh token de **ADMIN** no login/refresh |
| `lockoutAfterFailures` | `5` | Após N falhas → `User.lockedUntil` (+15 min) |
| `adminEmailDomainOnly` | `true` | Restringe login/criação de admin ao domínio |
| `adminEmailDomain` | `boraouvamo.com.br` | Domínio permitido |
| `notifyNewDeviceEmail` | `false` | Flag reservada |

Auditoria de login: tabela `LoginAttempt` (e-mail, IP, UA, sucesso).

Seed local: `require2fa=false` e `adminEmailDomainOnly=false` para QA com `admin@admin.com`.

---

## KYC

- `GET /admin/kyc?status=&page=&limit=`
- `POST /admin/kyc/:organizationId/approve` — body opcional `{ platformFeePercent }`
- `POST /admin/kyc/:organizationId/reject`

Auditoria em `SystemLog` (`category=audit`) com ator, IP e metadata.

---

## Admins

- `GET /admin/users?page=&limit=` → `{ data, meta }`
- `POST /admin/users` → cria `User` com `role=ADMIN` (respeita domínio se `adminEmailDomainOnly`)

---

## Logs (`SystemLog`)

### Persistência

| Origem | `category` | Nível | Conteúdo |
|--------|------------|-------|----------|
| `HttpExceptionFilter` (status ≥ 400) | `http` | WARN / ERROR | rota, status, message, requestId, user, IP |
| Ações admin (KYC, suspend, fee, payout, etc.) | `audit` | INFO | ação, recurso, ator, IP |
| Cron de status externo | `monitor` | INFO / WARN / ERROR | mudança de status Railway/GitLab/API |

### API

```
GET /admin/logs?page=1&limit=30&level=ERROR&category=http&q=texto
```

---

## Status externos

```
GET /admin/status
```

Cron a cada **5 minutos**. Variáveis: `STATUS_RAILWAY_URL`, `STATUS_GITLAB_URL`.

---

## Modelos Prisma (ops)

- `Organization.platformFeePercent`, `suspendedAt`, `suspendReason`
- `EventPayout.blockedReason` + `PayoutStatus.BLOCKED`
- `Dispute`, `SupportTicket`
- `PlatformSettings`, `LoginAttempt`
- Campos de segurança em `User` (TOTP, lockout, lastLogin*)

---

## Health

| Rota | Uso |
|------|-----|
| `GET /api/v1/health` | Liveness |
| `GET /api/v1/health/ready` | DB + Redis |
