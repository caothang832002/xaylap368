-- Việc M24-4 (docs/57 mục 3.3, 4.4): đối chiếu số camera với số hệ thống (xe – kho, người – chấm công, máy – ca máy).

CREATE TYPE "CameraReconKind" AS ENUM ('XE_KHO', 'NGUOI_CHAM_CONG', 'MAY_CA_MAY');
CREATE TYPE "CameraReconStatus" AS ENUM ('KHOP', 'CHO_XEM', 'DA_GIAI_THICH', 'BO_QUA');

CREATE TABLE "CameraReconciliation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "kind" "CameraReconKind" NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "subjectLabel" TEXT NOT NULL,
    "cameraValue" INTEGER NOT NULL,
    "systemValue" INTEGER,
    "diffAbs" INTEGER NOT NULL DEFAULT 0,
    "diffBp" INTEGER NOT NULL DEFAULT 0,
    "exceeded" BOOLEAN NOT NULL DEFAULT false,
    "status" "CameraReconStatus" NOT NULL DEFAULT 'KHOP',
    "autoReason" TEXT,
    "explanation" TEXT,
    "explainedById" UUID,
    "explainedAt" TIMESTAMP(3),
    "changedAfterExplain" BOOLEAN NOT NULL DEFAULT false,
    "details" JSONB NOT NULL DEFAULT '{}',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraReconciliation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CameraReconciliation_projectId_day_kind_subjectKey_key" ON "CameraReconciliation"("projectId", "day", "kind", "subjectKey");
CREATE INDEX "CameraReconciliation_projectId_day_idx" ON "CameraReconciliation"("projectId", "day");
CREATE INDEX "CameraReconciliation_status_idx" ON "CameraReconciliation"("status");

ALTER TABLE "CameraReconciliation" ADD CONSTRAINT "CameraReconciliation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
