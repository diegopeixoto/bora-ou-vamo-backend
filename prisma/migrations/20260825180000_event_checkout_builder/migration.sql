-- AlterTable
ALTER TABLE "Registration" ADD COLUMN "athleteProfile" JSONB,
ADD COLUMN "extras" JSONB,
ADD COLUMN "waiverAcceptedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EventCheckout" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "publishedVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventCheckoutVersion" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "checkoutId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changeSummary" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedByUserId" TEXT,
    "publishedByName" TEXT NOT NULL,
    "conversionBefore" DOUBLE PRECISION,
    "conversionAfter" DOUBLE PRECISION,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventCheckoutVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventCheckout_eventId_key" ON "EventCheckout"("eventId");

-- CreateIndex
CREATE INDEX "EventCheckout_eventId_idx" ON "EventCheckout"("eventId");

-- CreateIndex
CREATE INDEX "EventCheckoutVersion_eventId_publishedAt_idx" ON "EventCheckoutVersion"("eventId", "publishedAt");

-- CreateIndex
CREATE INDEX "EventCheckoutVersion_checkoutId_publishedAt_idx" ON "EventCheckoutVersion"("checkoutId", "publishedAt");

-- AddForeignKey
ALTER TABLE "EventCheckout" ADD CONSTRAINT "EventCheckout_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventCheckoutVersion" ADD CONSTRAINT "EventCheckoutVersion_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventCheckoutVersion" ADD CONSTRAINT "EventCheckoutVersion_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "EventCheckout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
