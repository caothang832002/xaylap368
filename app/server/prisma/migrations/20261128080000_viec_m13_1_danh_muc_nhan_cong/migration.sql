-- Việc M13-1 (docs/49 mục 3.1, 5, 10): danh mục nhân công — tổ đội, công nhân, đơn giá công nội bộ; hai vai trò mới; phiếu xuất kho thêm crewId.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'DOI_TRUONG';
ALTER TYPE "Role" ADD VALUE 'PHONG_THIET_BI';

-- CreateEnum
CREATE TYPE "CrewKind" AS ENUM ('CUA_368', 'THAU_PHU', 'KHOAN');

-- CreateEnum
CREATE TYPE "CrewCostMode" AS ENUM ('THEO_CONG', 'KHONG_GHI');

-- CreateEnum
CREATE TYPE "WorkerKind" AS ENUM ('BIEN_CHE', 'THOI_VU', 'THAU_PHU');

-- AlterTable
ALTER TABLE "StockVoucher" ADD COLUMN     "crewId" UUID;

-- CreateTable
CREATE TABLE "Crew" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CrewKind" NOT NULL,
    "partnerId" UUID,
    "leaderUserId" UUID,
    "costMode" "CrewCostMode" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Crew_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Worker" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "crewId" UUID,
    "trade" TEXT NOT NULL,
    "grade" INTEGER,
    "kind" "WorkerKind" NOT NULL,
    "certificates" JSONB NOT NULL DEFAULT '[]',
    "startDate" DATE,
    "endDate" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "employeeId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaborRate" (
    "id" UUID NOT NULL,
    "trade" TEXT,
    "grade" INTEGER,
    "workerId" UUID,
    "effectiveFrom" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaborRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Crew_code_key" ON "Crew"("code");

-- CreateIndex
CREATE INDEX "Crew_partnerId_idx" ON "Crew"("partnerId");

-- CreateIndex
CREATE INDEX "Crew_leaderUserId_idx" ON "Crew"("leaderUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_code_key" ON "Worker"("code");

-- CreateIndex
CREATE INDEX "Worker_crewId_idx" ON "Worker"("crewId");

-- CreateIndex
CREATE INDEX "Worker_trade_idx" ON "Worker"("trade");

-- CreateIndex
CREATE INDEX "LaborRate_trade_grade_effectiveFrom_idx" ON "LaborRate"("trade", "grade", "effectiveFrom");

-- CreateIndex
CREATE INDEX "LaborRate_workerId_effectiveFrom_idx" ON "LaborRate"("workerId", "effectiveFrom");

-- Đơn giá công: hoặc riêng một công nhân, hoặc theo nghề (bậc tùy chọn); số tiền dương.
ALTER TABLE "LaborRate" ADD CONSTRAINT "LaborRate_target_check" CHECK (("workerId" IS NOT NULL AND "trade" IS NULL AND "grade" IS NULL) OR ("workerId" IS NULL AND "trade" IS NOT NULL));
ALTER TABLE "LaborRate" ADD CONSTRAINT "LaborRate_amount_check" CHECK ("amount" > 0);
