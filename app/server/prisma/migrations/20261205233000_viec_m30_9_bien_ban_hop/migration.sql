-- Việc M30-9 (docs/63 mục 3.4, 4.6): biên bản họp có phiên bản, dòng kết luận – giao việc, nguồn việc CUOC_HOP.
-- Bản đã phát hành không sửa, không xóa (trigger). Sửa = phiên bản mới; bản cũ chỉ được ghi "đã có bản thay thế".
-- MeetingAction có projectId tùy chọn, miễn lớp lọc phạm vi (SCOPE_EXEMPT_MODELS).

-- AlterEnum
ALTER TYPE "WorkTaskSource" ADD VALUE 'CUOC_HOP';

-- CreateEnum
CREATE TYPE "MeetingMinutesStatus" AS ENUM ('NHAP', 'DA_PHAT_HANH');

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN "minutesPublisherId" UUID;

-- CreateTable
CREATE TABLE "MeetingMinutes" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "MeetingMinutesStatus" NOT NULL DEFAULT 'NHAP',
    "agendaText" TEXT,
    "opinions" TEXT,
    "conclusions" TEXT,
    "authorId" UUID NOT NULL,
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "storedDocumentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeetingMinutes_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MeetingMinutes" ADD CONSTRAINT "MeetingMinutes_version_check" CHECK ("version" >= 1);
ALTER TABLE "MeetingMinutes" ADD CONSTRAINT "MeetingMinutes_published_check" CHECK (
    ("status" = 'NHAP' AND "publishedAt" IS NULL AND "publishedById" IS NULL)
    OR ("status" = 'DA_PHAT_HANH' AND "publishedAt" IS NOT NULL AND "publishedById" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "MeetingAction" (
    "id" UUID NOT NULL,
    "minutesId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "assigneeId" UUID,
    "externalAssigneeName" TEXT,
    "dueOn" DATE,
    "priority" "WorkTaskPriority" NOT NULL DEFAULT 'BINH_THUONG',
    "projectId" UUID,
    "workTaskId" UUID,

    CONSTRAINT "MeetingAction_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_person_check" CHECK ("assigneeId" IS NULL OR "externalAssigneeName" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "MeetingMinutes_meetingId_version_key" ON "MeetingMinutes"("meetingId", "version");

-- Mỗi cuộc họp chỉ một bản nháp đang mở.
CREATE UNIQUE INDEX "MeetingMinutes_mot_ban_nhap" ON "MeetingMinutes"("meetingId") WHERE "status" = 'NHAP';

-- CreateIndex
CREATE INDEX "MeetingMinutes_status_idx" ON "MeetingMinutes"("status");

-- CreateIndex
CREATE INDEX "MeetingAction_minutesId_idx" ON "MeetingAction"("minutesId");

-- CreateIndex
CREATE INDEX "MeetingAction_workTaskId_idx" ON "MeetingAction"("workTaskId");

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_minutesPublisherId_fkey" FOREIGN KEY ("minutesPublisherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingMinutes" ADD CONSTRAINT "MeetingMinutes_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingMinutes" ADD CONSTRAINT "MeetingMinutes_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingMinutes" ADD CONSTRAINT "MeetingMinutes_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_minutesId_fkey" FOREIGN KEY ("minutesId") REFERENCES "MeetingMinutes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_workTaskId_fkey" FOREIGN KEY ("workTaskId") REFERENCES "WorkTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Bản đã phát hành: không xóa; chỉ được ghi supersededAt và storedDocumentId (một lần, từ trống).
CREATE FUNCTION "meeting_minutes_khoa"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'DA_PHAT_HANH' THEN
      RAISE EXCEPTION 'Biên bản họp đã phát hành không được xóa.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'DA_PHAT_HANH' THEN
    IF NEW."meetingId" IS DISTINCT FROM OLD."meetingId"
      OR NEW."version" IS DISTINCT FROM OLD."version"
      OR NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."agendaText" IS DISTINCT FROM OLD."agendaText"
      OR NEW."opinions" IS DISTINCT FROM OLD."opinions"
      OR NEW."conclusions" IS DISTINCT FROM OLD."conclusions"
      OR NEW."authorId" IS DISTINCT FROM OLD."authorId"
      OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById"
      OR NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt"
      OR (OLD."supersededAt" IS NOT NULL AND NEW."supersededAt" IS DISTINCT FROM OLD."supersededAt")
      OR (OLD."storedDocumentId" IS NOT NULL AND NEW."storedDocumentId" IS DISTINCT FROM OLD."storedDocumentId") THEN
      RAISE EXCEPTION 'Biên bản họp đã phát hành không được sửa. Hãy lập phiên bản mới.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MeetingMinutes_khoa_khi_phat_hanh" BEFORE UPDATE OR DELETE ON "MeetingMinutes"
FOR EACH ROW EXECUTE FUNCTION "meeting_minutes_khoa"();

-- Dòng kết luận của bản đã phát hành: không thêm, sửa, xóa.
CREATE FUNCTION "meeting_action_khoa"() RETURNS trigger AS $$
DECLARE
  st "MeetingMinutesStatus";
BEGIN
  SELECT "status" INTO st FROM "MeetingMinutes" WHERE "id" = (CASE WHEN TG_OP = 'DELETE' THEN OLD."minutesId" ELSE NEW."minutesId" END);
  IF st = 'DA_PHAT_HANH' THEN
    RAISE EXCEPTION 'Dòng kết luận của biên bản đã phát hành không được sửa.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT "status" INTO st FROM "MeetingMinutes" WHERE "id" = OLD."minutesId";
    IF st = 'DA_PHAT_HANH' THEN
      RAISE EXCEPTION 'Dòng kết luận của biên bản đã phát hành không được sửa.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MeetingAction_khoa_khi_phat_hanh" BEFORE INSERT OR UPDATE OR DELETE ON "MeetingAction"
FOR EACH ROW EXECUTE FUNCTION "meeting_action_khoa"();
