-- CreateEnum
CREATE TYPE "DiaryConfirmRole" AS ENUM ('CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU');

-- CreateEnum
CREATE TYPE "DiaryDecision" AS ENUM ('XAC_NHAN', 'TU_CHOI');

-- CreateEnum
CREATE TYPE "IncidentType" AS ENUM ('AN_TOAN', 'CHAT_LUONG', 'DUNG_THI_CONG', 'THAY_DOI_THIET_KE', 'KIEN_NGHI', 'Y_KIEN_GIAM_SAT');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('NHE', 'TRUNG_BINH', 'NANG');

-- CreateEnum
CREATE TYPE "StopOrderStatus" AS ENUM ('DANG_DUNG', 'DA_CHO_THI_CONG_LAI');

-- AlterTable
ALTER TABLE "SiteDiary" ADD COLUMN     "round" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "correctsDiaryId" UUID,
ADD COLUMN     "correctionReason" TEXT;

-- AlterTable
ALTER TABLE "SiteDiaryTemplate" ADD COLUMN     "requiredConfirmRoles" "DiaryConfirmRole"[] DEFAULT ARRAY['CHI_HUY_TRUONG']::"DiaryConfirmRole"[];

-- CreateTable
CREATE TABLE "SiteDiaryConfirmation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "userId" UUID NOT NULL,
    "role" "DiaryConfirmRole" NOT NULL,
    "decision" "DiaryDecision" NOT NULL,
    "comment" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteDiaryConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteDiaryIncident" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "type" "IncidentType" NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "description" TEXT NOT NULL,
    "peopleInvolved" TEXT,
    "wbsNodeId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteDiaryIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StopWorkOrder" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "diaryId" UUID,
    "reason" TEXT NOT NULL,
    "resumeConditions" TEXT,
    "status" "StopOrderStatus" NOT NULL DEFAULT 'DANG_DUNG',
    "issuedById" UUID,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resumeEvidence" TEXT,
    "resumedById" UUID,
    "resumedAt" TIMESTAMP(3),

    CONSTRAINT "StopWorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SiteDiary_correctsDiaryId_idx" ON "SiteDiary"("correctsDiaryId");

-- CreateIndex
CREATE INDEX "SiteDiaryConfirmation_diaryId_idx" ON "SiteDiaryConfirmation"("diaryId");

-- CreateIndex
CREATE INDEX "SiteDiaryIncident_diaryId_idx" ON "SiteDiaryIncident"("diaryId");

-- CreateIndex
CREATE INDEX "StopWorkOrder_projectId_status_idx" ON "StopWorkOrder"("projectId", "status");

-- AddForeignKey
ALTER TABLE "SiteDiaryConfirmation" ADD CONSTRAINT "SiteDiaryConfirmation_diaryId_fkey" FOREIGN KEY ("diaryId") REFERENCES "SiteDiary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteDiaryIncident" ADD CONSTRAINT "SiteDiaryIncident_diaryId_fkey" FOREIGN KEY ("diaryId") REFERENCES "SiteDiary"("id") ON DELETE CASCADE ON UPDATE CASCADE;
