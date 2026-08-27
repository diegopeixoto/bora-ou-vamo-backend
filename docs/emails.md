# E-mails — Bora ou Vamo

## Marcador do projeto

Como o domínio Resend (`updates.aquarela.email`) pode ser compartilhado com outros projetos, todo e-mail do Bora ou Vamo leva o marcador:

```
BV:bora-ou-vamo:<templateKey>
```

Exemplos: `BV:bora-ou-vamo:otp`, `BV:bora-ou-vamo:kyc-approved`.

Onde aparece:
- Rodapé HTML (visível)
- Comentário HTML no `<head>`
- Headers: `X-BV-Project`, `X-BV-Template`, `X-BV-Marker`
- Tags Resend: `project`, `template`, `marker`

## Templates

Gerenciáveis em `/admin/emails` (role ADMIN):

| key | Uso |
|-----|-----|
| `welcome` | Boas-vindas |
| `otp` | Código de verificação |
| `forgot-password` | Redefinir senha |
| `set-password` | Criar senha após compra (comprador sem conta) |
| `kyc-submitted` | KYC enviado |
| `kyc-approved` | KYC aprovado (envio automático) |
| `kyc-rejected` | KYC reprovado (envio automático) |
| `registration-confirmed` | Inscrição confirmada |
| `event-reminder` | Lembrete de evento |
| `payment-received` | Pagamento confirmado |
| `campaign` | Base de campanha do organizador |

Header e footer são fixos no código (`email-layout.ts`). No admin edita-se assunto + corpo HTML interno e variáveis `{{nome}}`, `{{link}}`, etc.

## API

Listagem paginada:

- `GET /api/v1/admin/emails?page=1&limit=20` → `{ data, meta }`
- `GET /api/v1/admin/emails/:key`
- `PATCH /api/v1/admin/emails/:key`
- `POST /api/v1/admin/emails/:key/preview`
- `POST /api/v1/admin/emails/:key/reset`
- `POST /api/v1/admin/emails/:key/test`
