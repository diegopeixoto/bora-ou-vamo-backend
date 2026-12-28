# Pagamentos (Pagar.me e Mercado Pago)

O backend fala com os gateways por uma porta única, `PaymentGateway`
(`src/modules/payments/gateway/payment-gateway.ts`). Há três implementações:

| Valor | Uso | Comportamento |
|-------|-----|---------------|
| `sandbox` (padrão) | Desenvolvimento e QA | Não cobra. Gera um Pix fictício e fica pendente até `POST /payments/webhooks/sandbox` com `{ paymentId, status }`. Em produção recusa criar cobrança (503). |
| `pagarme` | Homologação e produção | Cria o pedido na API v5 do Pagar.me. Pix e cartão de crédito. |
| `mercadopago` | Homologação e produção | Cria o pedido na API de Orders do Mercado Pago (Checkout Transparente). Só cartão de crédito. |

Boleto ainda não está ligado a nenhum gateway real: fora do sandbox o
checkout recusa boleto.

## Provedor por meio de pagamento

`PAYMENT_PROVIDER` é o provedor padrão de todos os meios.
`PAYMENT_PROVIDER_PIX` e `PAYMENT_PROVIDER_CARD` são opcionais e trocam o
provedor de um meio. Para deixar o Pix no Pagar.me e o cartão no Mercado
Pago:

```
PAYMENT_PROVIDER=pagarme
PAYMENT_PROVIDER_CARD=mercadopago
```

Voltar o cartão para o Pagar.me é apagar `PAYMENT_PROVIDER_CARD` e reiniciar
a API. O `PaymentGatewayRegistry` guarda todos os gateways com credenciais
no ambiente, não só os que cobram hoje:

- o checkout escolhe o gateway pelo meio de pagamento e grava quem cobrou em
  `Payment.gatewayProvider`;
- webhook e estorno escolhem pelo provedor que fez a cobrança, então um
  pagamento antigo continua sendo confirmado e estornado no provedor de
  origem depois que o meio troca de provedor (mantenha as credenciais dele
  no ambiente);
- a taxa cobrada do comprador e o prazo de repasse saem da tabela
  `PaymentFeeRule` do provedor que cobra aquele meio
  (`/admin/taxas-pagamento`).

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

## Mercado Pago (cartão)

| Variável | Descrição |
|----------|-----------|
| `MERCADOPAGO_ACCESS_TOKEN` | Access Token da aplicação. Só no backend. |
| `MERCADOPAGO_PUBLIC_KEY` | Public Key. O backend entrega ao site em `GET /checkouts/:token` (`payment.cardPublicKey`, com `payment.cardProvider = "mercadopago"`). |
| `MERCADOPAGO_WEBHOOK_SECRET` | Assinatura secreta do webhook, gerada no painel. |
| `MERCADOPAGO_STATEMENT_DESCRIPTOR` | Nome na fatura, até 13 caracteres. Vazio usa o do Pagar.me. |

Com `PAYMENT_PROVIDER_CARD=mercadopago` a API não sobe se faltar alguma das
três primeiras. O Mercado Pago não pode ser o provedor do Pix.

No painel do Mercado Pago Developers (Suas integrações > aplicação):

1. Em Credenciais, copie a Public Key e o Access Token (de teste para
   homologar, de produção para cobrar).
2. Em Webhooks > Configurar notificações, cadastre
   `https://<api>/api/v1/payments/webhooks/mercadopago`, marque o evento de
   Order (Mercado Pago) e copie a assinatura secreta gerada.

Como funciona:

- O site carrega o MercadoPago.js (`https://sdk.mercadopago.com/js/v2`),
  descobre a bandeira pelo BIN e troca os dados do cartão por um token. A
  compra envia `cardToken` e `cardPaymentMethodId` (a bandeira, obrigatória).
- O backend cria o pedido em `POST /v1/orders`, em modo automático, com o
  `Payment.id` como `external_reference` e como `X-Idempotency-Key`.
- Pedido `processed` confirma a inscrição na hora. `action_required` ou em
  análise fica pendente e o webhook conclui. Cartão recusado (HTTP 402)
  responde `PAYMENT_DECLINED` com o motivo em `Payment.failureReason`.
- O webhook é autenticado pelo header `x-signature` (`ts=...,v1=...`):
  HMAC-SHA256 da assinatura secreta sobre
  `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`. Como no Pagar.me, o
  corpo é só um gatilho e o estado aplicado vem de `GET /v1/orders/:id`.
- Estorno: `POST /v1/orders/:id/refund`, corpo vazio para o total ou a
  transação com o valor para o parcial. `Payment.gatewayPaymentId` guarda o
  pedido (`ORD...`) e `Payment.gatewayChargeId` a transação (`PAY...`).
- O parcelamento respeita `Event.maxCardInstallments`. Os juros do
  parcelamento seguem a configuração da conta no Mercado Pago.

Ainda não validado com credenciais reais: o adaptador foi testado contra um
servidor falso (`MERCADOPAGO_BASE_URL`). No primeiro teste com a conta,
confirme o formato do 402 de cartão recusado e o evento de estorno no
webhook.

### InfinitePay

Avaliada em dez/2026 e deixada de fora. O Checkout Integrado da InfinitePay
só gera link de pagamento redirecionado: não tem tokenização nem cobrança de
cartão por API, não estorna por API (só pelo app), não tem ambiente de teste
e o webhook não é assinado.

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
