-- VC-1c (docs/74; PL-85 CHUA-DOI-CHIEU): phiên bản và ghi nhận duyệt cho mô hình IFC (TN-8), để nối vòng đời thông tin bốn trạng thái.
-- Mô hình đã tải trước đây thành bản 1 của chuỗi riêng, còn nháp (chưa có ai ghi nhận duyệt nên không hiện là được dùng thi công).
ALTER TABLE "BimModel" ADD COLUMN "seriesId" UUID;
ALTER TABLE "BimModel" ADD COLUMN "seq" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "BimModel" ADD COLUMN "label" TEXT;
ALTER TABLE "BimModel" ADD COLUMN "changeNote" TEXT;
ALTER TABLE "BimModel" ADD COLUMN "status" "DrawingRevisionStatus" NOT NULL DEFAULT 'NHAP';
ALTER TABLE "BimModel" ADD COLUMN "approverName" TEXT;
ALTER TABLE "BimModel" ADD COLUMN "approvalRef" TEXT;
ALTER TABLE "BimModel" ADD COLUMN "approvedDate" DATE;
ALTER TABLE "BimModel" ADD COLUMN "recordedById" UUID;
ALTER TABLE "BimModel" ADD COLUMN "recordedAt" TIMESTAMP(3);
ALTER TABLE "BimModel" ADD COLUMN "cancelReason" TEXT;
ALTER TABLE "BimModel" ADD COLUMN "sharedAt" TIMESTAMP(3);
ALTER TABLE "BimModel" ADD COLUMN "sharedById" UUID;
ALTER TABLE "BimModel" ADD COLUMN "shareNote" TEXT;
UPDATE "BimModel" SET "seriesId" = "id" WHERE "seriesId" IS NULL;
CREATE UNIQUE INDEX "BimModel_seriesId_seq_key" ON "BimModel"("seriesId", "seq");
