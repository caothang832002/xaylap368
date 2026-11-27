-- Việc M6-2 (docs/46 mục M6; PL-06, PL-07): hồ sơ vật liệu, bản vẽ.

-- CreateEnum
CREATE TYPE "MaterialTestResult" AS ENUM ('DAT', 'KHONG_DAT');

-- CreateEnum
CREATE TYPE "DrawingKind" AS ENUM ('THIET_KE', 'DIEU_CHINH', 'HOAN_CONG');

-- CreateEnum
CREATE TYPE "DrawingRevisionStatus" AS ENUM ('NHAP', 'DA_DUYET', 'HUY');

-- AlterTable
ALTER TABLE "Material" ADD COLUMN "conformityRequired" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MaterialDossier" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "materialId" UUID NOT NULL,
    "lotNumber" TEXT NOT NULL,
    "supplierId" UUID,
    "supplierName" TEXT,
    "manufacturer" TEXT,
    "quantity" DECIMAL(20,4),
    "receivedDate" DATE,
    "stockVoucherId" UUID,
    "acceptanceRecordIds" UUID[],
    "wbsNodeId" UUID,
    "testResult" "MaterialTestResult",
    "testNote" TEXT,
    "note" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialDossier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Drawing" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "discipline" TEXT,
    "wbsNodeId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Drawing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DrawingRevision" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "drawingId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "DrawingKind" NOT NULL,
    "status" "DrawingRevisionStatus" NOT NULL DEFAULT 'NHAP',
    "changeNote" TEXT,
    "approverName" TEXT,
    "approvalRef" TEXT,
    "approvedDate" DATE,
    "recordedById" UUID,
    "recordedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DrawingRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialDossier_projectId_materialId_idx" ON "MaterialDossier"("projectId", "materialId");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialDossier_projectId_seq_key" ON "MaterialDossier"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "Drawing_projectId_number_key" ON "Drawing"("projectId", "number");

-- CreateIndex
CREATE INDEX "DrawingRevision_projectId_status_idx" ON "DrawingRevision"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DrawingRevision_drawingId_seq_key" ON "DrawingRevision"("drawingId", "seq");

-- AddForeignKey
ALTER TABLE "DrawingRevision" ADD CONSTRAINT "DrawingRevision_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
