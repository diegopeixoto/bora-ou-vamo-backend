-- Prazo de reserva das inscrições pendentes e contagem real de vendidos por lote.
ALTER TABLE "Registration" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);
ALTER TABLE "Registration" ADD COLUMN IF NOT EXISTS "expiredAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Registration_status_expiresAt_idx" ON "Registration"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "Registration_distanceId_status_idx" ON "Registration"("distanceId", "status");
CREATE INDEX IF NOT EXISTS "Registration_lotId_status_idx" ON "Registration"("lotId", "status");

-- Pendentes antigas ganham um prazo contado a partir desta migration, para não
-- caírem todas no primeiro minuto: 5 dias para boleto, 15 minutos para o resto.
UPDATE "Registration" r
SET "expiresAt" = CURRENT_TIMESTAMP + (
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "Payment" p
      WHERE p."registrationId" = r."id" AND p."method" = 'BOLETO' AND p."status" = 'PENDING'
    ) THEN INTERVAL '5 days'
    ELSE INTERVAL '15 minutes'
  END
)
WHERE r."status" = 'PENDING_PAYMENT' AND r."expiresAt" IS NULL;

-- soldCount passa a refletir as inscrições que ocupam vaga no lote.
UPDATE "EventLot" l
SET "soldCount" = (
  SELECT COUNT(*) FROM "Registration" r
  WHERE r."lotId" = l."id"
    AND r."status" IN ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'PAST')
);
