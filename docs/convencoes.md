# Convenções

Referência operacional. Catálogo de planejamento: [`planejamento-backend.md`](../planejamento-backend.md).  
Contrato vivo das rotas: Swagger em `/docs` (fonte de verdade do que está implementado).

## API

| Item | Padrão |
|------|--------|
| Base | `/api/v1` |
| Auth | `Authorization: Bearer <accessToken>` |
| Paginação | `?page=1&limit=20` → `{ data, meta: { page, limit, total, totalPages } }` |
| Ordenação | `?sort=-startsAt` |
| Datas | ISO-8601 UTC |
| Dinheiro | centavos (`integer`) |
| Idempotência | header `Idempotency-Key` em POSTs financeiros |
| Health | `GET /api/v1/health` (público) |
| Ready | `GET /api/v1/health/ready` (DB + Redis) |
| Request ID | header `x-request-id` (gerado se ausente; ecoado na resposta e nos erros) |

## Níveis de auth nas rotas

| Nível | Significado |
|-------|-------------|
| Public | Sem token |
| Auth | JWT obrigatório (`@Auth()`) |
| OptionalAuth | Personaliza resposta se logado |
| Role | `ORGANIZER` / `ADMIN` |

## Decorator `@Auth()`

Uso em rotas autenticadas (atleta ou qualquer JWT válido):

```typescript
@Auth()
@ApiOperation({ summary: '...' })
me() { /* ... */ }
```

Aplica `JwtAuthGuard` + `@ApiBearerAuth('access-token')` + resposta 401 no Swagger.

## Decorator `@AuthRoles(...)`

Uso em rotas do painel organizador / admin:

```typescript
@AuthRoles(Role.ORGANIZER)
@ApiOperation({ summary: '...' })
createEvent() { /* ... */ }
```

Aplica `@Auth()` + `RolesGuard`. `ADMIN` passa em qualquer role exigida.

Ver mapa mobile vs web em [`clients.md`](./clients.md).

## Swagger (obrigatório por feature)

Antes do merge de uma feature:

- [ ] Controller com `@ApiTags`
- [ ] Rotas auth com `@Auth()` / `@ApiBearerAuth`
- [ ] Request DTOs com `@ApiProperty` / class-validator
- [ ] Response DTOs com `@ApiOkResponse` / `@ApiCreatedResponse`
- [ ] Query DTOs com `@Query()` quando houver filtros/paginação
- [ ] Spec acessível em `/docs` e `/docs/json`

Contratos tipados cobrem auth, users, onboarding, settings, events, registrations, payments, workouts, gamification, athletes/ranking, organizer e admin. Stubs restantes também expõem shape no Swagger.

## Contrato de erro

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["email must be an email"],
  "code": "VALIDATION_ERROR",
  "requestId": "uuid"
}
```

## Rate limits

Configurável via `THROTTLE_TTL` / `THROTTLE_LIMIT` (default: 100 req / 60s).

- Com `REDIS_URL`: storage Redis (multi-instância)
- Sem Redis: memória local do processo

| Grupo | Janela | Limite |
|-------|--------|--------|
| Global | 60s | 100 req / IP (default) |
| Login / OTP | 15 min | 5–10 tentativas (quando aplicado na rota) |
| Forgot password | 1h | 3 por e-mail |
| Upload | 1 min | 10 |

## Logs e auditoria

Erros HTTP (4xx/5xx) e ações críticas de ADMIN são persistidos em `SystemLog`.  
Detalhes: [`platform-admin.md`](./platform-admin.md).

## Como documentar um módulo

1. Implementar Controller + Service (+ DTOs).
2. Garantir tags/decorators Swagger.
3. Atualizar [`clients.md`](./clients.md) / [`arquitetura.md`](./arquitetura.md) com o status do módulo.
4. Atualizar o índice/status em [`README.md`](./README.md).
5. Se a rota não existir no planejamento, atualizar `planejamento-backend.md` primeiro.
