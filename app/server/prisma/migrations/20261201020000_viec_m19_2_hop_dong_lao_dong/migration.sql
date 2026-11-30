-- M19-2 (docs/52 mục 3.2, 4.2; PL-57, PL-61 — CHUA-DOI-CHIEU): hợp đồng lao động và phụ lục.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- CreateEnum
CREATE TYPE "LaborContractStatus" AS ENUM ('NHAP', 'HIEU_LUC', 'HET_HAN', 'CHAM_DUT');

-- CreateEnum
CREATE TYPE "SalaryUnit" AS ENUM ('THANG', 'NGAY', 'GIO');

-- CreateEnum
CREATE TYPE "LaborAmendmentStatus" AS ENUM ('NHAP', 'HIEU_LUC');

-- CreateTable
CREATE TABLE "LaborContract" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "contractType" TEXT NOT NULL,
    "signDate" DATE,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "probation" BOOLEAN NOT NULL DEFAULT false,
    "probationFrom" DATE,
    "probationTo" DATE,
    "jobTitleId" UUID,
    "orgUnitId" UUID,
    "workplaceText" TEXT,
    "workplaceProjectId" UUID,
    "salaryAmount" BIGINT NOT NULL,
    "salaryUnit" "SalaryUnit" NOT NULL DEFAULT 'THANG',
    "allowances" JSONB NOT NULL DEFAULT '[]',
    "insuranceSalary" BIGINT,
    "status" "LaborContractStatus" NOT NULL DEFAULT 'NHAP',
    "terminatedOn" DATE,
    "terminationReason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "activatedById" UUID,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaborContract_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LaborContract_salary_check" CHECK ("salaryAmount" >= 0 AND ("insuranceSalary" IS NULL OR "insuranceSalary" >= 0)),
    CONSTRAINT "LaborContract_dates_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom"),
    CONSTRAINT "LaborContract_probation_check" CHECK ("probationFrom" IS NULL OR "probationTo" IS NULL OR "probationTo" >= "probationFrom")
);

-- CreateTable
CREATE TABLE "LaborContractAmendment" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "signDate" DATE,
    "effectiveFrom" DATE NOT NULL,
    "changes" JSONB NOT NULL,
    "status" "LaborAmendmentStatus" NOT NULL DEFAULT 'NHAP',
    "note" TEXT,
    "createdById" UUID,
    "activatedById" UUID,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaborContractAmendment_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "EmployeeFile" ADD COLUMN "laborContractId" UUID,
ADD COLUMN "laborAmendmentId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "LaborContract_employeeId_number_key" ON "LaborContract"("employeeId", "number");

-- CreateIndex
CREATE INDEX "LaborContract_status_effectiveTo_idx" ON "LaborContract"("status", "effectiveTo");

-- CreateIndex
CREATE UNIQUE INDEX "LaborContractAmendment_contractId_number_key" ON "LaborContractAmendment"("contractId", "number");

-- CreateIndex
CREATE INDEX "LaborContractAmendment_contractId_idx" ON "LaborContractAmendment"("contractId");

-- CreateIndex
CREATE INDEX "EmployeeFile_laborContractId_idx" ON "EmployeeFile"("laborContractId");

-- AddForeignKey
ALTER TABLE "LaborContract" ADD CONSTRAINT "LaborContract_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaborContractAmendment" ADD CONSTRAINT "LaborContractAmendment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "LaborContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeFile" ADD CONSTRAINT "EmployeeFile_laborContractId_fkey" FOREIGN KEY ("laborContractId") REFERENCES "LaborContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeFile" ADD CONSTRAINT "EmployeeFile_laborAmendmentId_fkey" FOREIGN KEY ("laborAmendmentId") REFERENCES "LaborContractAmendment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
