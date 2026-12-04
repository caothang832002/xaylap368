-- Việc M22-6 (docs/55 mục 3.3, 4.5): ảnh hiện trường có dấu — mở rộng Attachment, tọa độ và bán kính công trường của dự án.

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "clockSkewSeconds" INTEGER,
ADD COLUMN     "queuedOffline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "locationAccuracyM" INTEGER,
ADD COLUMN     "capturedById" UUID,
ADD COLUMN     "deviceId" TEXT,
ADD COLUMN     "stampedStorageKey" TEXT,
ADD COLUMN     "stampText" TEXT,
ADD COLUMN     "evidenceLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "unusedAt" TIMESTAMP(3),
ADD COLUMN     "unusedReason" TEXT,
ADD COLUMN     "unusedById" UUID;

-- Bản ghi cũ: giờ nhận bằng giờ tải lên.
UPDATE "Attachment" SET "receivedAt" = "createdAt";

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "siteLatitude" DECIMAL(9,6),
ADD COLUMN     "siteLongitude" DECIMAL(9,6),
ADD COLUMN     "siteRadiusM" INTEGER NOT NULL DEFAULT 2000;
