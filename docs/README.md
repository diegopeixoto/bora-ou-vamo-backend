# Documentação — Bora ou Vamo Backend

API REST compartilhada pelo **mobile (atleta)**, pelo **web (site + painel do organizador)** e pelo **painel ADMIN da plataforma**.

> Contrato de planejamento: [`../planejamento-backend.md`](../planejamento-backend.md)  
> Swagger (local): `http://localhost:3000/docs`  
> OpenAPI JSON: `http://localhost:3000/docs/json`

---

## Índice

| Documento | Conteúdo |
|-----------|----------|
| [Setup local](./setup.md) | Postgres, Redis, MinIO e API |
| [Arquitetura](./arquitetura.md) | Stack, pastas e módulos |
| [Clients](./clients.md) | Mobile vs web, roles e CORS |
| [Convenções](./convencoes.md) | Padrões de API, auth, erros, paginação |
| [E-mails](./emails.md) | Templates Resend + marcador BV |
| [Platform admin](./platform-admin.md) | KYC, logs, status Railway/GitLab |

---

## Status atual

**Em uso (além da fundação):**

- NestJS + Prisma + PostgreSQL + Redis (Docker) + MinIO (dev)
- Auth local JWT (register / login / refresh / logout / me)
- Módulo `organizer` operacional (eventos, KYC org, inscritos, check-in, cupons, financeiro, campanhas)
- Módulo `platform-admin` (KYC review, admins, logs, status externos)
- Templates de e-mail gerenciáveis (`/admin/emails`)
- Throttle com Redis quando `REDIS_URL` estiver definido
- Observabilidade: `x-request-id`, logs HTTP, `SystemLog` persistido, health/ready
- Cron de monitoramento externo (Railway + GitLab) a cada 5 minutos

**Ainda stub / parcial:** mídia (upload MinIO), push de campanhas, partes athlete/community/payments avançadas.

---

## Próximos documentos sugeridos

- `docs/auth.md`
- `docs/events.md`
- `docs/payments.md`
- `docs/registrations.md`
- `docs/organizer.md`
- `docs/adr/`
