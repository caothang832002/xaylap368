-- SX-7b (docs/73 mục SX-7): biểu mẫu nội bộ nối luồng duyệt chung M14 (loại chứng từ BIEU_MAU_NOI_BO).
ALTER TABLE "InternalForm" ADD COLUMN "requiresApproval" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "InternalFormEntry" ADD COLUMN "submittedById" UUID,
ADD COLUMN "submittedAt" TIMESTAMP(3),
ADD COLUMN "approvedById" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "returnReason" TEXT;
