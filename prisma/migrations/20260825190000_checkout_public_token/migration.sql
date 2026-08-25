ALTER TABLE "EventCheckout" ADD COLUMN "publicToken" TEXT;
ALTER TABLE "EventCheckout" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

UPDATE "EventCheckout"
SET "publicToken" = md5(id || random()::text) || md5(random()::text || id)
WHERE "publicToken" IS NULL;

ALTER TABLE "EventCheckout" ALTER COLUMN "publicToken" SET NOT NULL;

CREATE UNIQUE INDEX "EventCheckout_publicToken_key" ON "EventCheckout"("publicToken");
