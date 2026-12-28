# Reembolso e repasse

Código: `src/modules/payments/refunds/` (estorno) e `src/modules/payouts/`
(repasse). As regras ficam em `src/modules/payouts/finance-rules.ts`.

## Regras

| Situação | O que acontece |
| --- | --- |
| Organizador cancela o evento | Estorno integral (com a taxa de serviço) para todo pagamento confirmado. Cobranças pendentes são canceladas. |
| Atleta cancela a inscrição paga | Até 10 dias antes da prova. Volta o valor pago menos a taxa de serviço (`Payment.feeCents`). Depois do prazo o cancelamento é recusado. |
| Pagamento aprovado após a reserva expirar, sem vaga | Estorno integral automático (Payment `PAID` com `failureReason` começando em `refund_due:`). |
| Admin reembolsa | Integral por padrão; `retainServiceFee: true` aplica a regra do atleta. |
| Repasse ao organizador | Liberado a partir de D+2 após o evento. |

Do organizador saem, por pagamento confirmado: a taxa de serviço paga pelo
atleta, o percentual da plataforma (`Organization.platformFeePercent`, 8% por
padrão) sobre o restante e o processamento (2%) sobre o total.

Variáveis opcionais: `REFUND_ATHLETE_DEADLINE_DAYS` (10), `PAYOUT_DELAY_DAYS`
(2), `PAYOUT_PROCESSING_FEE_PERCENT` (2), `REFUND_MAX_ATTEMPTS` (5).

## Estorno

Cada pedido vira uma linha em `PaymentRefund` (no máximo uma por pagamento).

```
PENDING ──▶ gateway.refundCharge ──▶ SUCCEEDED   (pagamento REFUNDED, inscrição CANCELLED)
   ▲                │
   │ nova tentativa ├──▶ PROCESSING ──▶ webhook do gateway ──▶ SUCCEEDED / FAILED
   └────────────────┴──▶ FAILED depois de 5 tentativas (admin tenta de novo)
```

- A inscrição é cancelada na hora do pedido; o pagamento só vira `REFUNDED`
  quando o gateway confirma a devolução.
- A fila roda a cada minuto (`RefundsScheduler`), 50 por vez, com espera
  crescente entre tentativas. A chave de idempotência enviada ao gateway é a
  mesma em toda tentativa.
- O estorno sai pelo `PAYMENT_GATEWAY`. Pagamento feito por outro provider que
  não o ativo falha em vez de ser marcado como devolvido.
- Webhooks de estorno chegam em `RefundsService.handleGatewayRefundEvent`.
  Estorno total feito direto no painel do Pagar.me também cancela a inscrição;
  estorno parcial feito por lá fica só registrado.
- Com o repasse do evento já pago, cancelar o evento ou reembolsar é recusado.

Endpoints:

| Método | Rota | Quem |
| --- | --- | --- |
| `POST` | `/registrations/:id/cancel` | Atleta |
| `POST` | `/organizer/events/:id/cancel` | Organizador |
| `GET` | `/admin/reembolsos` | Admin (`status`, `q`, paginação) |
| `POST` | `/admin/reembolsos/:id/retry` | Admin |
| `POST` | `/admin/inscricoes/:id/reembolso` | Admin (`retainServiceFee`, `note`) |

## Repasse

`EventPayout` é calculado dos pagamentos confirmados que não têm estorno.
`PayoutsScheduler` recalcula a cada 10 minutos os eventos publicados ou
finalizados, e todo estorno concluído recalcula o evento na hora. Repasse já
pago não muda; evento sem valor a repassar não tem repasse.

`POST /admin/repasses/:id/release` recalcula e só libera se: já passou D+2, não
há reembolso em aberto no evento, o organizador está verificado, não está
suspenso e tem conta de repasse. A liberação registra o pagamento e avisa o
organizador por e-mail; a transferência do dinheiro em si é feita por fora.
