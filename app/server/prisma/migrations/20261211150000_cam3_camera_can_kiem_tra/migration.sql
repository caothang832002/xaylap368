-- CAM-3 (docs/75): sự kiện camera bị che, lệch góc, mờ hình; trạng thái phụ "cần kiểm tra" của camera.
ALTER TYPE "CameraEventKind" ADD VALUE 'CAMERA_BI_CHE';
ALTER TYPE "CameraEventKind" ADD VALUE 'CAMERA_LECH_GOC';
ALTER TYPE "CameraEventKind" ADD VALUE 'CAMERA_MO_HINH';

ALTER TABLE "Camera" ADD COLUMN "needsCheckKind" "CameraEventKind",
ADD COLUMN "needsCheckSince" TIMESTAMP(3),
ADD COLUMN "needsCheckEventId" UUID;

CREATE INDEX "Camera_needsCheckSince_idx" ON "Camera"("needsCheckSince");
