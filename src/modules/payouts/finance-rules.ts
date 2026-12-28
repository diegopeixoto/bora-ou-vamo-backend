/**
 * Regras financeiras da plataforma em um lugar só.
 *
 * - Atleta cancela até N dias antes da prova e recebe o valor menos a taxa de
 *   serviço (página /cancelamento do site).
 * - Organizador cancela o evento: reembolso integral, com a taxa.
 * - Repasse ao organizador: D+2 de cada pagamento (decisão do produto em
 *   2026-12-28). O prazo por meio de pagamento fica em PaymentFeeRule.
 * - O custo do gateway é pago pelo comprador (Payment.feeCents). Do organizador
 *   saem a taxa da plataforma (Organization.platformFeePercent) e o
 *   processamento (2%), os dois sobre o valor da inscrição.
 */
function intFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function floatFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseFloat(process.env[name] ?? '');
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export const FINANCE_RULES = {
  /** Dias antes da prova até quando o atleta cancela com reembolso. */
  athleteRefundDeadlineDays: intFromEnv('REFUND_ATHLETE_DEADLINE_DAYS', 10),
  /**
   * Percentual de processamento descontado do organizador, sobre o valor da
   * inscrição (decisão do produto em 2026-12-28). É além da taxa de pagamento
   * que o comprador paga.
   */
  processingFeePercent: floatFromEnv('PAYOUT_PROCESSING_FEE_PERCENT', 2),
  /** Tentativas de estorno no gateway antes de exigir ação do admin. */
  refundMaxAttempts: intFromEnv('REFUND_MAX_ATTEMPTS', 5),
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Último instante em que o atleta ainda cancela com reembolso. */
export function athleteRefundDeadline(
  eventStartsAt: Date,
  deadlineDays = FINANCE_RULES.athleteRefundDeadlineDays,
): Date {
  return addDays(eventStartsAt, -deadlineDays);
}

const SAO_PAULO_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Data do lote de repasse de um pagamento: o dia (horário de Brasília) em que
 * se completam `delayDays` dias da confirmação. Pagamentos do mesmo dia caem
 * no mesmo lote.
 */
export function payoutBatchDate(paidAt: Date, delayDays: number): Date {
  const local = paidAt.getTime() - SAO_PAULO_OFFSET_MS + delayDays * DAY_MS;
  const localMidnight = Math.floor(local / DAY_MS) * DAY_MS;
  return new Date(localMidnight + SAO_PAULO_OFFSET_MS);
}

export type RefundPolicy = 'FULL' | 'RETAIN_SERVICE_FEE';

/**
 * Quanto volta para o atleta. Com RETAIN_SERVICE_FEE a taxa de serviço que ele
 * pagou (Payment.feeCents) fica com a plataforma.
 */
export function computeRefundAmounts(
  payment: { amountCents: number; feeCents: number },
  policy: RefundPolicy,
): { amountCents: number; retainedFeeCents: number } {
  const total = Math.max(payment.amountCents, 0);
  if (policy === 'FULL') {
    return { amountCents: total, retainedFeeCents: 0 };
  }
  const retainedFeeCents = Math.min(Math.max(payment.feeCents, 0), total);
  return { amountCents: total - retainedFeeCents, retainedFeeCents };
}

export type PayoutTotals = {
  paidCount: number;
  grossCents: number;
  feesCents: number;
  netCents: number;
};

/**
 * Soma um lote de repasse a partir dos pagamentos confirmados.
 *
 * Por pagamento: a taxa paga pelo comprador (custo do gateway) não é do
 * organizador; do restante sai o percentual da plataforma.
 * O arredondamento é por pagamento, para o extrato bater linha a linha.
 */
export function computePayoutTotals(
  payments: Array<{ amountCents: number; feeCents: number }>,
  platformFeePercent: number,
  processingFeePercent = FINANCE_RULES.processingFeePercent,
): PayoutTotals {
  let grossCents = 0;
  let feesCents = 0;

  for (const payment of payments) {
    const amount = Math.max(payment.amountCents, 0);
    const serviceFee = Math.min(Math.max(payment.feeCents, 0), amount);
    const base = amount - serviceFee;
    const platformFee = Math.round((base * platformFeePercent) / 100);
    const processing = Math.round((base * processingFeePercent) / 100);
    grossCents += amount;
    feesCents += Math.min(serviceFee + platformFee + processing, amount);
  }

  return {
    paidCount: payments.length,
    grossCents,
    feesCents,
    netCents: grossCents - feesCents,
  };
}
