-- SX-11 (docs/73): ảnh flycam và ảnh toàn tuyến theo đợt, gắn lý trình và ngày chụp, so hai đợt cho công trình tuyến dài.

CREATE TYPE "DronePhotoKind" AS ENUM ('FLYCAM', 'TOAN_TUYEN');

CREATE TABLE "DroneSurveyBatch" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "capturedOn" DATE NOT NULL,
  "chainageFromM" INTEGER,
  "chainageToM" INTEGER,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DroneSurveyBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DroneSurveyBatch_chainage_check" CHECK (
    ("chainageFromM" IS NULL OR "chainageFromM" >= 0)
    AND ("chainageToM" IS NULL OR ("chainageFromM" IS NOT NULL AND "chainageToM" >= "chainageFromM"))
  )
);

CREATE UNIQUE INDEX "DroneSurveyBatch_projectId_name_key" ON "DroneSurveyBatch"("projectId", "name");
CREATE INDEX "DroneSurveyBatch_projectId_capturedOn_idx" ON "DroneSurveyBatch"("projectId", "capturedOn");

CREATE TABLE "DronePhoto" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "batchId" UUID NOT NULL,
  "kind" "DronePhotoKind" NOT NULL DEFAULT 'FLYCAM',
  "title" TEXT,
  "capturedOn" DATE NOT NULL,
  "chainageFromM" INTEGER NOT NULL,
  "chainageToM" INTEGER,
  "wbsNodeId" UUID,
  "altitudeM" INTEGER,
  "headingDeg" INTEGER,
  "fileName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DronePhoto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DronePhoto_chainage_check" CHECK (
    "chainageFromM" >= 0
    AND ("chainageToM" IS NULL OR "chainageToM" >= "chainageFromM")
  )
);

CREATE INDEX "DronePhoto_projectId_batchId_idx" ON "DronePhoto"("projectId", "batchId");
CREATE INDEX "DronePhoto_projectId_chainageFromM_idx" ON "DronePhoto"("projectId", "chainageFromM");
CREATE INDEX "DronePhoto_projectId_capturedOn_idx" ON "DronePhoto"("projectId", "capturedOn");

ALTER TABLE "DronePhoto" ADD CONSTRAINT "DronePhoto_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DroneSurveyBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
