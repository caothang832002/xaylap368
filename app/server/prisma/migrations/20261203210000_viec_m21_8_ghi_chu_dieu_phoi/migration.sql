-- M21-8 (docs/54 mục 3.7): ghi chú điều phối của kế hoạch huy động nguồn lực.

-- CreateEnum
CREATE TYPE "ResourcePlanNoteStatus" AS ENUM ('MO', 'DA_XU_LY');

-- CreateTable
CREATE TABLE "ResourcePlanNote" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "periodKind" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "subjectKind" TEXT NOT NULL,
    "subjectText" TEXT,
    "materialId" UUID,
    "content" TEXT NOT NULL,
    "status" "ResourcePlanNoteStatus" NOT NULL DEFAULT 'MO',
    "linkKind" TEXT,
    "linkId" UUID,
    "createdById" UUID,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourcePlanNote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResourcePlanNote_period_check" CHECK ("periodKind" IN ('THANG', 'TUAN')),
    CONSTRAINT "ResourcePlanNote_subject_check" CHECK ("subjectKind" IN ('NHAN_CONG', 'MAY', 'VAT_TU', 'CHUNG')),
    CONSTRAINT "ResourcePlanNote_link_check" CHECK ("linkKind" IS NULL OR "linkKind" IN ('DIEU_DONG', 'DE_XUAT_VAT_TU'))
);

-- CreateIndex
CREATE INDEX "ResourcePlanNote_projectId_periodStart_idx" ON "ResourcePlanNote"("projectId", "periodStart");
