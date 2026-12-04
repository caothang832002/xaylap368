-- M23-6 (docs/56 mục 3.6, 4.6): huấn luyện an toàn và thẻ.
-- Chứng chỉ M19 nhận chủ thể là công nhân; mã QR ngẫu nhiên của thẻ.
ALTER TABLE "EmployeeCertificate" ALTER COLUMN "employeeId" DROP NOT NULL;
ALTER TABLE "EmployeeCertificate" ADD COLUMN "workerId" UUID;
ALTER TABLE "EmployeeCertificate" ADD COLUMN "qrToken" TEXT;
CREATE UNIQUE INDEX "EmployeeCertificate_qrToken_key" ON "EmployeeCertificate"("qrToken");
CREATE INDEX "EmployeeCertificate_workerId_idx" ON "EmployeeCertificate"("workerId");
ALTER TABLE "EmployeeCertificate" ADD CONSTRAINT "EmployeeCertificate_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Đúng một chủ thể: nhân viên hoặc công nhân.
ALTER TABLE "EmployeeCertificate" ADD CONSTRAINT "EmployeeCertificate_mot_chu_the_check" CHECK ((("employeeId" IS NOT NULL)::int + ("workerId" IS NOT NULL)::int) = 1);

-- Nhóm đối tượng huấn luyện (danh mục để trống, pháp chế nhập).
CREATE TABLE "SafetyTrainingGroup" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SafetyTrainingGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SafetyTrainingGroup_code_key" ON "SafetyTrainingGroup"("code");

CREATE TABLE "SafetyTrainingRequirement" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "groupId" UUID,
    "trade" TEXT,
    "jobTitleId" UUID,
    "workTypeId" UUID,
    "courseId" UUID,
    "certType" TEXT NOT NULL,
    "retrainMonths" INTEGER,
    "ruleCode" TEXT NOT NULL DEFAULT 'PL-67',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SafetyTrainingRequirement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SafetyTrainingRequirement_groupId_idx" ON "SafetyTrainingRequirement"("groupId");
CREATE INDEX "SafetyTrainingRequirement_workTypeId_idx" ON "SafetyTrainingRequirement"("workTypeId");
ALTER TABLE "SafetyTrainingRequirement" ADD CONSTRAINT "SafetyTrainingRequirement_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SafetyTrainingGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hồ sơ an toàn của người lao động: đúng một chủ thể; không có trường sức khỏe.
CREATE TABLE "WorkerSafetyProfile" (
    "id" UUID NOT NULL,
    "workerId" UUID,
    "employeeId" UUID,
    "groupId" UUID,
    "note" TEXT,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkerSafetyProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkerSafetyProfile_mot_chu_the_check" CHECK ((("workerId" IS NOT NULL)::int + ("employeeId" IS NOT NULL)::int) = 1)
);
CREATE UNIQUE INDEX "WorkerSafetyProfile_workerId_key" ON "WorkerSafetyProfile"("workerId");
CREATE UNIQUE INDEX "WorkerSafetyProfile_employeeId_key" ON "WorkerSafetyProfile"("employeeId");
CREATE INDEX "WorkerSafetyProfile_groupId_idx" ON "WorkerSafetyProfile"("groupId");
ALTER TABLE "WorkerSafetyProfile" ADD CONSTRAINT "WorkerSafetyProfile_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SafetyTrainingGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
