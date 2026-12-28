# Bora ou Vamo — Backend

API REST da plataforma de eventos esportivos Bora ou Vamo. Atende o app mobile do atleta, o site com o painel do organizador ([bora-ou-vamo-web](https://github.com/aquarela-io/bora-ou-vamo-web)) e o painel de administração da plataforma.

## Stack

- Node.js 22, NestJS 11, TypeScript
- PostgreSQL 16 com Prisma
- Redis (rate limit)
- Storage S3 (MinIO) para documentos de KYC, avatares e capas
- Resend para e-mails
- Swagger em `/docs`

## Rodar localmente

Precisa de Node.js 20 ou mais novo e Docker.

```bash
cp .env.example .env
docker compose up -d          # Postgres, Redis e MinIO
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed           # dados e contas de demonstração
npm run start:dev
```

| Recurso | URL |
|---------|-----|
| API | http://localhost:3000/api/v1 |
| Health | http://localhost:3000/api/v1/health |
| Swagger | http://localhost:3000/docs |
| Console do MinIO | http://localhost:9001 |

Detalhes, contas de demonstração e acesso externo com ngrok: [docs/setup.md](docs/setup.md).

## Scripts

| Script | O que faz |
|--------|-----------|
| `npm run start:dev` | API em modo watch |
| `npm run build` | compila para `dist/` |
| `npm run start:prod` | roda o build |
| `npm run prisma:migrate` | cria e aplica migrations em dev |
| `npm run prisma:seed` | popula os dados de demonstração |
| `npm run prisma:studio` | interface do Prisma |

## Deploy

Produção roda com `docker-compose.prod.yml` no Coolify: API, Postgres, Redis, MinIO e o serviço de backup, todos na rede interna do compose. O container da API aplica as migrations ao iniciar (`docker-entrypoint.sh`).

Variáveis obrigatórias no painel:

| Variável | Uso |
|----------|-----|
| `POSTGRES_PASSWORD` | senha do banco |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | assinatura dos tokens |
| `MINIO_ROOT_PASSWORD` | senha do MinIO |
| `S3_PUBLIC_URL` | URL pública do bucket |

As demais têm valor padrão e estão listadas no próprio `docker-compose.prod.yml`. Em produção, defina também `CORS_ORIGINS`, `PUBLIC_WEB_URL`, `RESEND_API_KEY` e `RESEND_FROM_EMAIL`.

## Backup

O serviço `backup` copia o banco e os documentos para um bucket fora do servidor todos os dias, criptografados. **Ele só funciona depois de configurado**: sem as variáveis `BACKUP_*`, fica desligado e avisa no log.

Como ligar, como restaurar e como testar: [docs/backup.md](docs/backup.md).

## Documentação

| Documento | Conteúdo |
|-----------|----------|
| [docs/README.md](docs/README.md) | índice e estado atual dos módulos |
| [docs/setup.md](docs/setup.md) | ambiente local |
| [docs/arquitetura.md](docs/arquitetura.md) | stack, pastas, módulos e domínio |
| [docs/clients.md](docs/clients.md) | mobile, web, roles e CORS |
| [docs/convencoes.md](docs/convencoes.md) | padrões de API, auth, erros e paginação |
| [docs/emails.md](docs/emails.md) | templates de e-mail |
| [docs/platform-admin.md](docs/platform-admin.md) | painel de administração |
| [docs/backup.md](docs/backup.md) | backup e restauração |
| [planejamento-backend.md](planejamento-backend.md) | planejamento original da API |
