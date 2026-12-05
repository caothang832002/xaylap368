-- M30-6 (docs/63 mục 3.3, 4.5, 4.10; PL-17): chuyển giao hàng loạt. Lô và dòng chỉ thêm (trigger chặn sửa, xóa).
-- Bảng không có projectId: bộ điều khiển src/work/work-transfer.controller.ts lọc theo người.

CREATE TYPE "WorkTaskTransferReason" AS ENUM ('NGHI_PHEP', 'NGHI_VIEC', 'DIEU_DONG', 'KHAC');
CREATE TYPE "WorkTaskTransferResult" AS ENUM ('DA_CHUYEN', 'BO_QUA');
CREATE TYPE "WorkTaskTransferLineKind" AS ENUM ('THUC_HIEN', 'PHOI_HOP', 'THEO_DOI', 'MAU_DINH_KY');

CREATE TABLE "WorkTaskTransferBatch" (
    "id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "sourceUserId" UUID NOT NULL,
    "reason" "WorkTaskTransferReason" NOT NULL,
    "note" TEXT,
    "temporary" BOOLEAN NOT NULL DEFAULT false,
    "returnOn" DATE,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaveRequestId" UUID,
    "employeeId" UUID,
    "revertsBatchId" UUID,

    CONSTRAINT "WorkTaskTransferBatch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkTaskTransferBatch_temporary_check" CHECK (("temporary" AND "returnOn" IS NOT NULL) OR (NOT "temporary" AND "returnOn" IS NULL))
);

CREATE TABLE "WorkTaskTransferLine" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "kind" "WorkTaskTransferLineKind" NOT NULL,
    "taskId" UUID,
    "recurringTaskId" UUID,
    "fromUserId" UUID NOT NULL,
    "toUserId" UUID NOT NULL,
    "result" "WorkTaskTransferResult" NOT NULL,
    "skipReason" TEXT,
    "eventId" UUID,
    "statusAfter" "WorkTaskStatus",

    CONSTRAINT "WorkTaskTransferLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkTaskTransferLine_target_check" CHECK (
        ("kind" = 'MAU_DINH_KY' AND "recurringTaskId" IS NOT NULL AND "taskId" IS NULL)
        OR ("kind" <> 'MAU_DINH_KY' AND "taskId" IS NOT NULL AND "recurringTaskId" IS NULL)
    ),
    CONSTRAINT "WorkTaskTransferLine_skip_check" CHECK (("result" = 'BO_QUA') = ("skipReason" IS NOT NULL)),
    CONSTRAINT "WorkTaskTransferLine_people_check" CHECK ("fromUserId" <> "toUserId")
);

CREATE UNIQUE INDEX "WorkTaskTransferBatch_seq_key" ON "WorkTaskTransferBatch"("seq");
CREATE UNIQUE INDEX "WorkTaskTransferBatch_number_key" ON "WorkTaskTransferBatch"("number");
CREATE INDEX "WorkTaskTransferBatch_sourceUserId_createdAt_idx" ON "WorkTaskTransferBatch"("sourceUserId", "createdAt");
CREATE INDEX "WorkTaskTransferBatch_actorId_createdAt_idx" ON "WorkTaskTransferBatch"("actorId", "createdAt");
CREATE INDEX "WorkTaskTransferBatch_revertsBatchId_idx" ON "WorkTaskTransferBatch"("revertsBatchId");
CREATE INDEX "WorkTaskTransferBatch_temporary_returnOn_idx" ON "WorkTaskTransferBatch"("temporary", "returnOn");
CREATE INDEX "WorkTaskTransferLine_batchId_idx" ON "WorkTaskTransferLine"("batchId");
CREATE INDEX "WorkTaskTransferLine_taskId_idx" ON "WorkTaskTransferLine"("taskId");
CREATE INDEX "WorkTaskTransferLine_recurringTaskId_idx" ON "WorkTaskTransferLine"("recurringTaskId");

ALTER TABLE "WorkTaskTransferBatch" ADD CONSTRAINT "WorkTaskTransferBatch_sourceUserId_fkey" FOREIGN KEY ("sourceUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferBatch" ADD CONSTRAINT "WorkTaskTransferBatch_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferBatch" ADD CONSTRAINT "WorkTaskTransferBatch_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "LeaveRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferBatch" ADD CONSTRAINT "WorkTaskTransferBatch_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferBatch" ADD CONSTRAINT "WorkTaskTransferBatch_revertsBatchId_fkey" FOREIGN KEY ("revertsBatchId") REFERENCES "WorkTaskTransferBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "WorkTaskTransferBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_recurringTaskId_fkey" FOREIGN KEY ("recurringTaskId") REFERENCES "RecurringTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskTransferLine" ADD CONSTRAINT "WorkTaskTransferLine_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "WorkTaskEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Lô không sửa, không xóa (docs/63 mục 3.3, 4.5).
CREATE FUNCTION "work_task_transfer_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Lô chuyển giao việc chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkTaskTransferBatch_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskTransferBatch"
FOR EACH ROW EXECUTE FUNCTION "work_task_transfer_chi_them"();
CREATE TRIGGER "WorkTaskTransferBatch_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskTransferBatch"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_transfer_chi_them"();
CREATE TRIGGER "WorkTaskTransferLine_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskTransferLine"
FOR EACH ROW EXECUTE FUNCTION "work_task_transfer_chi_them"();
CREATE TRIGGER "WorkTaskTransferLine_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskTransferLine"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_transfer_chi_them"();
