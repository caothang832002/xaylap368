-- Việc M24-1 (docs/57 mục 3.1, 5): máy phân tích camera, camera, thời kỳ dự án, vùng có phiên bản, lịch chụp.
-- Không có cột địa chỉ IP, tài khoản, mật khẩu đầu ghi hay địa chỉ luồng.

-- CreateEnum
CREATE TYPE "CameraAnalyzerStatus" AS ENUM ('HOAT_DONG', 'MAT_KET_NOI', 'TAM_TAT', 'THU_HOI');

-- CreateEnum
CREATE TYPE "CameraStatus" AS ENUM ('HOAT_DONG', 'MAT_TIN_HIEU', 'TAM_TAT');

-- CreateEnum
CREATE TYPE "CameraZoneKind" AS ENUM ('VUNG_CAM', 'VUNG_LAM_VIEC', 'VUNG_MAY', 'VACH_CONG', 'VUNG_BO_QUA');

-- CreateEnum
CREATE TYPE "CameraZoneStatus" AS ENUM ('HIEN_HANH', 'DA_THAY', 'NGUNG');

-- CreateTable
CREATE TABLE "CameraAnalyzer" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT 'Trụ sở',
    "status" "CameraAnalyzerStatus" NOT NULL DEFAULT 'HOAT_DONG',
    "keyHash" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyRotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHeartbeatAt" TIMESTAMP(3),
    "packageVersion" TEXT,
    "capabilities" JSONB,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraAnalyzer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Camera" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "analyzerId" UUID NOT NULL,
    "channelNo" INTEGER NOT NULL,
    "positionNote" TEXT,
    "purposes" TEXT[],
    "sampleImageId" UUID,
    "coversWholeSite" BOOLEAN NOT NULL DEFAULT false,
    "status" "CameraStatus" NOT NULL DEFAULT 'HOAT_DONG',
    "lastSignalAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Camera_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraProjectPeriod" (
    "id" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraProjectPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraZone" (
    "id" UUID NOT NULL,
    "zoneKey" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "cameraId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CameraZoneKind" NOT NULL,
    "geometry" JSONB NOT NULL,
    "machineId" UUID,
    "machineType" TEXT,
    "vehicleTypes" TEXT[],
    "activeWindows" TEXT[],
    "status" "CameraZoneStatus" NOT NULL DEFAULT 'HIEN_HANH',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraSnapshotSchedule" (
    "id" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "times" TEXT[],
    "weekdays" INTEGER[],
    "suggestToDiary" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraSnapshotSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CameraAnalyzer_code_key" ON "CameraAnalyzer"("code");
CREATE INDEX "CameraAnalyzer_status_idx" ON "CameraAnalyzer"("status");
CREATE UNIQUE INDEX "Camera_code_key" ON "Camera"("code");
CREATE INDEX "Camera_analyzerId_idx" ON "Camera"("analyzerId");
CREATE INDEX "Camera_status_idx" ON "Camera"("status");
CREATE INDEX "CameraProjectPeriod_cameraId_fromDate_idx" ON "CameraProjectPeriod"("cameraId", "fromDate");
CREATE INDEX "CameraProjectPeriod_projectId_idx" ON "CameraProjectPeriod"("projectId");
CREATE UNIQUE INDEX "CameraZone_zoneKey_version_key" ON "CameraZone"("zoneKey", "version");
CREATE INDEX "CameraZone_cameraId_status_idx" ON "CameraZone"("cameraId", "status");
CREATE UNIQUE INDEX "CameraSnapshotSchedule_cameraId_key" ON "CameraSnapshotSchedule"("cameraId");

-- AddForeignKey
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_analyzerId_fkey" FOREIGN KEY ("analyzerId") REFERENCES "CameraAnalyzer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraProjectPeriod" ADD CONSTRAINT "CameraProjectPeriod_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraProjectPeriod" ADD CONSTRAINT "CameraProjectPeriod_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraZone" ADD CONSTRAINT "CameraZone_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraSnapshotSchedule" ADD CONSTRAINT "CameraSnapshotSchedule_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc bổ sung
ALTER TABLE "CameraProjectPeriod" ADD CONSTRAINT "CameraProjectPeriod_span_check" CHECK ("toDate" IS NULL OR "toDate" >= "fromDate");
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_channelNo_check" CHECK ("channelNo" >= 0);
