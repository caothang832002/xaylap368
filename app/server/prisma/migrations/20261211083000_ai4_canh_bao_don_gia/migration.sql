-- Việc AI-4 (docs/75): cảnh báo đơn giá bất thường — lý do người duyệt chấp nhận cờ của từng dòng.

-- CreateTable
CREATE TABLE "PriceFlagAcceptance" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "docId" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "flag" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "acceptedById" UUID NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceFlagAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceFlagAcceptance_docType_lineId_key" ON "PriceFlagAcceptance"("docType", "lineId");

-- CreateIndex
CREATE INDEX "PriceFlagAcceptance_docType_docId_idx" ON "PriceFlagAcceptance"("docType", "docId");

-- CreateIndex
CREATE INDEX "PriceFlagAcceptance_projectId_idx" ON "PriceFlagAcceptance"("projectId");
