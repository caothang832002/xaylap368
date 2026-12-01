-- M30-3 (docs/63 mục 3.1, 3.2, 4.2, 4.3): năm cách tính tiến độ, báo cáo và lần chấm chỉ thêm.
-- Giá trị enum mới không dùng trong cùng migration này.
-- Bảng tiến độ không có projectId: lọc theo việc (WorkTask đã miễn phạm vi).

ALTER TYPE "WorkTaskProgressMode" ADD VALUE 'TU_NHAP';
ALTER TYPE "WorkTaskProgressMode" ADD VALUE 'KHOI_LUONG';
ALTER TYPE "WorkTaskProgressMode" ADD VALUE 'DANH_MUC_KIEM';
ALTER TYPE "WorkTaskProgressMode" ADD VALUE 'VIEC_CON_TY_TRONG';
ALTER TYPE "WorkTaskProgressMode" ADD VALUE 'THOI_GIAN';

ALTER TABLE "WorkTask" ADD COLUMN "plannedQty" DECIMAL(20,4);
ALTER TABLE "WorkTask" ADD COLUMN "qtyUnit" TEXT;
ALTER TABLE "WorkTask" ADD COLUMN "weightInParent" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "WorkTask" ADD COLUMN "reportedPercentBp" INTEGER;
ALTER TABLE "WorkTask" ADD COLUMN "reportedAt" TIMESTAMP(3);
ALTER TABLE "WorkTask" ADD COLUMN "reportedExpectedOn" DATE;
ALTER TABLE "WorkTask" ADD COLUMN "reportedDoneQty" DECIMAL(20,4);
ALTER TABLE "WorkTask" ADD COLUMN "assessedPercentBp" INTEGER;
ALTER TABLE "WorkTask" ADD COLUMN "assessedAt" TIMESTAMP(3);
ALTER TABLE "WorkTask" ADD COLUMN "assessedExpectedOn" DATE;

ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_weight_check" CHECK ("weightInParent" >= 1);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_planned_qty_check" CHECK ("plannedQty" IS NULL OR "plannedQty" > 0);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_done_qty_check" CHECK ("reportedDoneQty" IS NULL OR "reportedDoneQty" >= 0);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_reported_bp_check" CHECK ("reportedPercentBp" IS NULL OR "reportedPercentBp" BETWEEN 0 AND 10000);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_assessed_bp_check" CHECK ("assessedPercentBp" IS NULL OR "assessedPercentBp" BETWEEN 0 AND 10000);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_qty_unit_check" CHECK ("qtyUnit" IS NULL OR char_length("qtyUnit") BETWEEN 1 AND 40);

ALTER TABLE "WorkTaskCheckItem" ADD COLUMN "weight" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "WorkTaskCheckItem" ADD COLUMN "skipped" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WorkTaskCheckItem" ADD CONSTRAINT "WorkTaskCheckItem_weight_check" CHECK ("weight" >= 1);

CREATE TABLE "WorkTaskProgressReport" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "reportedById" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "progressMode" "WorkTaskProgressMode" NOT NULL,
    "percentBp" INTEGER NOT NULL,
    "doneQty" DECIMAL(20,4),
    "expectedOn" DATE,
    "note" TEXT,

    CONSTRAINT "WorkTaskProgressReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkTaskProgressReport_percent_check" CHECK ("percentBp" BETWEEN 0 AND 10000),
    CONSTRAINT "WorkTaskProgressReport_qty_check" CHECK ("doneQty" IS NULL OR "doneQty" >= 0)
);

CREATE TABLE "WorkTaskProgressAssessment" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "reportId" UUID,
    "assessedById" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "percentBp" INTEGER NOT NULL,
    "expectedOn" DATE,
    "comment" TEXT,

    CONSTRAINT "WorkTaskProgressAssessment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkTaskProgressAssessment_percent_check" CHECK ("percentBp" BETWEEN 0 AND 10000)
);

CREATE INDEX "WorkTaskProgressReport_taskId_at_idx" ON "WorkTaskProgressReport"("taskId", "at");
CREATE INDEX "WorkTaskProgressAssessment_taskId_at_idx" ON "WorkTaskProgressAssessment"("taskId", "at");
CREATE INDEX "WorkTaskProgressAssessment_reportId_idx" ON "WorkTaskProgressAssessment"("reportId");

ALTER TABLE "WorkTaskProgressReport" ADD CONSTRAINT "WorkTaskProgressReport_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskProgressReport" ADD CONSTRAINT "WorkTaskProgressReport_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkTaskProgressAssessment" ADD CONSTRAINT "WorkTaskProgressAssessment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskProgressAssessment" ADD CONSTRAINT "WorkTaskProgressAssessment_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "WorkTaskProgressReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskProgressAssessment" ADD CONSTRAINT "WorkTaskProgressAssessment_assessedById_fkey" FOREIGN KEY ("assessedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Báo cáo và lần chấm không sửa, không xóa (docs/63 mục 3.2).
CREATE FUNCTION "work_task_tien_do_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Báo cáo tiến độ và lần chấm lại chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkTaskProgressReport_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskProgressReport"
FOR EACH ROW EXECUTE FUNCTION "work_task_tien_do_chi_them"();

CREATE TRIGGER "WorkTaskProgressReport_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskProgressReport"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_tien_do_chi_them"();

CREATE TRIGGER "WorkTaskProgressAssessment_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskProgressAssessment"
FOR EACH ROW EXECUTE FUNCTION "work_task_tien_do_chi_them"();

CREATE TRIGGER "WorkTaskProgressAssessment_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskProgressAssessment"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_tien_do_chi_them"();
