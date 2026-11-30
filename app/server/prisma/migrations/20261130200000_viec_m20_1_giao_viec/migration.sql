-- Việc M20-1 (docs/53 mục 3.1, 4.1–4.3, 4.8, 5): giao việc.
-- Hồ sơ nhân viên tối thiểu (đơn vị, quản lý, tài khoản) vì M19-1 chưa làm — cùng bảng Employee, không tạo hồ sơ thứ hai.
-- Sự kiện và đánh giá chỉ thêm (trigger). Việc có projectId tùy chọn và miễn lớp lọc phạm vi (SCOPE_EXEMPT_MODELS).

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('THU_VIEC', 'CHINH_THUC', 'TAM_NGHI', 'DA_NGHI');

-- CreateTable
CREATE TABLE "Employee" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "orgUnitId" UUID NOT NULL,
    "managerId" UUID,
    "userId" UUID,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'CHINH_THUC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Employee_code_key" ON "Employee"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_userId_key" ON "Employee"("userId");

-- CreateIndex
CREATE INDEX "Employee_orgUnitId_idx" ON "Employee"("orgUnitId");

-- CreateIndex
CREATE INDEX "Employee_managerId_idx" ON "Employee"("managerId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "OrgUnit" ADD COLUMN "headEmployeeId" UUID;

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_headEmployeeId_fkey" FOREIGN KEY ("headEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "WorkTaskPriority" AS ENUM ('THAP', 'BINH_THUONG', 'CAO', 'KHAN');

-- CreateEnum
CREATE TYPE "WorkTaskStatus" AS ENUM ('CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'HOAN_THANH', 'TU_CHOI_NHAN', 'TAM_DUNG', 'HUY');

-- CreateEnum
CREATE TYPE "WorkTaskSource" AS ENUM ('TAY', 'DINH_KY', 'BAO_CAO', 'DOI_TUONG');

-- CreateEnum
CREATE TYPE "WorkTaskProgressMode" AS ENUM ('NHAP_TAY', 'THEO_VIEC_CON', 'THEO_DANH_MUC');

-- CreateEnum
CREATE TYPE "WorkTaskMemberRole" AS ENUM ('PHOI_HOP', 'THEO_DOI');

-- CreateEnum
CREATE TYPE "WorkTaskEventKind" AS ENUM ('GIAO', 'NHAN', 'TU_CHOI', 'CAP_NHAT', 'XIN_GIA_HAN', 'DUYET_GIA_HAN', 'KHONG_DUYET_GIA_HAN', 'BAO_XONG', 'DUYET_KET_QUA', 'TRA_LAI', 'CHUYEN_NGUOI', 'TAM_DUNG', 'TIEP_TUC', 'HUY', 'BINH_LUAN', 'SUA_THONG_TIN', 'TU_HOAN_THANH');

-- CreateEnum
CREATE TYPE "WorkTaskExtensionStatus" AS ENUM ('CHO_DUYET', 'DA_DUYET', 'KHONG_DUYET');

-- CreateTable
CREATE TABLE "WorkTask" (
    "id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assignerId" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "parentId" UUID,
    "priority" "WorkTaskPriority" NOT NULL DEFAULT 'BINH_THUONG',
    "startDate" DATE,
    "originalDueAt" TIMESTAMP(3) NOT NULL,
    "effectiveDueAt" TIMESTAMP(3) NOT NULL,
    "dueDateOnly" BOOLEAN NOT NULL DEFAULT true,
    "needsResultApproval" BOOLEAN NOT NULL,
    "private" BOOLEAN NOT NULL DEFAULT false,
    "status" "WorkTaskStatus" NOT NULL,
    "progressMode" "WorkTaskProgressMode" NOT NULL DEFAULT 'NHAP_TAY',
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "acceptedAt" TIMESTAMP(3),
    "reportedDoneAt" TIMESTAMP(3),
    "approvedReportAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "autoCompleted" BOOLEAN NOT NULL DEFAULT false,
    "recurringTaskId" UUID,
    "source" "WorkTaskSource" NOT NULL DEFAULT 'TAY',
    "reviewerId" UUID,
    "extensionCount" INTEGER NOT NULL DEFAULT 0,
    "returnCount" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "statusBeforePause" "WorkTaskStatus",
    "resultText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskMember" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "WorkTaskMemberRole" NOT NULL,

    CONSTRAINT "WorkTaskMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskCheckItem" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneById" UUID,
    "doneAt" TIMESTAMP(3),
    "skipReason" TEXT,

    CONSTRAINT "WorkTaskCheckItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskLink" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "objectType" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "WorkTaskLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskEvent" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "kind" "WorkTaskEventKind" NOT NULL,
    "actorId" UUID,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "content" TEXT,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "WorkTaskEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskReview" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "quality" INTEGER NOT NULL,
    "lateDays" INTEGER NOT NULL,
    "extensionCount" INTEGER NOT NULL,
    "returnCount" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkTaskReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskExtension" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "requestedDueAt" TIMESTAMP(3) NOT NULL,
    "requestedDateOnly" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT NOT NULL,
    "status" "WorkTaskExtensionStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "requestedById" UUID NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "WorkTaskExtension_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkTask_seq_key" ON "WorkTask"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "WorkTask_number_key" ON "WorkTask"("number");

-- CreateIndex
CREATE INDEX "WorkTask_assigneeId_status_idx" ON "WorkTask"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "WorkTask_assignerId_idx" ON "WorkTask"("assignerId");

-- CreateIndex
CREATE INDEX "WorkTask_projectId_idx" ON "WorkTask"("projectId");

-- CreateIndex
CREATE INDEX "WorkTask_parentId_idx" ON "WorkTask"("parentId");

-- CreateIndex
CREATE INDEX "WorkTask_orgUnitId_idx" ON "WorkTask"("orgUnitId");

-- CreateIndex
CREATE INDEX "WorkTask_status_idx" ON "WorkTask"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkTaskMember_taskId_userId_role_key" ON "WorkTaskMember"("taskId", "userId", "role");

-- CreateIndex
CREATE INDEX "WorkTaskMember_userId_idx" ON "WorkTaskMember"("userId");

-- CreateIndex
CREATE INDEX "WorkTaskCheckItem_taskId_idx" ON "WorkTaskCheckItem"("taskId");

-- CreateIndex
CREATE INDEX "WorkTaskLink_taskId_idx" ON "WorkTaskLink"("taskId");

-- CreateIndex
CREATE INDEX "WorkTaskLink_objectType_objectId_idx" ON "WorkTaskLink"("objectType", "objectId");

-- CreateIndex
CREATE INDEX "WorkTaskEvent_taskId_at_idx" ON "WorkTaskEvent"("taskId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "WorkTaskReview_taskId_key" ON "WorkTaskReview"("taskId");

-- CreateIndex
CREATE INDEX "WorkTaskExtension_taskId_status_idx" ON "WorkTaskExtension"("taskId", "status");

-- Một việc chỉ một đề nghị gia hạn đang chờ.
CREATE UNIQUE INDEX "WorkTaskExtension_taskId_pending_key" ON "WorkTaskExtension"("taskId") WHERE "status" = 'CHO_DUYET';

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_assignerId_fkey" FOREIGN KEY ("assignerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskMember" ADD CONSTRAINT "WorkTaskMember_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskMember" ADD CONSTRAINT "WorkTaskMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskCheckItem" ADD CONSTRAINT "WorkTaskCheckItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskCheckItem" ADD CONSTRAINT "WorkTaskCheckItem_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskLink" ADD CONSTRAINT "WorkTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskEvent" ADD CONSTRAINT "WorkTaskEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskEvent" ADD CONSTRAINT "WorkTaskEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskReview" ADD CONSTRAINT "WorkTaskReview_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskReview" ADD CONSTRAINT "WorkTaskReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskExtension" ADD CONSTRAINT "WorkTaskExtension_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskExtension" ADD CONSTRAINT "WorkTaskExtension_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskExtension" ADD CONSTRAINT "WorkTaskExtension_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_progress_check" CHECK ("progressPercent" BETWEEN 0 AND 100);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_counts_check" CHECK ("extensionCount" >= 0 AND "returnCount" >= 0 AND "seq" > 0);
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_reviewer_check" CHECK ("reviewerId" IS NULL OR "reviewerId" <> "assigneeId");
ALTER TABLE "WorkTaskReview" ADD CONSTRAINT "WorkTaskReview_quality_check" CHECK ("quality" BETWEEN 1 AND 5);
ALTER TABLE "WorkTaskReview" ADD CONSTRAINT "WorkTaskReview_counts_check" CHECK ("extensionCount" >= 0 AND "returnCount" >= 0);

-- Sự kiện và đánh giá không sửa, không xóa được (docs/53 mục 3.1, 4.2).
CREATE FUNCTION "work_task_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sự kiện và đánh giá việc chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkTaskEvent_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskEvent"
FOR EACH ROW EXECUTE FUNCTION "work_task_chi_them"();

CREATE TRIGGER "WorkTaskEvent_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskEvent"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_chi_them"();

CREATE TRIGGER "WorkTaskReview_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "WorkTaskReview"
FOR EACH ROW EXECUTE FUNCTION "work_task_chi_them"();

CREATE TRIGGER "WorkTaskReview_khong_xoa_trang" BEFORE TRUNCATE ON "WorkTaskReview"
FOR EACH STATEMENT EXECUTE FUNCTION "work_task_chi_them"();
