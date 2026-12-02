-- M25-3 (docs/58 mục B.5): bảng ghép dòng BOQ giao thầu ↔ dòng BOQ nhận thầu kèm hệ số quy đổi khối lượng.
-- Dùng cho báo cáo So sánh khối lượng giao – nhận (SO_SANH_GIAO_NHAN) và sản lượng tự làm (M21).

-- CreateTable
CREATE TABLE "SubcontractLineMapping" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "subcontractId" UUID NOT NULL,
    "subcontractLineKey" UUID NOT NULL,
    "mainContractId" UUID NOT NULL,
    "mainLineKey" UUID NOT NULL,
    "conversionFactor" DECIMAL(20,4) NOT NULL DEFAULT 1,
    "note" TEXT,
    "confirmedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubcontractLineMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubcontractLineMapping_subcontractId_subcontractLineKey_key"
    ON "SubcontractLineMapping"("subcontractId", "subcontractLineKey");

-- CreateIndex
CREATE INDEX "SubcontractLineMapping_projectId_idx"
    ON "SubcontractLineMapping"("projectId");

-- CreateIndex
CREATE INDEX "SubcontractLineMapping_projectId_mainContractId_mainLineKey_idx"
    ON "SubcontractLineMapping"("projectId", "mainContractId", "mainLineKey");

-- AddForeignKey
ALTER TABLE "SubcontractLineMapping" ADD CONSTRAINT "SubcontractLineMapping_subcontractId_fkey"
    FOREIGN KEY ("subcontractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubcontractLineMapping" ADD CONSTRAINT "SubcontractLineMapping_mainContractId_fkey"
    FOREIGN KEY ("mainContractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
