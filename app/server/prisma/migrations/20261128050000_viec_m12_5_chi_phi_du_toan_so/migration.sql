-- Việc M12-5 (docs/48 mục 3.2, 4.7): khoản mục chi phí, dự toán nội bộ có phiên bản, sổ chi phí chỉ thêm.

-- CreateEnum
CREATE TYPE "CostBudgetStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'HUY');

-- CreateEnum
CREATE TYPE "CostEntrySource" AS ENUM ('KHO_XUAT', 'THAU_PHU', 'HOA_DON_NCC', 'NHAP_TAY');

-- CreateTable
CREATE TABLE "CostCode" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostBudget" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "CostBudgetStatus" NOT NULL DEFAULT 'NHAP',
    "effectiveDate" DATE NOT NULL,
    "reason" TEXT,
    "basisChangeId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostBudgetLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "budgetId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "costCodeId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "boqLineKey" UUID,
    "quantity" DECIMAL(20,4),
    "internalUnitPrice" BIGINT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CostBudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "entryDate" DATE NOT NULL,
    "wbsNodeId" UUID,
    "costCodeId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "source" "CostEntrySource" NOT NULL,
    "sourceId" TEXT,
    "reference" TEXT,
    "description" TEXT NOT NULL,
    "reversesId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CostCode_code_key" ON "CostCode"("code");

-- CreateIndex
CREATE INDEX "CostCode_parentId_sortOrder_idx" ON "CostCode"("parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "CostBudget_projectId_status_effectiveDate_idx" ON "CostBudget"("projectId", "status", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "CostBudget_projectId_version_key" ON "CostBudget"("projectId", "version");

-- CreateIndex
CREATE INDEX "CostBudgetLine_projectId_idx" ON "CostBudgetLine"("projectId");

-- CreateIndex
CREATE INDEX "CostBudgetLine_budgetId_sortOrder_idx" ON "CostBudgetLine"("budgetId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CostEntry_reversesId_key" ON "CostEntry"("reversesId");

-- CreateIndex
CREATE INDEX "CostEntry_projectId_entryDate_idx" ON "CostEntry"("projectId", "entryDate");

-- CreateIndex
CREATE INDEX "CostEntry_projectId_costCodeId_idx" ON "CostEntry"("projectId", "costCodeId");

-- CreateIndex
CREATE INDEX "CostEntry_source_sourceId_idx" ON "CostEntry"("source", "sourceId");

-- AddForeignKey
ALTER TABLE "CostCode" ADD CONSTRAINT "CostCode_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CostCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostBudgetLine" ADD CONSTRAINT "CostBudgetLine_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "CostBudget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sổ chi phí CHỈ THÊM: chặn sửa, xóa ở cơ sở dữ liệu (docs/48 mục 3.2). Ghi sai thì ghi bút toán đảo.
CREATE OR REPLACE FUNCTION "cost_entry_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sổ chi phí chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CostEntry_chi_them" BEFORE UPDATE OR DELETE ON "CostEntry" FOR EACH ROW EXECUTE FUNCTION "cost_entry_chi_them"();

-- Bộ khoản mục mặc định của 368 (docs/48 mục 3.2) — khoản mục quản trị nội bộ, quản trị sửa được; cần 368 xác nhận (mục 9 điểm 4).
INSERT INTO "CostCode" ("id", "code", "name", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid(), 'VL', 'Vật liệu', 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'NC', 'Nhân công', 2, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MTC', 'Máy thi công', 3, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TP', 'Thầu phụ', 4, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CPC', 'Chi phí chung công trường', 5, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TC', 'Tài chính', 6, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'K', 'Khác', 7, CURRENT_TIMESTAMP);
