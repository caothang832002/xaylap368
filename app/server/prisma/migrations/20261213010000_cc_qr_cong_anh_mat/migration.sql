-- CC-QR-1 (docs/76): mã QR cổng chấm công, ảnh khuôn mặt khi chấm (PL-86).
ALTER TABLE "SiteCheckIn" ADD COLUMN "gateCodeId" UUID,
  ADD COLUMN "photoStorageKey" TEXT,
  ADD COLUMN "photoMimeType" TEXT,
  ADD COLUMN "photoSha256" TEXT,
  ADD COLUMN "photoAt" TIMESTAMP(3),
  ADD COLUMN "photoDeleteAfter" TIMESTAMP(3),
  ADD COLUMN "photoDeletedAt" TIMESTAMP(3),
  ADD COLUMN "photoConsentId" UUID;

CREATE INDEX "SiteCheckIn_photoDeleteAfter_idx" ON "SiteCheckIn"("photoDeleteAfter");

CREATE TABLE "SiteGateCode" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "qrCode" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteGateCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteGateCode_qrCode_key" ON "SiteGateCode"("qrCode");
CREATE INDEX "SiteGateCode_projectId_idx" ON "SiteGateCode"("projectId");

CREATE TABLE "FacePhotoConsent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "noticeVersion" TEXT NOT NULL,
    "noticeText" TEXT NOT NULL,
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    CONSTRAINT "FacePhotoConsent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FacePhotoConsent_userId_consentedAt_idx" ON "FacePhotoConsent"("userId", "consentedAt");
