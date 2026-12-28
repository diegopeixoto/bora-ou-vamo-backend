# Vagas, reserva e virada de lote

Toda regra de vaga mora em `src/modules/reservations/reservation.service.ts` e
roda com a linha do evento travada (`SELECT ... FOR UPDATE`), então compras
simultâneas do mesmo evento são decididas uma de cada vez.

## Reserva com prazo

- A inscrição nasce `PENDING_PAYMENT` com `expiresAt`. Sem pagamento escolhido
  o prazo é de 15 minutos; ao gerar a cobrança ele passa a ser o do meio de
  pagamento: Pix 20 min (QR de 15 min mais folga para o webhook), cartão
  15 min, boleto vencimento de 3 dias mais 2 dias de compensação. Os valores
  vêm das variáveis `RESERVATION_*` (ver `.env.example`).
- Trocar o meio de pagamento renova o prazo, limitado a `createdAt` mais a
  maior janela configurada.
- `ReservationsScheduler` roda a cada minuto: cancela as pendentes vencidas
  (`cancelledAt` e `expiredAt` preenchidos), marca a cobrança pendente como
  `CANCELLED` e devolve a vaga.

## Pagamento que chega depois do prazo

`ReservationService.confirmPaid` é chamado dentro de
`PaymentsService.applyGatewayStatus`. Se a inscrição expirou e ainda há vaga,
ela é reativada e confirmada. Sem vaga (ou se o atleta já tem outra inscrição
ativa no evento, ou cancelou por conta própria), a inscrição continua
cancelada, o `Payment` fica `PAID` com `failureReason = refund_due:<motivo>` e
o valor precisa ser estornado.

## Limite por percurso

`claimVacancy` conta as inscrições que ocupam vaga (`PENDING_PAYMENT`,
`CONFIRMED`, `COMPLETED`, `PAST`) do percurso dentro da transação travada. É
usado pelo checkout público e por `POST /registrations`.

## Lotes

- `soldCount` é recalculado a partir das inscrições que ocupam vaga no lote
  (pendentes dentro do prazo contam).
- `syncLots` fecha o lote que passou de `endsAt` ou esgotou `totalVacancies` e
  ativa o próximo cuja `startsAt` já chegou. Roda a cada inscrição criada,
  cancelada ou expirada, e no job por minuto para a virada por data.
- Lote `CLOSED` não reabre sozinho. Vaga devolvida a um lote já fechado não
  volta a ser vendida naquele lote.
- Evento com lotes só vende enquanto existir um lote `ACTIVE`. Evento sem
  lotes vende só com o limite dos percursos.
- `lotId` enviado pelo app em `POST /registrations` é ignorado: o lote é
  sempre o ativo no momento da reserva.
- Editar o evento atualiza percursos e lotes no lugar (casando por id, depois
  por rótulo/número). Remover percurso ou lote que já tem inscrição é recusado.

## Preço

O valor da inscrição é o preço do lote (`PaymentsService.resolveInscriptionCents`):
a inscrição já criada paga o lote em que entrou, e a cotação antes da inscrição
usa o lote aberto. `EventDistance.priceCents` só vale para evento sem lote à
venda. Cupom, taxa e extras são calculados sobre esse valor.

## Teste

`npm run test:reservations` contra um Postgres descartável com as migrations
aplicadas (ver cabeçalho de `test/reservations.integration.ts`).
