-- CAM-2 (docs/75): báo vượt cấp cho thông báo ngay của camera. Chuỗi bậc và số phút ở cấu hình `camera.vuotCap`.
CREATE TABLE "CameraEscalation" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT,
    "message" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3) NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" UUID,
    "acknowledgedNote" TEXT,
    "closedReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraEscalation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CameraEscalationStep" (
    "id" UUID NOT NULL,
    "escalationId" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "recipientIds" UUID[],
    "outboundAt" TIMESTAMP(3),

    CONSTRAINT "CameraEscalationStep_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CameraEscalation_eventId_key" ON "CameraEscalation"("eventId");
CREATE INDEX "CameraEscalation_closedAt_level_idx" ON "CameraEscalation"("closedAt", "level");
CREATE INDEX "CameraEscalation_projectId_createdAt_idx" ON "CameraEscalation"("projectId", "createdAt");
CREATE UNIQUE INDEX "CameraEscalationStep_escalationId_level_key" ON "CameraEscalationStep"("escalationId", "level");

ALTER TABLE "CameraEscalationStep" ADD CONSTRAINT "CameraEscalationStep_escalationId_fkey" FOREIGN KEY ("escalationId") REFERENCES "CameraEscalation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
