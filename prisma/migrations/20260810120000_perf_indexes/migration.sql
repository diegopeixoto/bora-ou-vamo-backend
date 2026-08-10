-- CreateIndex
CREATE INDEX "Organization_kycStatus_kycSubmittedAt_idx" ON "Organization"("kycStatus", "kycSubmittedAt");

-- CreateIndex
CREATE INDEX "Event_organizationId_createdAt_idx" ON "Event"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Registration_eventId_createdAt_idx" ON "Registration"("eventId", "createdAt");

-- CreateIndex
CREATE INDEX "Registration_eventId_bib_idx" ON "Registration"("eventId", "bib");

-- CreateIndex
CREATE INDEX "Coupon_organizationId_createdAt_idx" ON "Coupon"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Campaign_organizationId_createdAt_idx" ON "Campaign"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Campaign_sentAt_scheduledFor_idx" ON "Campaign"("sentAt", "scheduledFor");
