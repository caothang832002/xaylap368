-- M12-10 (docs/58 mục A.3, A.4.3): lịch sử chỉnh ngày kế hoạch của công việc tiến độ (kéo thả, sửa form, nhập tệp) — chỉ thêm.

-- CreateEnum
CREATE TYPE "ScheduleTaskChangeKind" AS ENUM ('KEO_THA', 'SUA_FORM', 'NHAP_TEP');

-- CreateTable
CREATE TABLE "ScheduleTaskChange" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "taskKey" UUID NOT NULL,
    "taskName" TEXT NOT NULL,
    "kind" "ScheduleTaskChangeKind" NOT NULL,
    "startBefore" DATE NOT NULL,
    "endBefore" DATE NOT NULL,
    "startAfter" DATE NOT NULL,
    "endAfter" DATE NOT NULL,
    "reason" TEXT,
    "warnings" JSONB NOT NULL,
    "changedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleTaskChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScheduleTaskChange_scheduleId_createdAt_idx" ON "ScheduleTaskChange"("scheduleId", "createdAt");

-- CreateIndex
CREATE INDEX "ScheduleTaskChange_projectId_idx" ON "ScheduleTaskChange"("projectId");

-- AddForeignKey
ALTER TABLE "ScheduleTaskChange" ADD CONSTRAINT "ScheduleTaskChange_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Lịch sử chỉnh không sửa được, không xóa trắng được. Chỉ mất khi xóa cả bản tiến độ nháp (xóa theo dây chuyền).
CREATE FUNCTION "schedule_task_change_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Lịch sử chỉnh tiến độ chỉ được thêm, không sửa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ScheduleTaskChange_khong_sua" BEFORE UPDATE ON "ScheduleTaskChange"
FOR EACH ROW EXECUTE FUNCTION "schedule_task_change_chi_them"();

CREATE TRIGGER "ScheduleTaskChange_khong_xoa_trang" BEFORE TRUNCATE ON "ScheduleTaskChange"
FOR EACH STATEMENT EXECUTE FUNCTION "schedule_task_change_chi_them"();
