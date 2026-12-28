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
| Repasse ao organizador | Em lotes: cada pagamento confirmado entra no lote do dia "pagamento + N dias" (N = 2 por padrão, configurável por provedor, meio e parcela). |
| Custo do gateway | Pago pelo comprador: entra como taxa (`Payment.feeCents`) na cotação e no checkout, conforme a tabela de taxas. |

Do organizador saem, por pagamento confirmado: a taxa paga pelo comprador (ela
cobre o gateway), o percentual da plataforma
(`Organization.platformFeePercent`, 8% por padrão) e o processamento (2%), os
dois sobre o valor da inscrição. Exemplo: inscrição de R$ 100,00 paga no Pix,
o comprador paga R$ 101,26 e o organizador recebe R$ 90,00.

Variáveis opcionais: `REFUND_ATHLETE_DEADLINE_DAYS` (10),
`PAYOUT_PROCESSING_FEE_PERCENT` (2), `REFUND_MAX_ATTEMPTS` (5).

## Taxas e prazos por provedor

Tabela `PaymentFeeRule`, editada pelo admin em `GET`/`PUT
/admin/taxas-pagamento` (o `PUT` substitui a tabela inteira e fica no log de
auditoria). Código em `src/modules/payment-fees/`.

Cada regra vale para um provedor (`Payment.gatewayProvider`: `pagarme`,
`mercadopago`, `infinitepay`...), um meio de pagamento e, no cartão, uma faixa
de parcelas. Campos: `percent` (percentual do gateway sobre o total),
`fixedCents` (custo fixo por transação), `payoutDelayDays` (dias até o repasse)
e `chargeBuyer` (`false` = a plataforma absorve o custo).

- Provedor sem regra para um meio usa a tabela padrão (`pagarme`), que precisa
  ter Pix, boleto e cartão. As faixas de parcelas começam em 1 e são contínuas.
- A taxa do comprador é calculada "por dentro", para sobrar o valor da
  inscrição depois que o gateway desconta a parte dele:
  `total = teto((base + fixo) / (1 − percentual))`. Exemplo com base de
  R$ 100,00 no cartão à vista (3,7% + R$ 0,70): total R$ 104,57.
- A cotação (`/payments/quote` e a do checkout público) aceita `installments`,
  porque a taxa do cartão muda com as parcelas.
- A migração grava a tabela do Pagar.me com os valores do extrato da conta de
  28/12/2026: Pix 0,89%; boleto R$ 2,99; cartão 3,7% à vista, 4,1% de 2 a 6x,
  4,4% de 7 a 9x. Sobre isso entra o custo fixo: R$ 0,35 de processamento em
  todos os meios (o extrato diz "por transação aprovada", sem limitar ao
  cartão; se a fatura mostrar que Pix e boleto não pagam, zere no admin) e
  R$ 0,35 de antifraude só no crédito. O extrato não traz 10x a 12x: repetem
  9x até serem informados.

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
- Reembolso de pagamento que já foi repassado é feito normalmente; o líquido
  que o organizador recebeu por ele vira débito (ver Repasse).

Endpoints:

| Método | Rota | Quem |
| --- | --- | --- |
| `POST` | `/registrations/:id/cancel` | Atleta |
| `POST` | `/organizer/events/:id/cancel` | Organizador |
| `GET` | `/admin/reembolsos` | Admin (`status`, `q`, paginação) |
| `POST` | `/admin/reembolsos/:id/retry` | Admin |
| `POST` | `/admin/inscricoes/:id/reembolso` | Admin (`retainServiceFee`, `note`) |

## Repasse

`EventPayout` é um lote: um por evento e data de vencimento (meia-noite de
Brasília do dia "pagamento + `payoutDelayDays`"). `Payment.payoutId` diz em que
lote o pagamento está. `PayoutsScheduler` monta e recalcula os lotes abertos a
cada 10 minutos, e todo estorno recalcula na hora.

- Pagamento com estorno pedido sai do lote aberto. Lote vazio é apagado; lote
  já pago nunca muda.
- Se o pagamento estornado estava em lote já pago, o estorno guarda o líquido
  que o organizador recebeu (`PaymentRefund.organizerDebitCents`). O débito é
  descontado do próximo lote aberto do organizador que o comporte
  (`EventPayout.deductionsCents`, `PaymentRefund.debitPayoutId`). Enquanto não
  há lote, é dívida em aberto: aparece em `debtCents` no resumo financeiro do
  organizador e em `organizerDebtCents` em `/admin/reembolsos`.
- Evento cancelado: os lotes abertos somem e os pagamentos já repassados viram
  débito do organizador.

`POST /admin/repasses/:id/release` recalcula e só libera se: a data do lote já
chegou, há valor a repassar, o evento não foi cancelado, o organizador está
verificado, não está suspenso e tem conta de repasse. A liberação registra o
pagamento e avisa o organizador por e-mail; a transferência do dinheiro em si é
feita por fora.

O prazo do repasse é uma regra da plataforma e não depende de quando o provedor
libera o dinheiro. Cartão sem antecipação cai parcela a parcela (no Pagar.me,
cerca de 30 dias por parcela): com `payoutDelayDays` menor que isso, a
plataforma adianta o valor do próprio caixa. Ajuste o prazo por provedor e
parcela na tabela de taxas.
