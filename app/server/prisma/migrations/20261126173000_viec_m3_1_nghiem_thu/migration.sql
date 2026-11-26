-- Việc M3-1 (docs/42): nghiệm thu — yêu cầu, biên bản, dòng khối lượng.

-- CreateEnum
CREATE TYPE "AcceptanceType" AS ENUM ('CONG_VIEC', 'GIAI_DOAN', 'HOAN_THANH', 'NOI_BO');

-- CreateEnum
CREATE TYPE "AcceptanceConclusion" AS ENUM ('DAT', 'DAT_CO_DIEU_KIEN', 'KHONG_DAT');

-- CreateEnum
CREATE TYPE "AcceptanceStatus" AS ENUM ('NHAP', 'CHO_KY', 'DA_KY', 'HUY');

-- CreateTable
CREATE TABLE "AcceptanceRequest" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "type" "AcceptanceType" NOT NULL,
    "wbsNodeId" UUID,
    "location" TEXT,
    "requestedDate" DATE NOT NULL,
    "appointmentDate" DATE,
    "requestedById" UUID NOT NULL,
    "note" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcceptanceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcceptanceRecord" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "requestId" UUID,
    "type" "AcceptanceType" NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "wbsNodeId" UUID,
    "location" TEXT,
    "basisDrawings" TEXT,
    "basisStandards" TEXT,
    "basisTests" TEXT,
    "basisMaterialCerts" TEXT,
    "diaryIds" UUID[],
    "conclusion" "AcceptanceConclusion",
    "defects" TEXT,
    "defectsDueDate" DATE,
    "status" "AcceptanceStatus" NOT NULL DEFAULT 'NHAP',
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcceptanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcceptanceLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "boqLineKey" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AcceptanceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcceptanceRequest_projectId_requestedDate_idx" ON "AcceptanceRequest"("projectId", "requestedDate");

-- CreateIndex
CREATE INDEX "AcceptanceRecord_projectId_date_idx" ON "AcceptanceRecord"("projectId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AcceptanceRecord_contractId_number_key" ON "AcceptanceRecord"("contractId", "number");

-- CreateIndex
CREATE INDEX "AcceptanceLine_recordId_idx" ON "AcceptanceLine"("recordId");

-- CreateIndex
CREATE INDEX "AcceptanceLine_projectId_boqLineKey_idx" ON "AcceptanceLine"("projectId", "boqLineKey");

-- AddForeignKey
ALTER TABLE "AcceptanceRecord" ADD CONSTRAINT "AcceptanceRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AcceptanceRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcceptanceLine" ADD CONSTRAINT "AcceptanceLine_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "AcceptanceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
