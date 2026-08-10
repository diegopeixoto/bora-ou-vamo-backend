-- AlterTable
ALTER TABLE "SystemLog" ADD COLUMN "ip" TEXT;

-- CreateIndex
CREATE INDEX "SystemLog_ip_createdAt_idx" ON "SystemLog"("ip", "createdAt");
