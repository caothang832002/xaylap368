-- Việc M24-3 (docs/57 mục 3.3, 4.2, 4.3): tổng hợp camera — gộp cảnh báo, đếm theo giờ, đoạn hoạt động máy.

ALTER TABLE "CameraEvent" ADD COLUMN "mergedIntoId" UUID;

CREATE TABLE "CameraHourlyCount" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "zoneKey" UUID,
    "hourStart" TIMESTAMP(3) NOT NULL,
    "metric" TEXT NOT NULL,
    "vehicleType" TEXT,
    "value" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraHourlyCount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CameraMachineSegment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "zoneKey" UUID,
    "machineId" UUID,
    "machineType" TEXT,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3) NOT NULL,
    "state" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraMachineSegment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CameraEvent_mergedIntoId_idx" ON "CameraEvent"("mergedIntoId");
CREATE INDEX "CameraHourlyCount_projectId_hourStart_idx" ON "CameraHourlyCount"("projectId", "hourStart");
CREATE INDEX "CameraHourlyCount_cameraId_hourStart_idx" ON "CameraHourlyCount"("cameraId", "hourStart");
CREATE INDEX "CameraMachineSegment_projectId_fromAt_idx" ON "CameraMachineSegment"("projectId", "fromAt");
CREATE INDEX "CameraMachineSegment_cameraId_fromAt_idx" ON "CameraMachineSegment"("cameraId", "fromAt");

ALTER TABLE "CameraHourlyCount" ADD CONSTRAINT "CameraHourlyCount_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraHourlyCount" ADD CONSTRAINT "CameraHourlyCount_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraMachineSegment" ADD CONSTRAINT "CameraMachineSegment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CameraMachineSegment" ADD CONSTRAINT "CameraMachineSegment_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
