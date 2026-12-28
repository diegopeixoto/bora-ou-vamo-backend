-- Taxas do gateway configuráveis e repasse em lotes (D+N de cada pagamento).

CREATE TABLE "PaymentFeeRule" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'pagarme',
    "method" "PaymentMethod" NOT NULL,
    "installmentsFrom" INTEGER NOT NULL DEFAULT 1,
    "installmentsTo" INTEGER NOT NULL DEFAULT 1,
    "percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "fixedCents" INTEGER NOT NULL DEFAULT 0,
    "payoutDelayDays" INTEGER NOT NULL DEFAULT 2,
    "chargeBuyer" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentFeeRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentFeeRule_provider_method_installmentsFrom_key" ON "PaymentFeeRule"("provider", "method", "installmentsFrom");

-- Cada provedor tem a sua tabela; aqui entra a do Pagar.me.
-- Valores do extrato "Taxas e prazos" do Pagar.me de 28/12/2026 (conta e-Commerce).
-- Processamento de R$ 0,35 "por transação aprovada" entra em todos os meios (o
-- extrato não o limita ao cartão); antifraude de R$ 0,35 só no crédito.
-- Cartão: percentual da faixa + R$ 0,70. Pix: 0,89% + R$ 0,35. Boleto: R$ 2,99 + R$ 0,35.
-- 10x a 12x não constam no extrato: repetem a taxa de 9x até serem informados.
INSERT INTO "PaymentFeeRule" ("id", "method", "installmentsFrom", "installmentsTo", "percent", "fixedCents", "payoutDelayDays", "updatedAt") VALUES
    ('fee_pix', 'PIX', 1, 1, 0.89, 35, 2, CURRENT_TIMESTAMP),
    ('fee_boleto', 'BOLETO', 1, 1, 0, 334, 2, CURRENT_TIMESTAMP),
    ('fee_card_1', 'CARD', 1, 1, 3.70, 70, 2, CURRENT_TIMESTAMP),
    ('fee_card_2_6', 'CARD', 2, 6, 4.10, 70, 2, CURRENT_TIMESTAMP),
    ('fee_card_7_9', 'CARD', 7, 9, 4.40, 70, 2, CURRENT_TIMESTAMP),
    ('fee_card_10_12', 'CARD', 10, 12, 4.40, 70, 2, CURRENT_TIMESTAMP);

-- Repasse deixa de ser um por evento: vira um lote por evento e data.
DROP INDEX "EventPayout_eventId_key";
CREATE INDEX "EventPayout_eventId_scheduledFor_idx" ON "EventPayout"("eventId", "scheduledFor");
ALTER TABLE "EventPayout" ADD COLUMN "deductionsCents" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Payment" ADD COLUMN "payoutId" TEXT;
CREATE INDEX "Payment_payoutId_idx" ON "Payment"("payoutId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_payoutId_fkey"
    FOREIGN KEY ("payoutId") REFERENCES "EventPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PaymentRefund" ADD COLUMN "organizerDebitCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PaymentRefund" ADD COLUMN "debitPayoutId" TEXT;
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_debitPayoutId_fkey"
    FOREIGN KEY ("debitPayoutId") REFERENCES "EventPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
