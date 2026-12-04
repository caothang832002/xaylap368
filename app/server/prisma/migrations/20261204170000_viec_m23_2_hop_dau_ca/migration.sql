-- Việc M23-2 (docs/56 mục 3.2, 4.1): họp an toàn đầu ca — buổi họp (khóa đồng bộ, đính chính) và người dự bốn loại chủ thể.

-- CreateEnum
CREATE TYPE "SafetyBriefingStatus" AS ENUM ('NHAP', 'DA_GHI');

-- CreateEnum
CREATE TYPE "BriefingConfirmMethod" AS ENUM ('DANH_DAU', 'KY_TREN_MAY', 'ANH_DANH_SACH');

-- CreateTable
CREATE TABLE "SafetyBriefing" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "shift" "DiaryShift" NOT NULL,
    "shiftCode" TEXT,
    "wbsNodeId" UUID,
    "crewIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "leaderUserId" UUID NOT NULL,
    "startTime" TEXT,
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "topicIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "extraContent" TEXT,
    "jhaIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "permitIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "weather" TEXT,
    "note" TEXT,
    "inductionGiven" BOOLEAN NOT NULL DEFAULT false,
    "syncKey" TEXT NOT NULL,
    "status" "SafetyBriefingStatus" NOT NULL DEFAULT 'NHAP',
    "recordedAt" TIMESTAMP(3),
    "correctsBriefingId" UUID,
    "correctionReason" TEXT,
    "supersededAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyBriefing_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyBriefing_duration_check" CHECK ("durationMinutes" >= 0)
);

-- CreateTable
CREATE TABLE "SafetyBriefingAttendee" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "briefingId" UUID NOT NULL,
    "workerId" UUID,
    "employeeId" UUID,
    "userId" UUID,
    "guestName" TEXT,
    "guestOrg" TEXT,
    "confirmMethod" "BriefingConfirmMethod" NOT NULL DEFAULT 'DANH_DAU',
    "signatureAttachmentId" UUID,
    "leftEarly" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SafetyBriefingAttendee_pkey" PRIMARY KEY ("id"),
    -- Đúng một chủ thể: công nhân, nhân viên, người dùng hoặc khách (họ tên). Đơn vị chỉ đi kèm khách.
    CONSTRAINT "SafetyBriefingAttendee_subject_check" CHECK (num_nonnulls("workerId", "employeeId", "userId", "guestName") = 1),
    CONSTRAINT "SafetyBriefingAttendee_guest_org_check" CHECK ("guestOrg" IS NULL OR "guestName" IS NOT NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "SafetyBriefing_syncKey_key" ON "SafetyBriefing"("syncKey");
CREATE INDEX "SafetyBriefing_projectId_date_idx" ON "SafetyBriefing"("projectId", "date");
CREATE INDEX "SafetyBriefing_correctsBriefingId_idx" ON "SafetyBriefing"("correctsBriefingId");
CREATE UNIQUE INDEX "SafetyBriefing_projectId_seq_key" ON "SafetyBriefing"("projectId", "seq");
CREATE INDEX "SafetyBriefingAttendee_workerId_idx" ON "SafetyBriefingAttendee"("workerId");
CREATE INDEX "SafetyBriefingAttendee_employeeId_idx" ON "SafetyBriefingAttendee"("employeeId");
CREATE INDEX "SafetyBriefingAttendee_userId_idx" ON "SafetyBriefingAttendee"("userId");
CREATE UNIQUE INDEX "SafetyBriefingAttendee_briefingId_workerId_key" ON "SafetyBriefingAttendee"("briefingId", "workerId");
CREATE UNIQUE INDEX "SafetyBriefingAttendee_briefingId_employeeId_key" ON "SafetyBriefingAttendee"("briefingId", "employeeId");
CREATE UNIQUE INDEX "SafetyBriefingAttendee_briefingId_userId_key" ON "SafetyBriefingAttendee"("briefingId", "userId");

-- AddForeignKey
ALTER TABLE "SafetyBriefingAttendee" ADD CONSTRAINT "SafetyBriefingAttendee_briefingId_fkey" FOREIGN KEY ("briefingId") REFERENCES "SafetyBriefing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
