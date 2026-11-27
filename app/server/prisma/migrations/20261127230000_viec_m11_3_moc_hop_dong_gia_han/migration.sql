-- Việc M11-3 (docs/47 mục 3, 4.6, 4.7; PL-27, PL-30 — CHUA-DOI-CHIEU): mốc hợp đồng, dòng gia hạn theo mốc, số ngày phải thông báo theo hợp đồng.

-- CreateEnum
CREATE TYPE "ContractMilestoneKind" AS ENUM ('KHOI_CONG', 'TRUNG_GIAN', 'HOAN_THANH');

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN "noticeDays" INTEGER;

-- CreateTable
CREATE TABLE "ContractMilestone" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ContractMilestoneKind" NOT NULL,
    "baseDate" DATE NOT NULL,
    "actualDate" DATE,
    "actualRecordedById" UUID,
    "actualRecordedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractChangeTimeLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "days" INTEGER NOT NULL,
    "approvedDays" INTEGER,

    CONSTRAINT "ContractChangeTimeLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractMilestone_contractId_code_key" ON "ContractMilestone"("contractId", "code");

-- CreateIndex
CREATE INDEX "ContractMilestone_projectId_idx" ON "ContractMilestone"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ContractChangeTimeLine_changeId_milestoneId_key" ON "ContractChangeTimeLine"("changeId", "milestoneId");

-- CreateIndex
CREATE INDEX "ContractChangeTimeLine_milestoneId_idx" ON "ContractChangeTimeLine"("milestoneId");

-- AddForeignKey
ALTER TABLE "ContractChangeTimeLine" ADD CONSTRAINT "ContractChangeTimeLine_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ContractChange"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractChangeTimeLine" ADD CONSTRAINT "ContractChangeTimeLine_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "ContractMilestone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hợp đồng đã có thời hạn thực hiện mà chưa có mốc: tạo sẵn mốc hoàn thành = ngày hiệu lực (chưa có thì ngày ký) + số ngày. Người dùng sửa được.
INSERT INTO "ContractMilestone" ("id", "projectId", "contractId", "code", "name", "kind", "baseDate", "sortOrder")
SELECT gen_random_uuid(), c."projectId", c."id", 'HT', 'Hoàn thành hợp đồng', 'HOAN_THANH', (COALESCE(c."effectiveDate", c."signedDate") + c."durationDays"), 100
FROM "Contract" c
WHERE c."durationDays" IS NOT NULL;
