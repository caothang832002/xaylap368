-- M20-6b (docs/53 mục 3.3, 4.6): ba bước đánh giá KPI cá nhân, vòng đánh giá, người được chỉ định đánh giá thay quản lý.

-- CreateEnum
CREATE TYPE "KpiReviewStep" AS ENUM ('TU_DANH_GIA', 'QUAN_LY_DANH_GIA', 'DUYET');

-- AlterTable
ALTER TABLE "KpiScorecard" ADD COLUMN "reviewRound" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "managerDelegateId" UUID,
ADD COLUMN "managerDelegateReason" TEXT,
ADD COLUMN "managerDelegateById" UUID;

-- CreateTable
CREATE TABLE "KpiPersonalReview" (
    "id" UUID NOT NULL,
    "scorecardId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "step" "KpiReviewStep" NOT NULL,
    "reviewerId" UUID NOT NULL,
    "onBehalfReason" TEXT,
    "lineScores" JSONB NOT NULL DEFAULT '[]',
    "comment" TEXT,
    "totalScore" DECIMAL(12,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiPersonalReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KpiPersonalReview_scorecardId_round_step_key" ON "KpiPersonalReview"("scorecardId", "round", "step");

-- AddForeignKey
ALTER TABLE "KpiPersonalReview" ADD CONSTRAINT "KpiPersonalReview_scorecardId_fkey" FOREIGN KEY ("scorecardId") REFERENCES "KpiScorecard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KpiPersonalReview" ADD CONSTRAINT "KpiPersonalReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "KpiScorecard" ADD CONSTRAINT "KpiScorecard_managerDelegateId_fkey" FOREIGN KEY ("managerDelegateId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "KpiScorecard" ADD CONSTRAINT "KpiScorecard_managerDelegateById_fkey" FOREIGN KEY ("managerDelegateById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Chỉ thêm: không sửa, không xóa bước đánh giá (docs/53 mục 3.3 "không ghi đè"). Xóa theo bộ chỉ tiêu (cascade) vẫn được.
CREATE OR REPLACE FUNCTION kpi_personal_review_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bước đánh giá KPI cá nhân chỉ được thêm, không sửa.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "KpiPersonalReview_no_update" BEFORE UPDATE ON "KpiPersonalReview" FOR EACH ROW EXECUTE FUNCTION kpi_personal_review_append_only();
