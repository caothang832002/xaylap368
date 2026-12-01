-- M25-4 (docs/58 mục B.4 số 1, B.5, G.2; PL-71 CHUA-DOI-CHIEU):
-- Báo cáo tuần của dự án và nối báo cáo định kỳ M20:
-- - Loại phần mới BAO_CAO_DUNG_SAN cho ReportSectionKind.
-- - Trạng thái DA_DUYET_GUI (đã duyệt để gửi) và DA_GUI (đã gửi) cho PeriodicReportStatus.
-- - Cho phép ReportTemplate.createdById trống (mẫu mặc định nạp sẵn của hệ thống).
-- - Các cột duyệt gửi, gửi, tệp chụp lúc gửi và ảnh tiêu biểu trên PeriodicReport.
-- - Cờ ownerReports trên ExternalAccessSetting (mặc định tắt).

-- AlterEnum
ALTER TYPE "ReportSectionKind" ADD VALUE 'BAO_CAO_DUNG_SAN';

-- AlterEnum
ALTER TYPE "PeriodicReportStatus" ADD VALUE 'DA_DUYET_GUI';
ALTER TYPE "PeriodicReportStatus" ADD VALUE 'DA_GUI';

-- AlterTable: ExternalAccessSetting
ALTER TABLE "ExternalAccessSetting" ADD COLUMN "ownerReports" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: ReportTemplate
ALTER TABLE "ReportTemplate" ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable: PeriodicReport
ALTER TABLE "PeriodicReport"
    ADD COLUMN "selectedPhotoIds" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "approvedForSendById" UUID,
    ADD COLUMN "approvedForSendAt" TIMESTAMP(3),
    ADD COLUMN "approvedForSendNote" TEXT,
    ADD COLUMN "sentById" UUID,
    ADD COLUMN "sentAt" TIMESTAMP(3),
    ADD COLUMN "sentTo" TEXT,
    ADD COLUMN "sentChannel" TEXT,
    ADD COLUMN "sentNote" TEXT,
    ADD COLUMN "sentFileId" UUID,
    ADD COLUMN "sentAttachmentId" UUID;

-- CreateIndex
CREATE INDEX "PeriodicReport_projectId_status_idx" ON "PeriodicReport"("projectId", "status");

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_approvedForSendById_fkey"
    FOREIGN KEY ("approvedForSendById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_sentById_fkey"
    FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
