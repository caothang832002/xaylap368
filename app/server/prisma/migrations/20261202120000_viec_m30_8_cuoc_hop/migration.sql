-- Việc M30-8 (docs/63 mục 3.4, 4.6, 5): cuộc họp, người dự, mẫu lặp.
-- Meeting và MeetingSeries có projectId tùy chọn và miễn lớp lọc phạm vi (SCOPE_EXEMPT_MODELS).
-- Người ngoài chỉ có họ tên và đơn vị. Không có cột điện thoại hay thư điện tử.
-- Biên bản họp không thuộc việc này.

-- CreateEnum
CREATE TYPE "MeetingPrivacy" AS ENUM ('THUONG', 'HAN_CHE');

-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('DU_KIEN', 'DA_HOP', 'HUY');

-- CreateEnum
CREATE TYPE "MeetingResponse" AS ENUM ('CHUA_TRA_LOI', 'THAM_DU', 'KHONG_THAM_DU', 'CHUA_CHAC');

-- CreateEnum
CREATE TYPE "MeetingAttendance" AS ENUM ('CO_MAT', 'VANG', 'UY_QUYEN');

-- CreateEnum
CREATE TYPE "MeetingSeriesRule" AS ENUM ('HANG_TUAN', 'HANG_THANG');

-- CreateTable
CREATE TABLE "MeetingSeries" (
    "id" UUID NOT NULL,
    "rule" "MeetingSeriesRule" NOT NULL,
    "weekday" INTEGER,
    "monthDay" INTEGER,
    "monthOrdinal" INTEGER,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "agenda" TEXT,
    "chairId" UUID NOT NULL,
    "secretaryId" UUID,
    "location" TEXT,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "externalUrl" TEXT,
    "projectId" UUID,
    "orgUnitId" UUID,
    "privacy" "MeetingPrivacy" NOT NULL DEFAULT 'THUONG',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeetingSeries_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_weekday_check" CHECK ("weekday" IS NULL OR ("weekday" >= 1 AND "weekday" <= 7));
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_monthDay_check" CHECK ("monthDay" IS NULL OR ("monthDay" >= 1 AND "monthDay" <= 31));
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_monthOrdinal_check" CHECK ("monthOrdinal" IS NULL OR ("monthOrdinal" >= 1 AND "monthOrdinal" <= 5));
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_startMinute_check" CHECK ("startMinute" >= 0 AND "startMinute" <= 1439);
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_durationMinutes_check" CHECK ("durationMinutes" >= 1 AND "durationMinutes" <= 1440);
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_span_check" CHECK ("endsOn" >= "startsOn");
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_rule_check" CHECK (
    ("rule" = 'HANG_TUAN' AND "weekday" IS NOT NULL AND "monthDay" IS NULL AND "monthOrdinal" IS NULL)
    OR ("rule" = 'HANG_THANG' AND "monthDay" IS NOT NULL AND "weekday" IS NULL AND "monthOrdinal" IS NULL)
    OR ("rule" = 'HANG_THANG' AND "monthOrdinal" IS NOT NULL AND "weekday" IS NOT NULL AND "monthDay" IS NULL)
);

