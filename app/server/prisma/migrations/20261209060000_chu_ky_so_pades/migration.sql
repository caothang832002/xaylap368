-- PL-16: lưu PDF để ký / PDF đã ký và kết quả kiểm kỹ thuật PAdES/CMS.
-- Không kết luận giá trị pháp lý. Nhà cung cấp ký từ xa chưa được chọn.

CREATE TYPE "SignedTargetKind" AS ENUM ('NGHIEM_THU', 'THANH_TOAN');

CREATE TABLE "SignedPdf" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "kind" "SignedTargetKind" NOT NULL,
  "targetId" UUID NOT NULL,
  "role" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SignedPdf_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SignedPdf_projectId_kind_targetId_idx" ON "SignedPdf"("projectId", "kind", "targetId");

CREATE TABLE "SignatureCheck" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "signedPdfId" UUID NOT NULL,
  "documentUnchanged" BOOLEAN NOT NULL,
  "signingTime" TIMESTAMP(3),
  "chainStatus" TEXT NOT NULL,
  "signerSubject" TEXT,
  "detail" JSONB NOT NULL,
  "legalNote" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SignatureCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SignatureCheck_signedPdfId_idx" ON "SignatureCheck"("signedPdfId");

ALTER TABLE "SignatureCheck" ADD CONSTRAINT "SignatureCheck_signedPdfId_fkey" FOREIGN KEY ("signedPdfId") REFERENCES "SignedPdf"("id") ON DELETE CASCADE ON UPDATE CASCADE;
