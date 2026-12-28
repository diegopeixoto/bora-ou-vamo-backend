import { PaymentMethod } from "@prisma/client";
import { computePayoutTotals, payoutBatchDate } from "../payouts/finance-rules";
import {
  FeeRule,
  computeBuyerFeeCents,
  findFeeRule,
  validateFeeRules,
} from "./payment-fees.rules";

function rule(partial: Partial<FeeRule>): FeeRule {
  return {
    provider: "pagarme",
    method: PaymentMethod.CARD,
    installmentsFrom: 1,
    installmentsTo: 1,
    percent: 0,
    fixedCents: 0,
    payoutDelayDays: 2,
    chargeBuyer: true,
    ...partial,
  };
}

const TABLE: FeeRule[] = [
  rule({ method: PaymentMethod.PIX, percent: 0.89, fixedCents: 35 }),
  rule({ method: PaymentMethod.BOLETO, fixedCents: 334 }),
  rule({ percent: 3.7, fixedCents: 70 }),
  rule({
    installmentsFrom: 2,
    installmentsTo: 6,
    percent: 4.1,
    fixedCents: 70,
  }),
  rule({
    provider: "mercadopago",
    installmentsTo: 12,
    percent: 4.98,
    payoutDelayDays: 14,
  }),
];

describe("taxa de pagamento do comprador", () => {
  it.each([
    [PaymentMethod.PIX, 1, 126],
    [PaymentMethod.BOLETO, 1, 334],
    [PaymentMethod.CARD, 1, 457],
    [PaymentMethod.CARD, 3, 501],
  ])(
    "%s em %sx sobre R$ 100 cobra %s centavos",
    (method, installments, fee) => {
      const found = findFeeRule(TABLE, "pagarme", method, installments);
      expect(computeBuyerFeeCents(found, 10000)).toBe(fee);
    },
  );

  it("sobra o valor da inscrição depois do custo do gateway", () => {
    const found = findFeeRule(TABLE, "pagarme", PaymentMethod.CARD, 1)!;
    const total = 10000 + computeBuyerFeeCents(found, 10000);
    const gateway =
      Math.round((total * found.percent) / 100) + found.fixedCents;
    expect(total - gateway).toBeGreaterThanOrEqual(10000);
  });

  it("não cobra quando a plataforma absorve o custo ou não há valor", () => {
    expect(
      computeBuyerFeeCents(rule({ percent: 5, chargeBuyer: false }), 10000),
    ).toBe(0);
    expect(computeBuyerFeeCents(rule({ percent: 5, fixedCents: 70 }), 0)).toBe(
      0,
    );
    expect(computeBuyerFeeCents(null, 10000)).toBe(0);
  });

  it("usa a tabela do provedor e cai na padrão quando ele não tem o meio", () => {
    expect(
      findFeeRule(TABLE, "mercadopago", PaymentMethod.CARD, 3)?.percent,
    ).toBe(4.98);
    expect(findFeeRule(TABLE, "mercadopago", PaymentMethod.PIX)?.percent).toBe(
      0.89,
    );
    expect(findFeeRule(TABLE, "sandbox", PaymentMethod.CARD, 1)?.percent).toBe(
      3.7,
    );
    expect(findFeeRule(TABLE, null, PaymentMethod.CARD, 12)?.percent).toBe(4.1);
  });

  it("recusa faixas de parcelas com buraco e tabela padrão incompleta", () => {
    expect(validateFeeRules(TABLE)).toBeNull();
    expect(
      validateFeeRules(
        TABLE.filter(
          (item) =>
            item.installmentsFrom !== 1 ||
            item.method !== PaymentMethod.CARD ||
            item.provider !== "pagarme",
        ),
      ),
    ).toContain("contínuas");
    expect(
      validateFeeRules(
        TABLE.filter((item) => item.method !== PaymentMethod.PIX),
      ),
    ).toContain("Falta a taxa de PIX");
  });
});

describe("repasse ao organizador", () => {
  it("desconta a taxa do comprador, 8% da plataforma e 2% de processamento", () => {
    const totals = computePayoutTotals(
      [{ amountCents: 10126, feeCents: 126 }],
      8,
      2,
    );
    expect(totals).toEqual({
      paidCount: 1,
      grossCents: 10126,
      feesCents: 1126,
      netCents: 9000,
    });
  });

  it("agenda o lote para a meia-noite de Brasília, dois dias depois", () => {
    // 28/12 às 23h30 de Brasília (02h30 UTC do dia 29).
    const paidAt = new Date("2026-12-29T02:30:00Z");
    expect(payoutBatchDate(paidAt, 2).toISOString()).toBe(
      "2026-12-30T03:00:00.000Z",
    );
  });
});
