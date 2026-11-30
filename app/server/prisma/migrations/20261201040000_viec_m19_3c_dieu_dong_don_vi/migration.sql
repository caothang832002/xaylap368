-- M19-3c (docs/52 mục 3.3, 4.3): điều động nhân viên về đơn vị (projectId trống, orgUnitId), tệp quyết định điều động và minh chứng công
-- trình đã làm trên bảng tệp hồ sơ nhân viên, lịch sử trạng thái nhân viên chỉ thêm (trừ TAM_NGHI khỏi tổng kinh nghiệm).
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- AlterTable
ALTER TABLE "ResourceAssignment" ALTER COLUMN "projectId" DROP NOT NULL,
ADD COLUMN "orgUnitId" UUID;

-- CreateIndex
CREATE INDEX "ResourceAssignment_orgUnitId_idx" ON "ResourceAssignment"("orgUnitId");

-- Nơi đến: đúng một trong dự án hoặc đơn vị; đơn vị chỉ cho điều động nhân viên (prisma không diễn tả được, viết tay).
ALTER TABLE "ResourceAssignment" ADD CONSTRAINT "ResourceAssignment_destination_check" CHECK (
    ("projectId" IS NOT NULL AND "orgUnitId" IS NULL)
    OR ("projectId" IS NULL AND "orgUnitId" IS NOT NULL AND "kind"::text = 'NHAN_VIEN')
);

-- AlterTable
ALTER TABLE "EmployeeFile" ADD COLUMN "assignmentId" UUID,
ADD COLUMN "projectHistoryId" UUID;

-- CreateIndex
CREATE INDEX "EmployeeFile_assignmentId_idx" ON "EmployeeFile"("assignmentId");

-- CreateIndex
CREATE INDEX "EmployeeFile_projectHistoryId_idx" ON "EmployeeFile"("projectHistoryId");

-- AddForeignKey
ALTER TABLE "EmployeeFile" ADD CONSTRAINT "EmployeeFile_projectHistoryId_fkey" FOREIGN KEY ("projectHistoryId") REFERENCES "EmployeeProjectHistory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "EmployeeStatusHistory" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "status" "EmployeeStatus" NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeStatusHistory_employeeId_effectiveDate_idx" ON "EmployeeStatusHistory"("employeeId", "effectiveDate");

-- AddForeignKey
ALTER TABLE "EmployeeStatusHistory" ADD CONSTRAINT "EmployeeStatusHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Dòng khởi tạo cho hồ sơ đã có (cùng quy tắc với lập hồ sơ mới): thử việc, chính thức — từ ngày vào (chưa có ngày vào thì không ghi);
-- đã nghỉ — từ ngày nghỉ (không có thì ngày sửa hồ sơ gần nhất); tạm nghỉ — từ ngày sửa hồ sơ gần nhất (không biết ngày bắt đầu tạm nghỉ
-- thật — phiên tự động quyết; phòng nhân sự không sửa được dòng này, chỉ ghi thêm dòng mới).
INSERT INTO "EmployeeStatusHistory" ("id", "employeeId", "status", "effectiveDate", "note", "createdAt")
SELECT gen_random_uuid(), e."id", e."status",
       CASE e."status"::text
         WHEN 'TAM_NGHI' THEN e."updatedAt"::date
         WHEN 'DA_NGHI' THEN COALESCE(e."leaveDate", e."updatedAt"::date)
         ELSE e."joinDate"
       END,
       'Dòng khởi tạo khi thêm lịch sử trạng thái (M19-3c).', CURRENT_TIMESTAMP
FROM "Employee" e
WHERE e."status"::text IN ('TAM_NGHI', 'DA_NGHI') OR e."joinDate" IS NOT NULL;

-- Chỉ thêm: không sửa, không xóa, không xóa trắng.
CREATE FUNCTION "employee_status_history_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Lịch sử trạng thái nhân viên chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "EmployeeStatusHistory_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "EmployeeStatusHistory"
FOR EACH ROW EXECUTE FUNCTION "employee_status_history_chi_them"();

CREATE TRIGGER "EmployeeStatusHistory_khong_xoa_trang" BEFORE TRUNCATE ON "EmployeeStatusHistory"
FOR EACH STATEMENT EXECUTE FUNCTION "employee_status_history_chi_them"();
