-- SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ.

CREATE TYPE "WipHandoverPartyKind" AS ENUM ('TO_DOI', 'HOP_DONG_GIAO_THAU');
CREATE TYPE "WipHandoverStatus" AS ENUM ('NHAP', 'CHO_XAC_NHAN', 'DA_XAC_NHAN', 'HUY');
CREATE TYPE "WipHandoverItemKind" AS ENUM ('VAT_TU', 'THIET_BI');

CREATE TABLE "WipHandover" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "handoverDate" DATE NOT NULL,
    "fromKind" "WipHandoverPartyKind" NOT NULL,
    "fromCrewId" UUID,
    "fromContractId" UUID,
    "toKind" "WipHandoverPartyKind" NOT NULL,
    "toCrewId" UUID,
    "toContractId" UUID,
    "location" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "status" "WipHandoverStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "fromConfirmedById" UUID,
    "fromConfirmedAt" TIMESTAMP(3),
    "fromRepresentative" TEXT,
    "toConfirmedById" UUID,
    "toConfirmedAt" TIMESTAMP(3),
    "toRepresentative" TEXT,
    "returnReason" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WipHandover_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WipHandover_projectId_seq_key" ON "WipHandover"("projectId", "seq");
CREATE INDEX "WipHandover_projectId_status_idx" ON "WipHandover"("projectId", "status");
CREATE INDEX "WipHandover_fromContractId_idx" ON "WipHandover"("fromContractId");
CREATE INDEX "WipHandover_toContractId_idx" ON "WipHandover"("toContractId");
-- Mỗi bên đúng một trong tổ đội, hợp đồng giao thầu, khớp loại.
ALTER TABLE "WipHandover" ADD CONSTRAINT "WipHandover_from_check" CHECK (("fromKind" = 'TO_DOI' AND "fromCrewId" IS NOT NULL AND "fromContractId" IS NULL) OR ("fromKind" = 'HOP_DONG_GIAO_THAU' AND "fromContractId" IS NOT NULL AND "fromCrewId" IS NULL));
ALTER TABLE "WipHandover" ADD CONSTRAINT "WipHandover_to_check" CHECK (("toKind" = 'TO_DOI' AND "toCrewId" IS NOT NULL AND "toContractId" IS NULL) OR ("toKind" = 'HOP_DONG_GIAO_THAU' AND "toContractId" IS NOT NULL AND "toCrewId" IS NULL));

CREATE TABLE "WipHandoverLine" (
    "id" UUID NOT NULL,
    "handoverId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "boqLineKey" UUID,
    "description" TEXT NOT NULL,
    "unit" TEXT,
    "assignedQuantity" DECIMAL(20,4),
    "doneQuantity" DECIMAL(20,4) NOT NULL,
    "remainingQuantity" DECIMAL(20,4),
    "note" TEXT,
    CONSTRAINT "WipHandoverLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WipHandoverLine_handoverId_idx" ON "WipHandoverLine"("handoverId");
CREATE INDEX "WipHandoverLine_projectId_idx" ON "WipHandoverLine"("projectId");
ALTER TABLE "WipHandoverLine" ADD CONSTRAINT "WipHandoverLine_done_check" CHECK ("doneQuantity" >= 0);
ALTER TABLE "WipHandoverLine" ADD CONSTRAINT "WipHandoverLine_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "WipHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WipHandoverItem" (
    "id" UUID NOT NULL,
    "handoverId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "kind" "WipHandoverItemKind" NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "condition" TEXT,
    "note" TEXT,
    CONSTRAINT "WipHandoverItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WipHandoverItem_handoverId_idx" ON "WipHandoverItem"("handoverId");
CREATE INDEX "WipHandoverItem_projectId_idx" ON "WipHandoverItem"("projectId");
ALTER TABLE "WipHandoverItem" ADD CONSTRAINT "WipHandoverItem_quantity_check" CHECK ("quantity" >= 0);
ALTER TABLE "WipHandoverItem" ADD CONSTRAINT "WipHandoverItem_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "WipHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
