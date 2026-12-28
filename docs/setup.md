# Setup local

## Pré-requisitos

- Node.js `>= 20`
- npm
- Docker + Docker Compose

## 1. Variáveis de ambiente

```bash
cp .env.example .env
```

No Windows (PowerShell):

```powershell
Copy-Item .env.example .env
```

Obrigatórios na validação de env:

- `DATABASE_URL`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`

Relevantes em operação:

| Variável | Uso |
|----------|-----|
| `REDIS_URL` | Throttle distribuído + ready check |
| `RESEND_API_KEY` | Envio real de e-mails |
| `STATUS_RAILWAY_URL` | API de status Railway |
| `STATUS_GITLAB_URL` | API de status GitLab (status.io) |
| `S3_*` | MinIO / storage |
| `CORS_ORIGINS` | Origens Expo + Next |

## 2. Infraestrutura (Postgres + Redis + MinIO)

```bash
docker compose up -d
```

| Serviço  | Porta host | Credenciais / notas |
|----------|------------|---------------------|
| Postgres | 5434       | `postgres` / `postgres` · DB `bora_vamo` |
| Redis    | 6381       | sem senha · `REDIS_URL=redis://localhost:6381` |
| MinIO    | 9000 / 9001 | `minioadmin` / `minioadmin` · console `:9001` |

## 3. Prisma

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

Em ambiente já migrado / CI:

```bash
npx prisma migrate deploy
```

Se `prisma generate` falhar com `EPERM` no Windows, pare o processo Nest que está usando o engine e rode de novo.

Schema inclui auth, multi-client (org/eventos), inscrição/pagamento, treinos/XP, `EmailTemplate` e `SystemLog`.

CORS no `.env` deve incluir Expo e Next (ver `.env.example`). Se a API usar a porta `3000`, suba o Next em `3001`.

## 4. Subir a API

```bash
npm install
npm run start:dev
```

| Recurso | URL |
|---------|-----|
| API | `http://localhost:3000/api/v1` |
| Health | `http://localhost:3000/api/v1/health` |
| Ready | `http://localhost:3000/api/v1/health/ready` |
| Swagger UI | `http://localhost:3000/docs` |
| OpenAPI JSON | `http://localhost:3000/docs/json` |

## Scripts úteis

| Script | Descrição |
|--------|-----------|
| `npm run start:dev` | API em watch mode |
| `npm run build` | Compila para `dist/` |
| `npm run prisma:studio` | UI do Prisma |
| `npm run prisma:migrate` | Cria/aplica migrations |
| `npm run prisma:seed` | Popula dados demo |
| `npm run prisma:generate` | Regenera client Prisma |

## Contas demo (após seed)

| E-mail | Senha | Uso |
|--------|-------|-----|
| `atleta@bora.com` | `123456` | App mobile (atleta) |
| `marina@boraeventos.com` | `bora1234` | Painel produtor (KYC aprovado) |
| `kyc.pendente@boraeventos.com` | `bora1234` | Produtor com KYC em análise |
| `admin@admin.com` | `admin123` | Painel plataforma |

Cupons: `BORA10` (10%), `MEIA20`.

O seed do atleta demo inclui stats/XP, sessões de treino, conquistas e eventos públicos extras para popular ranking e calendário.

## Seed em produção

Com `NODE_ENV=production` (imagem de deploy), `prisma db seed` **não** cria contas, organizações nem eventos de demonstração. Ele grava só o catálogo (treinos e conquistas) e avisa no log se alguma conta demo ainda existir com a senha deste repositório.

| Variável | Padrão | Efeito |
|----------|--------|--------|
| `RUN_SEED` | `true` | `false` pula o seed inteiro no boot do container |
| `SEED_DEMO_DATA` | `false` | `true` cria as contas demo mesmo em produção. Só para homologação |
| `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` | vazio | Cria o primeiro admin quando não existe nenhum admin ativo (senha com 12+ caracteres). Nunca altera conta existente; remova a senha do ambiente depois do primeiro login |

## Acesso externo com ngrok (dev)

Para liberar o **web** (e a API via proxy `/backend`) sem hospedagem:

1. Suba Postgres/Redis (`docker compose up -d`) e a API (`npm run start:dev`) na porta `3000`
2. Suba o Next em `http://localhost:3001`
3. Tunel:

```bash
ngrok http 3001
```

Em `NODE_ENV=development`, origens `*.ngrok-free.app` / `*.ngrok.app` já são aceitas no CORS da API.

## Testes, lint e CI

```bash
npm run lint        # ESLint (use lint:fix para corrigir)
npm run typecheck   # tsc --noEmit
npm test            # jest (test:watch, test:cov)
```

Os testes ficam ao lado do código, em arquivos `*.spec.ts` dentro de `src/`, e não entram no build (`tsconfig.build.json`). São testes unitários: o Prisma e os demais serviços são substituídos por mocks, então não precisam de banco nem de Redis.

O pipeline em `.github/workflows/ci.yml` roda lint, tipos, testes e build em todo pull request e em cada push na `main`.
