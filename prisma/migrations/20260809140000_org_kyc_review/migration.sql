-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "kycRejectionReason" TEXT,
ADD COLUMN "kycDocumentUrls" JSONB,
ADD COLUMN "kycSubmittedAt" TIMESTAMP(3);
