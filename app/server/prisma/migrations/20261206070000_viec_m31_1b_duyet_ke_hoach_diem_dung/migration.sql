-- Việc M31-1b (docs/64 mục 3.1, 4.1, 5): trình duyệt kế hoạch chất lượng qua M14 (KE_HOACH_CHAT_LUONG), chấp thuận điểm dừng,
-- đánh dấu đã đối chiếu tham chiếu tiêu chuẩn của dòng mẫu.

-- AlterEnum
ALTER TYPE "QualityPlanStatus" ADD VALUE 'CHO_DUYET' BEFORE 'HIEU_LUC';

-- CreateEnum
CREATE TYPE "QualityHoldResult" AS ENUM ('CHAP_THUAN', 'KHONG_CHAP_THUAN');

-- AlterTable
ALTER TABLE "QualityPlanTemplateLine" ADD COLUMN     "standardVerifiedById" UUID,
ADD COLUMN     "standardVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "QualityPlan" ADD COLUMN     "submittedById" UUID,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "returnReason" TEXT;

-- CreateTable
CREATE TABLE "QualityHoldRelease" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "planItemId" UUID NOT NULL,
    "location" TEXT NOT NULL,
    "locationKey" TEXT NOT NULL,
    "acceptanceRecordId" UUID,
    "result" "QualityHoldResult" NOT NULL,
    "reason" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL,
    "approverUserId" UUID,
    "onBehalf" BOOLEAN NOT NULL DEFAULT false,
    "approverName" TEXT,
    "attachmentId" UUID,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityHoldRelease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QualityHoldRelease_planItemId_locationKey_idx" ON "QualityHoldRelease"("planItemId", "locationKey");

-- CreateIndex
CREATE INDEX "QualityHoldRelease_projectId_idx" ON "QualityHoldRelease"("projectId");

-- AddForeignKey
ALTER TABLE "QualityHoldRelease" ADD CONSTRAINT "QualityHoldRelease_planItemId_fkey" FOREIGN KEY ("planItemId") REFERENCES "QualityPlanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
