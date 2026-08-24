-- CreateEnum
CREATE TYPE "BibAssignmentMode" AS ENUM ('AUTO', 'MANUAL');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN "bibEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Event" ADD COLUMN "bibMode" "BibAssignmentMode";
ALTER TABLE "Event" ADD COLUMN "bibStartNumber" INTEGER;
ALTER TABLE "Event" ADD COLUMN "bibNextNumber" INTEGER;

-- Unique bib per event when set
CREATE UNIQUE INDEX "Registration_eventId_bib_key" ON "Registration"("eventId", "bib") WHERE "bib" IS NOT NULL;
