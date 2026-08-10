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
# ou, em CI/já migrado:
npx prisma migrate deploy
```

Se `prisma generate` falhar com `EPERM` no Windows, pare o processo Nest que está usando o engine e rode de novo.

Schema inclui auth, domínio multi-client, `EmailTemplate` e `SystemLog`.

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
| `npm run prisma:seed` | Seed (se configurado) |

## Demo (dev)

Organizador com KYC aprovado (seed/ambiente local típico):

- e-mail: `marina@boraeventos.com`
- senha: `bora1234`

Painel plataforma (`role=ADMIN`): use um admin criado em `/admin/admins` ou via seed.
