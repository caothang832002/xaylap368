-- Việc M24-2 (docs/57 mục 3.2, 4.1, 4.6, 4.7): sự kiện camera, nhịp, nhật ký tín hiệu, chống phát lại, nhật ký từ chối.
-- Không có cột danh tính, mã người hay đặc trưng khuôn mặt; không có địa chỉ IP.

ALTER TABLE "Attachment" ADD COLUMN "captureSource" TEXT NOT NULL DEFAULT 'TAI_LEN';

CREATE TYPE "CameraEventKind" AS ENUM ('ANH_TIEN_DO', 'XE_QUA_VACH', 'DEM_NGUOI', 'MAY_HOAT_DONG', 'KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO', 'MAT_TIN_HIEU', 'CO_TIN_HIEU_LAI');
CREATE TYPE "CameraEventSource" AS ENUM ('ISAPI', 'MAY_PHAN_TICH', 'GIA_LAP');
CREATE TYPE "CameraEventStatus" AS ENUM ('MOI', 'DA_TONG_HOP', 'DA_CHUYEN_M23', 'BO_QUA');

CREATE TABLE "CameraEvent" (
    "id" UUID NOT NULL,
    "eventKey" TEXT NOT NULL,
    "analyzerId" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "projectId" UUID,
    "kind" "CameraEventKind" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "zoneKey" UUID,
    "zoneVersion" INTEGER,
    "data" JSONB NOT NULL,
    "confidenceBp" INTEGER,
    "modelName" TEXT,
    "modelVersion" TEXT,
    "source" "CameraEventSource" NOT NULL,
    "status" "CameraEventStatus" NOT NULL DEFAULT 'MOI',
    "skipReason" TEXT,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "photosExpired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CameraHeartbeat" (
    "analyzerId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "cameras" JSONB NOT NULL,
    "load" JSONB NOT NULL,
    "pendingEvents" INTEGER NOT NULL DEFAULT 0,
    "packageVersion" TEXT,

    CONSTRAINT "CameraHeartbeat_pkey" PRIMARY KEY ("analyzerId")
);

CREATE TABLE "CameraSignalLog" (
    "id" UUID NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "reminder" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraSignalLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CameraIngestSignature" (
    "signature" TEXT NOT NULL,
    "analyzerId" UUID NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraIngestSignature_pkey" PRIMARY KEY ("signature")
);

CREATE TABLE "CameraIngestRejection" (
    "id" UUID NOT NULL,
    "analyzerId" UUID,
    "path" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraIngestRejection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CameraEvent_analyzerId_eventKey_key" ON "CameraEvent"("analyzerId", "eventKey");
CREATE INDEX "CameraEvent_projectId_startedAt_idx" ON "CameraEvent"("projectId", "startedAt");
CREATE INDEX "CameraEvent_cameraId_startedAt_idx" ON "CameraEvent"("cameraId", "startedAt");
CREATE INDEX "CameraEvent_kind_receivedAt_idx" ON "CameraEvent"("kind", "receivedAt");
CREATE INDEX "CameraSignalLog_subjectType_subjectId_at_idx" ON "CameraSignalLog"("subjectType", "subjectId", "at");
CREATE INDEX "CameraIngestSignature_usedAt_idx" ON "CameraIngestSignature"("usedAt");
CREATE INDEX "CameraIngestRejection_at_idx" ON "CameraIngestRejection"("at");

ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_analyzerId_fkey" FOREIGN KEY ("analyzerId") REFERENCES "CameraAnalyzer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraHeartbeat" ADD CONSTRAINT "CameraHeartbeat_analyzerId_fkey" FOREIGN KEY ("analyzerId") REFERENCES "CameraAnalyzer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_span_check" CHECK ("endedAt" >= "startedAt");
ALTER TABLE "CameraEvent" ADD CONSTRAINT "CameraEvent_confidence_check" CHECK ("confidenceBp" IS NULL OR ("confidenceBp" >= 0 AND "confidenceBp" <= 10000));
