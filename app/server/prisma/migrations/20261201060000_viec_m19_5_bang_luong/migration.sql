-- M19-5 (docs/52 mục 3.5, 4.6): bảng lương — thành phần lương, kỳ lương, dòng lương, giá trị thành phần, tạm ứng lương.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- CreateEnum
CREATE TYPE "PayComponentKind" AS ENUM ('THU_NHAP', 'KHAU_TRU', 'DONG_GOP_CONG_TY');

-- CreateEnum
CREATE TYPE "PayCalcMethod" AS ENUM ('CO_DINH_THEO_HD', 'THEO_CONG', 'THEO_GIO', 'NHAP_TAY', 'NHAP_TEP', 'CONG_THUC_NOI_BO', 'THEO_QUY_TAC_PHAP_LY');

-- CreateEnum
CREATE TYPE "PayItemSource" AS ENUM ('TINH', 'NHAP_TAY', 'GOI_Y_CHUA_XAC_NHAN', 'NHAP_TEP');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_CHOT', 'DA_CHI');

-- CreateEnum
CREATE TYPE "SalaryAdvanceStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'DA_TRU', 'HUY');

-- CreateTable
CREATE TABLE "PayComponent" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PayComponentKind" NOT NULL,
    "method" "PayCalcMethod" NOT NULL,
    "contractItem" TEXT,
    "amount" BIGINT,
    "hourKind" TEXT,
    "expression" TEXT,
    "legalRuleCode" TEXT,
    "legalPart" TEXT,
    "taxable" BOOLEAN NOT NULL DEFAULT false,
    "insurable" BOOLEAN NOT NULL DEFAULT false,
    "seq" INTEGER NOT NULL,
    "roundingMode" "RoundingMode" NOT NULL DEFAULT 'HALF_UP',
    "roundingUnit" BIGINT NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollPeriod" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "orgUnitId" UUID,
    "status" "PayrollStatus" NOT NULL DEFAULT 'NHAP',
    "attendanceRefs" JSONB NOT NULL DEFAULT '[]',
    "standardBp" INTEGER NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "unclosedById" UUID,
    "unclosedAt" TIMESTAMP(3),
    "uncloseReason" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollLine" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "contracts" JSONB NOT NULL,
    "work" JSONB NOT NULL,
    "payBp" INTEGER NOT NULL,
    "standardBp" INTEGER NOT NULL,
    "grossIncome" BIGINT NOT NULL DEFAULT 0,
    "totalDeduction" BIGINT NOT NULL DEFAULT 0,
    "advanceDeduction" BIGINT NOT NULL DEFAULT 0,
    "netPay" BIGINT NOT NULL DEFAULT 0,
    "employerContribution" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollLineItem" (
    "id" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "componentId" UUID NOT NULL,
    "amount" BIGINT,
    "source" "PayItemSource" NOT NULL DEFAULT 'TINH',
    "suggestedAmount" BIGINT,
    "ruleCode" TEXT,
    "ruleVersion" INTEGER,
    "editedById" UUID,
    "editedAt" TIMESTAMP(3),
    "editReason" TEXT,

    CONSTRAINT "PayrollLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAdvance" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SalaryAdvanceStatus" NOT NULL DEFAULT 'NHAP',
    "deductMonth" DATE NOT NULL,
    "deductedPeriodId" UUID,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalaryAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayComponent_code_key" ON "PayComponent"("code");

-- CreateIndex
CREATE INDEX "PayComponent_seq_idx" ON "PayComponent"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_month_scopeKey_key" ON "PayrollPeriod"("month", "scopeKey");

-- CreateIndex
CREATE INDEX "PayrollPeriod_status_idx" ON "PayrollPeriod"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollLine_periodId_employeeId_key" ON "PayrollLine"("periodId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollLine_employeeId_idx" ON "PayrollLine"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollLineItem_lineId_componentId_key" ON "PayrollLineItem"("lineId", "componentId");

-- CreateIndex
CREATE INDEX "PayrollLineItem_componentId_idx" ON "PayrollLineItem"("componentId");

-- CreateIndex
CREATE INDEX "SalaryAdvance_employeeId_deductMonth_idx" ON "SalaryAdvance"("employeeId", "deductMonth");

-- CreateIndex
CREATE INDEX "SalaryAdvance_status_idx" ON "SalaryAdvance"("status");

-- CreateIndex
CREATE INDEX "SalaryAdvance_deductedPeriodId_idx" ON "SalaryAdvance"("deductedPeriodId");

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLineItem" ADD CONSTRAINT "PayrollLineItem_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "PayrollLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLineItem" ADD CONSTRAINT "PayrollLineItem_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "PayComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
