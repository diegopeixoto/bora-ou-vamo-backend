# Pagamentos (Pagar.me)

O backend fala com o gateway por uma porta única, `PaymentGateway`
(`src/modules/payments/gateway/payment-gateway.ts`). Há duas implementações,
escolhidas por `PAYMENT_PROVIDER`:

| Valor | Uso | Comportamento |
|-------|-----|---------------|
| `sandbox` (padrão) | Desenvolvimento e QA | Não cobra. Gera um Pix fictício e fica pendente até `POST /payments/webhooks/sandbox` com `{ paymentId, status }`. Em produção recusa criar cobrança (503). |
| `pagarme` | Homologação e produção | Cria o pedido na API v5 do Pagar.me. Pix e cartão de crédito. |

Boleto ainda não está ligado ao Pagar.me: com `PAYMENT_PROVIDER=pagarme` o
checkout recusa boleto.

## Configuração

| Variável | Descrição |
|----------|-----------|
| `PAYMENT_PROVIDER` | `pagarme` ou `sandbox` |
| `PAGARME_SECRET_KEY` | Chave secreta (`sk_test_...` ou `sk_...`). Só no backend. |
| `PAGARME_PUBLIC_KEY` | Chave pública (`pk_test_...` ou `pk_...`). O backend entrega ao site em `GET /checkouts/:token` para tokenizar o cartão. |
| `PAGARME_WEBHOOK_USER` / `PAGARME_WEBHOOK_PASSWORD` | Basic auth do webhook, definidos por nós e cadastrados no painel. |
| `PAGARME_STATEMENT_DESCRIPTOR` | Nome na fatura do cartão, até 13 caracteres. |
| `PIX_EXPIRES_IN_SECONDS` | Validade do QR do Pix. Padrão 900 (15 min). |

Com `PAYMENT_PROVIDER=pagarme` a API não sobe se faltar alguma das quatro
primeiras. Em produção, uma chave `sk_test_` também impede o boot.

No painel do Pagar.me:

1. Cadastre o webhook `https://<api>/api/v1/payments/webhooks/pagarme` com
   autenticação por usuário e senha (os mesmos das variáveis acima) e os
   eventos `order.paid`, `order.payment_failed`, `order.canceled`,
   `charge.paid`, `charge.payment_failed`, `charge.refunded` e
   `charge.partial_canceled`.
2. Se o painel exigir, cadastre o domínio do site em que o cartão é
   tokenizado.

## Fluxo

```
Site                         API                              Pagar.me
 │ POST /tokens?appId=pk ───────────────────────────────────────▶│  (só cartão)
 │◀──────────────────────────────────────────────── token_... ───│
 │ POST /checkouts/:token/purchases ─▶ cria Payment PENDING
 │                                     POST /orders ────────────▶│
 │                                     ◀── pedido + cobrança ────│
 │◀── Pix: copia e cola + expiração
 │◀── Cartão: pago, ou 402 PAYMENT_DECLINED
 │                                     ◀── webhook (Basic auth) ─│
 │                                     GET /orders/:id ─────────▶│
 │                                     aplica o estado devolvido
```

- O número do cartão nunca passa pelo backend: o navegador troca os dados
  por um token usando a chave pública.
- O corpo do webhook é só um gatilho. O estado aplicado é sempre o que o
  Pagar.me devolve em `GET /orders/:id` com a nossa chave secreta, e o valor
  pago precisa cobrir o valor do pagamento local.
- `PaymentsService.applyGatewayStatus` é o único ponto que confirma a
  inscrição. É idempotente: webhook repetido ou simultâneo à resposta do
  cartão confirma uma vez só.
- `Payment.gatewayPaymentId` guarda o pedido (`or_...`) e
  `Payment.gatewayChargeId` a cobrança (`ch_...`), usada no estorno.

## Estorno

A porta expõe `refundCharge({ gatewayChargeId, amountCents? })`
(`DELETE /charges/:id`). Eventos de estorno recebidos por webhook são
repassados ao provider registrado no token `PAYMENT_REFUND_EVENT_HANDLER`.

## Testar com chaves de teste

Use `sk_test_`/`pk_test_` e os cartões de teste da documentação do Pagar.me.
Para o Pix de teste, siga o simulador descrito na documentação do Pagar.me;
quando o pedido muda para pago, o webhook confirma a inscrição.

Ponto a validar no primeiro teste real: a referência de "Criar pedido" diz
que `card_token` é para clientes Gateway e sugere `card_id` para clientes
PSP, enquanto a página de cartão de crédito não faz essa restrição. Se a
conta recusar o token, o ajuste fica restrito a `pagarme.gateway.ts`.
