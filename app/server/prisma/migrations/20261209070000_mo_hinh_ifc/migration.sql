-- docs/71: mô hình IFC, ghim tồn tại / hỏi đáp trên phần tử, gắn công việc tiến độ.

CREATE TABLE "BimModel" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "elementCount" INTEGER NOT NULL DEFAULT 0,
  "elementIndex" JSONB NOT NULL,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BimModel_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BimModel_projectId_idx" ON "BimModel"("projectId");

CREATE TABLE "BimPin" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "modelId" UUID NOT NULL,
  "expressId" INTEGER NOT NULL,
  "globalId" TEXT,
  "kind" "DrawingPinKind" NOT NULL,
  "siteIssueId" UUID,
  "rfiId" UUID,
  "status" "DrawingPinStatus" NOT NULL DEFAULT 'MO',
  "assigneeUserId" UUID,
  "title" TEXT NOT NULL,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BimPin_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BimPin_projectId_modelId_idx" ON "BimPin"("projectId", "modelId");
CREATE INDEX "BimPin_siteIssueId_idx" ON "BimPin"("siteIssueId");
CREATE INDEX "BimPin_rfiId_idx" ON "BimPin"("rfiId");

ALTER TABLE "BimPin" ADD CONSTRAINT "BimPin_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "BimModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BimElementTask" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "modelId" UUID NOT NULL,
  "expressId" INTEGER NOT NULL,
  "globalId" TEXT,
  "scheduleTaskId" UUID NOT NULL,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BimElementTask_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BimElementTask_modelId_expressId_scheduleTaskId_key" ON "BimElementTask"("modelId", "expressId", "scheduleTaskId");
CREATE INDEX "BimElementTask_scheduleTaskId_idx" ON "BimElementTask"("scheduleTaskId");

ALTER TABLE "BimElementTask" ADD CONSTRAINT "BimElementTask_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "BimModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
