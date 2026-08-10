# Platform admin (ADMIN)

Rotas sob `/api/v1/admin/*` com `@AuthRoles(Role.ADMIN)`.  
UI: `bora-ou-vamo-web` → `/admin/*`.

## Telas web

| Rota UI | Função |
|---------|--------|
| `/admin/kyc` | Análise de KYC de organizações |
| `/admin/emails` | Templates de e-mail |
| `/admin/logs` | Logs HTTP, auditoria e monitor |
| `/admin/status` | Status da API, Railway e GitLab |
| `/admin/admins` | Cadastro de usuários ADMIN |

Todas as listagens usam paginação (`page` / `limit`) com resposta `{ data, meta }`.

---

## KYC

- `GET /admin/kyc?status=&page=&limit=`
- `POST /admin/kyc/:organizationId/approve`
- `POST /admin/kyc/:organizationId/reject`

Reprovar/aprovar gera auditoria em `SystemLog` (`category=audit`) com ator, IP e metadata.

---

## Admins

- `GET /admin/users?page=&limit=` → `{ data, meta }`
- `POST /admin/users` → cria `User` com `role=ADMIN`

---

## Logs (`SystemLog`)

### Persistência

| Origem | `category` | Nível | Conteúdo |
|--------|------------|-------|----------|
| `HttpExceptionFilter` (status ≥ 400) | `http` | WARN / ERROR | rota, status, message, requestId, user, IP |
| Ações admin (KYC, criar admin) | `audit` | INFO | ação, recurso, ator, IP |
| Cron de status externo | `monitor` | INFO / WARN / ERROR | mudança de status Railway/GitLab/API |

### Campos relevantes

- `level`: `INFO` \| `WARN` \| `ERROR`
- `actorUserId` / `actorEmail`
- `ip` (via `x-forwarded-for` / `x-real-ip` / `req.ip`; `trust proxy` habilitado)
- `requestId`, `method`, `path`, `statusCode`
- `metadata` (JSON)

### API

```
GET /admin/logs?page=1&limit=30&level=ERROR&category=http&q=texto
```

Filtros: `level`, `category` (`http` \| `audit` \| `monitor`), `q` (mensagem, path, requestId, e-mail, IP).

---

## Status externos

### API

```
GET /admin/status
```

Retorna snapshot:

```json
{
  "overall": "up",
  "checkedAt": "2026-08-10T12:00:00.000Z",
  "services": [
    {
      "id": "api",
      "name": "API Bora ou Vamo",
      "provider": "internal",
      "status": "up",
      "detail": "database=up; redis=up",
      "latencyMs": 12,
      "checkedAt": "...",
      "statusPageUrl": null
    },
    {
      "id": "railway",
      "name": "Railway",
      "status": "up",
      "statusPageUrl": "https://status.railway.com"
    },
    {
      "id": "gitlab",
      "name": "GitLab",
      "status": "up",
      "statusPageUrl": "https://status.gitlab.com"
    }
  ]
}
```

Status possíveis por serviço: `up` \| `degraded` \| `down` \| `unknown`.

### Endpoints consultados (env)

| Variável | Default |
|----------|---------|
| `STATUS_RAILWAY_URL` | `https://api.railwaystatus.com/status` |
| `STATUS_GITLAB_URL` | `https://api.status.io/1.0/status/5b36dc6502d06804c08349f7` |

> Não usar `status.railway.app/api/v2/...` nem `status.gitlab.com/api/v2/...` — retornam HTML/404.

### Cron

A cada **5 minutos** o backend reconsulta os serviços. Mudança de estado gera `SystemLog` em `category=monitor`.

A UI em `/admin/status` atualiza a cada **1 minuto** e exibe **Última atualização** (data/hora) no topo e em cada card.

---

## Health

| Rota | Uso |
|------|-----|
| `GET /api/v1/health` | Liveness |
| `GET /api/v1/health/ready` | DB + Redis (`up` / `down` / `skipped`) |
