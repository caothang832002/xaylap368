-- M22-2 (docs/55 mục 3.1, 4.2, 4.4): dự báo chụp hằng tuần, bản tin sáng và lựa chọn nhận bản tin.

CREATE TYPE "ForecastKind" AS ENUM ('TIEN_DO', 'CHI_PHI');

CREATE TABLE "ForecastSnapshot" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "kind" "ForecastKind" NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectKey" TEXT NOT NULL,
  "subjectName" TEXT NOT NULL,
  "snapshotDate" DATE NOT NULL,
  "forecastDate" DATE,
  "forecastAmount" BIGINT,
  "level" TEXT,
  "hasSubcontract" BOOLEAN NOT NULL DEFAULT false,
  "inputs" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ForecastSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ForecastSnapshot_projectId_kind_subjectKey_snapshotDate_key" ON "ForecastSnapshot"("projectId", "kind", "subjectKey", "snapshotDate");
CREATE INDEX "ForecastSnapshot_projectId_snapshotDate_idx" ON "ForecastSnapshot"("projectId", "snapshotDate");

CREATE TABLE "DailyBrief" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "briefDate" DATE NOT NULL,
  "content" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  CONSTRAINT "DailyBrief_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailyBrief_userId_briefDate_key" ON "DailyBrief"("userId", "briefDate");

ALTER TABLE "DailyBrief"
  ADD CONSTRAINT "DailyBrief_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DailyBriefSubscription" (
  "userId" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DailyBriefSubscription_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "DailyBriefSubscription"
  ADD CONSTRAINT "DailyBriefSubscription_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
