# Documentação — Bora ou Vamo Backend

API REST compartilhada pelo **mobile (atleta)**, pelo **web (site + painel do organizador)** e pelo **painel ADMIN da plataforma**.

> Contrato de planejamento: [`../planejamento-backend.md`](../planejamento-backend.md)  
> Swagger (local): `http://localhost:3000/docs`  
> OpenAPI JSON: `http://localhost:3000/docs/json`  
> Base da API: `http://localhost:3000/api/v1`

---

## Índice

| Documento | Conteúdo |
|-----------|----------|
| [Setup local](./setup.md) | Postgres, Redis, MinIO, migrate, seed e API |
| [Arquitetura](./arquitetura.md) | Stack, pastas, módulos e domínio Prisma |
| [Clients](./clients.md) | Mobile vs web, roles, superfícies e CORS |
| [Convenções](./convencoes.md) | Padrões de API, auth, erros, paginação |
| [E-mails](./emails.md) | Templates Resend + marcador BV |
| [Pagamentos](./pagamentos.md) | Pagar.me: configuração, fluxo e webhook |
| [Reembolso e repasse](./reembolso-e-repasse.md) | Regras, fila de estorno e cálculo do repasse |
| [Vagas e lotes](./vagas-e-lotes.md) | Reserva com prazo, limite por percurso e virada de lote |
| [Platform admin](./platform-admin.md) | Overview, orgs, financeiro, disputas, suporte, segurança |
| [Backup e restauração](./backup.md) | Backup diário do banco e dos documentos, como ligar e como restaurar |

---

## Status atual

### Em produção de desenvolvimento (implementado)

| Área | O que cobre |
|------|-------------|
| Fundação | NestJS + Prisma + PostgreSQL + Redis + MinIO (dev), Helmet, CORS, throttle, `x-request-id`, health/ready |
| Auth | Register / login / refresh / logout / logout-all / me (JWT) |
| Atleta | Users, onboarding, settings, events (lista/featured/calendar/nearby/detail/route/distances) |
| Inscrição + pagamento | Registrations + payments (quote, cupom, checkout sandbox, status, webhook) |
| Treinos + XP | Workouts (biblioteca, semana, histórico, sessão start/finish), gamification (`/me`, achievements) |
| Comunidade (parcial) | `GET /athletes`, `GET /athletes/:id`, `GET /ranking` |
| Organizador | Org, KYC, eventos, inscritos, check-in, cupons, financeiro, campanhas |
| Platform admin | Overview, orgs, eventos, inscricões, financeiro, repasses, disputas, suporte, KYC, admins, logs, status, configurações de segurança |
| Observabilidade | `SystemLog`, cron Railway/GitLab a cada 5 min |

### Ainda stub / parcial

| Área | Rotas / notas |
|------|----------------|
| Auth avançado | phone register, OTP real, social Google/Apple, reset-password |
| Comunidade | feed, clubs, chats |
| Outros | notifications, search, media upload, content (help/terms/privacy) |
| Campanhas | e-mail Resend ok; push ainda sem provedor |

---

## Contas seed (dev)

Após `npm run prisma:seed`:

| E-mail | Senha | Role |
|--------|-------|------|
| `atleta@bora.com` | `123456` | ATHLETE |
| `marina@boraeventos.com` | `bora1234` | ORGANIZER (KYC aprovado) |
| `kyc.pendente@boraeventos.com` | `bora1234` | ORGANIZER (KYC em análise) |
| `admin@admin.com` | `admin123` | ADMIN |

Cupons seed: `BORA10`, `MEIA20`.
