-- Việc M25-1 (docs/58 mục B.3): Báo cáo dựng sẵn — bảng SavedReportRun (tùy chọn, chỉ lưu khi người dùng bấm "Lưu bản này").

-- CreateTable
CREATE TABLE "SavedReportRun" (
    "id" UUID NOT NULL,
    "reportCode" TEXT NOT NULL,
    "reportName" TEXT NOT NULL,
    "projectId" UUID,
    "params" JSONB NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "redacted" BOOLEAN NOT NULL DEFAULT false,
    "openedPermissions" JSONB NOT NULL DEFAULT '[]',
    "attachmentId" UUID,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedReportRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedReportRun_reportCode_createdAt_idx" ON "SavedReportRun"("reportCode", "createdAt");

-- CreateIndex
CREATE INDEX "SavedReportRun_projectId_createdAt_idx" ON "SavedReportRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "SavedReportRun_createdById_createdAt_idx" ON "SavedReportRun"("createdById", "createdAt");

-- Ràng buộc toàn vẹn dữ liệu
ALTER TABLE "SavedReportRun" ADD CONSTRAINT "SavedReportRun_rowCount_nonnegative_check" CHECK ("rowCount" >= 0);
ALTER TABLE "SavedReportRun" ADD CONSTRAINT "SavedReportRun_size_nonnegative_check" CHECK ("size" >= 0);
