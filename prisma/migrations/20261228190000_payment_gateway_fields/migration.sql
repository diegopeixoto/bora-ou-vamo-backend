-- Campos usados pela integração com o gateway de pagamento (Pagar.me).
ALTER TABLE "Payment"
  ADD COLUMN "gatewayChargeId" TEXT,
  ADD COLUMN "pixExpiresAt" TIMESTAMP(3),
  ADD COLUMN "installments" INTEGER,
  ADD COLUMN "failureReason" TEXT;

CREATE INDEX "Payment_gatewayPaymentId_idx" ON "Payment"("gatewayPaymentId");
