-- M21-6 (docs/54 mục 3.5, 4.6, 4.7): bộ số liệu năng suất tham khảo.

-- CreateEnum
CREATE TYPE "ProductivityReferenceStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'NGUNG_DUNG');

-- CreateTable
CREATE TABLE "ProductivityReferenceSet" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "workTypeId" UUID NOT NULL,
    "sourceProjectId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "priceMonth" DATE NOT NULL,
    "status" "ProductivityReferenceStatus" NOT NULL DEFAULT 'NHAP',
    "conditions" TEXT,
    "hasSubcontractCrew" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "stoppedById" UUID,
    "stoppedAt" TIMESTAMP(3),
    "stopReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductivityReferenceSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductivityReferenceValue" (
    "id" UUID NOT NULL,
    "setId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "machineType" TEXT,
    "materialId" UUID,
    "rate" DECIMAL(20,6),
    "amount" BIGINT,
    "basisQuantity" DECIMAL(20,4) NOT NULL,
    "daysWithData" INTEGER NOT NULL,
    "daysExcluded" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductivityReferenceValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductivityReferenceExcludedDay" (
    "id" UUID NOT NULL,
    "setId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "ProductivityReferenceExcludedDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductivityReferenceSet_code_key" ON "ProductivityReferenceSet"("code");
CREATE INDEX "ProductivityReferenceSet_workTypeId_status_idx" ON "ProductivityReferenceSet"("workTypeId", "status");
CREATE INDEX "ProductivityReferenceSet_sourceProjectId_wbsNodeId_idx" ON "ProductivityReferenceSet"("sourceProjectId", "wbsNodeId");
CREATE INDEX "ProductivityReferenceValue_setId_idx" ON "ProductivityReferenceValue"("setId");
CREATE UNIQUE INDEX "ProductivityReferenceExcludedDay_setId_date_key" ON "ProductivityReferenceExcludedDay"("setId", "date");

-- AddForeignKey
ALTER TABLE "ProductivityReferenceValue" ADD CONSTRAINT "ProductivityReferenceValue_setId_fkey" FOREIGN KEY ("setId") REFERENCES "ProductivityReferenceSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductivityReferenceExcludedDay" ADD CONSTRAINT "ProductivityReferenceExcludedDay_setId_fkey" FOREIGN KEY ("setId") REFERENCES "ProductivityReferenceSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
