-- Việc M24-8 (docs/57 mục 4.9; PL-44, PL-70 — CHUA-DOI-CHIEU): hồ sơ pháp lý camera theo dự án (chỉ cảnh báo, không chặn).

-- CreateTable
CREATE TABLE "CameraProjectLegal" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "dpiaDate" DATE,
    "workerNoticeDate" DATE,
    "regulationRef" TEXT,
    "signageConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "signageConfirmedAt" TIMESTAMP(3),
    "note" TEXT,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraProjectLegal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CameraProjectLegal_projectId_key" ON "CameraProjectLegal"("projectId");
