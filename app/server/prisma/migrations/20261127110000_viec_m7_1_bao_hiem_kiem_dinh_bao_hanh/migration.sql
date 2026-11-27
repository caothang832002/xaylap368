-- Việc M7-1 (docs/46 mục M7): bảo hiểm (PL-12), kiểm định thiết bị (PL-11), bảo hành (PL-19), tồn tại nghiệm thu đã sửa.

-- CreateEnum
CREATE TYPE "InsuranceObligor" AS ENUM ('CHU_DAU_TU', 'NHA_THAU', 'NHA_THAU_PHU', 'TU_VAN', 'KHAC');

-- CreateEnum
CREATE TYPE "InsuranceStatus" AS ENUM ('HIEU_LUC', 'DA_KET_THUC', 'HUY');

-- CreateEnum
CREATE TYPE "EquipmentStatus" AS ENUM ('DANG_DUNG', 'NGUNG_DUNG');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('DAT', 'KHONG_DAT');

-- CreateEnum
CREATE TYPE "WarrantyStatus" AS ENUM ('DANG_BAO_HANH', 'DA_XAC_NHAN_HOAN_THANH', 'HUY');

-- CreateEnum
CREATE TYPE "WarrantyClaimStatus" AS ENUM ('MO', 'DA_SUA', 'HUY');

-- AlterTable
ALTER TABLE "AcceptanceRecord" ADD COLUMN     "defectsFixedAt" TIMESTAMP(3),
ADD COLUMN     "defectsFixedById" UUID,
ADD COLUMN     "defectsFixNote" TEXT;

-- CreateTable
CREATE TABLE "InsurancePolicy" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID,
    "kindCode" TEXT NOT NULL,
    "kindName" TEXT NOT NULL,
    "obligor" "InsuranceObligor" NOT NULL,
    "obligorName" TEXT NOT NULL,
    "insurerName" TEXT NOT NULL,
    "policyNumber" TEXT NOT NULL,
    "insuredAmount" BIGINT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "InsuranceStatus" NOT NULL DEFAULT 'HIEU_LUC',
    "closeReason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InsurancePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT,
    "ownerName" TEXT,
    "requiresInspection" BOOLEAN NOT NULL DEFAULT true,
    "status" "EquipmentStatus" NOT NULL DEFAULT 'DANG_DUNG',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentInspection" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "equipmentId" UUID NOT NULL,
    "inspectionType" TEXT NOT NULL,
    "certificateNumber" TEXT NOT NULL,
    "inspectorName" TEXT NOT NULL,
    "inspectedDate" DATE NOT NULL,
    "expiryDate" DATE NOT NULL,
    "result" "InspectionResult" NOT NULL DEFAULT 'DAT',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warranty" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "WarrantyStatus" NOT NULL DEFAULT 'DANG_BAO_HANH',
    "completionDocument" TEXT,
    "completionDate" DATE,
    "completedById" UUID,
    "completedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warranty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WarrantyClaim" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "warrantyId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "location" TEXT,
    "reportedDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "WarrantyClaimStatus" NOT NULL DEFAULT 'MO',
    "fixNote" TEXT,
    "fixedDate" DATE,
    "fixedById" UUID,
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarrantyClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InsurancePolicy_projectId_endDate_idx" ON "InsurancePolicy"("projectId", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "Equipment_projectId_code_key" ON "Equipment"("projectId", "code");

-- CreateIndex
CREATE INDEX "EquipmentInspection_projectId_expiryDate_idx" ON "EquipmentInspection"("projectId", "expiryDate");

-- CreateIndex
CREATE INDEX "EquipmentInspection_equipmentId_idx" ON "EquipmentInspection"("equipmentId");

-- CreateIndex
CREATE INDEX "Warranty_projectId_endDate_idx" ON "Warranty"("projectId", "endDate");

-- CreateIndex
CREATE INDEX "Warranty_contractId_idx" ON "Warranty"("contractId");

-- CreateIndex
CREATE INDEX "WarrantyClaim_projectId_status_idx" ON "WarrantyClaim"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WarrantyClaim_warrantyId_seq_key" ON "WarrantyClaim"("warrantyId", "seq");

-- AddForeignKey
ALTER TABLE "EquipmentInspection" ADD CONSTRAINT "EquipmentInspection_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_warrantyId_fkey" FOREIGN KEY ("warrantyId") REFERENCES "Warranty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