-- CreateTable
CREATE TABLE "MeetingSeriesAttendee" (
    "id" UUID NOT NULL,
    "seriesId" UUID NOT NULL,
    "userId" UUID,
    "externalName" TEXT,
    "externalOrg" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "MeetingSeriesAttendee_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MeetingSeriesAttendee" ADD CONSTRAINT "MeetingSeriesAttendee_person_check" CHECK (
    ("userId" IS NOT NULL AND "externalName" IS NULL AND "externalOrg" IS NULL)
    OR ("userId" IS NULL AND "externalName" IS NOT NULL AND length(btrim("externalName")) > 0)
);

-- CreateTable
CREATE TABLE "MeetingSeriesLink" (
    "id" UUID NOT NULL,
    "seriesId" UUID NOT NULL,
    "objectType" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "MeetingSeriesLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "agenda" TEXT,
    "chairId" UUID NOT NULL,
    "secretaryId" UUID,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "externalUrl" TEXT,
    "projectId" UUID,
    "orgUnitId" UUID,
    "privacy" "MeetingPrivacy" NOT NULL DEFAULT 'THUONG',
    "status" "MeetingStatus" NOT NULL DEFAULT 'DU_KIEN',
    "cancelReason" TEXT,
    "seriesId" UUID,
    "occurrenceOn" DATE,
    "detached" BOOLEAN NOT NULL DEFAULT false,
    "heldAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_series_occurrence_check" CHECK (
    ("seriesId" IS NULL AND "occurrenceOn" IS NULL) OR ("seriesId" IS NOT NULL AND "occurrenceOn" IS NOT NULL)
);
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_time_check" CHECK ("endsAt" > "startsAt");

-- CreateTable
CREATE TABLE "MeetingAttendee" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "userId" UUID,
    "externalName" TEXT,
    "externalOrg" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "response" "MeetingResponse" NOT NULL DEFAULT 'CHUA_TRA_LOI',
    "responseReason" TEXT,
    "respondedAt" TIMESTAMP(3),
    "attendance" "MeetingAttendance",
    "delegateName" TEXT,

    CONSTRAINT "MeetingAttendee_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MeetingAttendee" ADD CONSTRAINT "MeetingAttendee_person_check" CHECK (
    ("userId" IS NOT NULL AND "externalName" IS NULL AND "externalOrg" IS NULL)
    OR ("userId" IS NULL AND "externalName" IS NOT NULL AND length(btrim("externalName")) > 0)
);

-- CreateTable
CREATE TABLE "MeetingLink" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "objectType" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "MeetingLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_seq_key" ON "Meeting"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_number_key" ON "Meeting"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_seriesId_occurrenceOn_key" ON "Meeting"("seriesId", "occurrenceOn");

-- CreateIndex
CREATE INDEX "Meeting_startsAt_idx" ON "Meeting"("startsAt");

-- CreateIndex
CREATE INDEX "Meeting_chairId_idx" ON "Meeting"("chairId");

-- CreateIndex
CREATE INDEX "Meeting_projectId_idx" ON "Meeting"("projectId");

-- CreateIndex
CREATE INDEX "Meeting_orgUnitId_idx" ON "Meeting"("orgUnitId");

-- CreateIndex
CREATE INDEX "Meeting_status_idx" ON "Meeting"("status");

-- CreateIndex
CREATE INDEX "MeetingSeries_startsOn_idx" ON "MeetingSeries"("startsOn");

-- CreateIndex
CREATE INDEX "MeetingSeries_chairId_idx" ON "MeetingSeries"("chairId");

-- CreateIndex
CREATE INDEX "MeetingSeries_projectId_idx" ON "MeetingSeries"("projectId");

-- CreateIndex
CREATE INDEX "MeetingSeriesAttendee_seriesId_idx" ON "MeetingSeriesAttendee"("seriesId");

-- CreateIndex
CREATE INDEX "MeetingSeriesAttendee_userId_idx" ON "MeetingSeriesAttendee"("userId");

-- CreateIndex
CREATE INDEX "MeetingSeriesLink_seriesId_idx" ON "MeetingSeriesLink"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingAttendee_meetingId_userId_key" ON "MeetingAttendee"("meetingId", "userId");

-- CreateIndex
CREATE INDEX "MeetingAttendee_meetingId_idx" ON "MeetingAttendee"("meetingId");

-- CreateIndex
CREATE INDEX "MeetingAttendee_userId_idx" ON "MeetingAttendee"("userId");

-- CreateIndex
CREATE INDEX "MeetingLink_meetingId_idx" ON "MeetingLink"("meetingId");

-- CreateIndex
CREATE INDEX "MeetingLink_objectType_objectId_idx" ON "MeetingLink"("objectType", "objectId");

-- AddForeignKey
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_chairId_fkey" FOREIGN KEY ("chairId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_secretaryId_fkey" FOREIGN KEY ("secretaryId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeries" ADD CONSTRAINT "MeetingSeries_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeriesAttendee" ADD CONSTRAINT "MeetingSeriesAttendee_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "MeetingSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeriesAttendee" ADD CONSTRAINT "MeetingSeriesAttendee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSeriesLink" ADD CONSTRAINT "MeetingSeriesLink_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "MeetingSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_chairId_fkey" FOREIGN KEY ("chairId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_secretaryId_fkey" FOREIGN KEY ("secretaryId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "MeetingSeries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAttendee" ADD CONSTRAINT "MeetingAttendee_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAttendee" ADD CONSTRAINT "MeetingAttendee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingLink" ADD CONSTRAINT "MeetingLink_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
