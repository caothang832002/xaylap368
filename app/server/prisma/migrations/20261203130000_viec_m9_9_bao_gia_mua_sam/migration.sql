-- M9-9 (docs/58 mục E.2, E.3): yêu cầu báo giá, mời nhà cung cấp, báo giá (có hạn và bản gửi lại), quyết định chọn → đơn mua nháp.

-- CreateEnum
CREATE TYPE "QuotationRequestStatus" AS ENUM ('NHAP', 'DA_GUI', 'DONG_NHAN', 'DA_CHON', 'HUY');

-- CreateEnum
CREATE TYPE "QuotationInviteChannel" AS ENUM ('CONG_NHA_CUNG_CAP', 'NGOAI_PHAN_MEM');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('HOP_LE', 'BI_LOAI');

-- CreateEnum
CREATE TYPE "QuotationAwardMode" AS ENUM ('CA_YEU_CAU', 'THEO_DONG');

-- AlterTable
ALTER TABLE "PurchaseOrder"
    ADD COLUMN "quotationId" UUID,
    ADD COLUMN "quotationAwardId" UUID;

-- AlterTable
ALTER TABLE "PurchaseOrderLine"
    ADD COLUMN "quotationId" UUID,
    ADD COLUMN "quotationLineId" UUID;

-- CreateTable
CREATE TABLE "QuotationRequest" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "deliveryLocation" TEXT,
    "deliveryConditions" TEXT,
    "note" TEXT,
    "status" "QuotationRequestStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "QuotationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationRequestLine" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requisitionLineId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "neededDate" DATE,
    "estimatedUnitCost" BIGINT,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "QuotationRequestLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationInvite" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "projectId" UUID,
    "supplierId" UUID NOT NULL,
    "channel" "QuotationInviteChannel" NOT NULL DEFAULT 'NGOAI_PHAN_MEM',
    "sentAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuotationInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quotation" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "projectId" UUID,
    "supplierId" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "isLatest" BOOLEAN NOT NULL DEFAULT true,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "validUntil" DATE,
    "vatRateBp" INTEGER,
    "paymentTerms" TEXT,
    "paymentDays" INTEGER NOT NULL DEFAULT 0,
    "deliveryDays" INTEGER NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "vatAmount" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "note" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'HOP_LE',
    "disqualifyReason" TEXT,
    "enteredById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationLine" (
    "id" UUID NOT NULL,
    "quotationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requestLineId" UUID NOT NULL,
    "unitCost" BIGINT NOT NULL,
    "availableQuantity" DECIMAL(20,4) NOT NULL,
    "lineTotal" BIGINT NOT NULL,
    "substituteNote" TEXT,
    "note" TEXT,

    CONSTRAINT "QuotationLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationAward" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "projectId" UUID,
    "mode" "QuotationAwardMode" NOT NULL,
    "reason" TEXT,
    "warnings" JSONB,
    "chosenById" UUID NOT NULL,
    "chosenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuotationAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationAwardLine" (
    "id" UUID NOT NULL,
    "awardId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requestLineId" UUID NOT NULL,
    "quotationId" UUID NOT NULL,
    "quotationLineId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "purchaseOrderId" UUID,

    CONSTRAINT "QuotationAwardLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseOrder_quotationId_idx" ON "PurchaseOrder"("quotationId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_quotationAwardId_idx" ON "PurchaseOrder"("quotationAwardId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_quotationId_idx" ON "PurchaseOrderLine"("quotationId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_quotationLineId_idx" ON "PurchaseOrderLine"("quotationLineId");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationRequest_projectId_seq_key" ON "QuotationRequest"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationRequest_company_seq_key" ON "QuotationRequest"("seq") WHERE "projectId" IS NULL;

-- CreateIndex
CREATE INDEX "QuotationRequest_projectId_status_idx" ON "QuotationRequest"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationRequestLine_requestId_requisitionLineId_key" ON "QuotationRequestLine"("requestId", "requisitionLineId");

-- CreateIndex
CREATE INDEX "QuotationRequestLine_requestId_idx" ON "QuotationRequestLine"("requestId");

-- CreateIndex
CREATE INDEX "QuotationRequestLine_projectId_idx" ON "QuotationRequestLine"("projectId");

-- CreateIndex
CREATE INDEX "QuotationRequestLine_requisitionLineId_idx" ON "QuotationRequestLine"("requisitionLineId");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationInvite_requestId_supplierId_key" ON "QuotationInvite"("requestId", "supplierId");

-- CreateIndex
CREATE INDEX "QuotationInvite_requestId_idx" ON "QuotationInvite"("requestId");

-- CreateIndex
CREATE INDEX "QuotationInvite_supplierId_idx" ON "QuotationInvite"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_requestId_supplierId_revision_key" ON "Quotation"("requestId", "supplierId", "revision");

-- CreateIndex
CREATE INDEX "Quotation_requestId_isLatest_idx" ON "Quotation"("requestId", "isLatest");

-- CreateIndex
CREATE INDEX "Quotation_supplierId_idx" ON "Quotation"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationLine_quotationId_requestLineId_key" ON "QuotationLine"("quotationId", "requestLineId");

-- CreateIndex
CREATE INDEX "QuotationLine_quotationId_idx" ON "QuotationLine"("quotationId");

-- CreateIndex
CREATE INDEX "QuotationLine_requestLineId_idx" ON "QuotationLine"("requestLineId");

-- CreateIndex
CREATE INDEX "QuotationLine_projectId_idx" ON "QuotationLine"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationAward_requestId_key" ON "QuotationAward"("requestId");

-- CreateIndex
CREATE INDEX "QuotationAward_projectId_idx" ON "QuotationAward"("projectId");

-- CreateIndex
CREATE INDEX "QuotationAward_chosenById_idx" ON "QuotationAward"("chosenById");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationAwardLine_awardId_requestLineId_key" ON "QuotationAwardLine"("awardId", "requestLineId");

-- CreateIndex
CREATE INDEX "QuotationAwardLine_awardId_idx" ON "QuotationAwardLine"("awardId");

-- CreateIndex
CREATE INDEX "QuotationAwardLine_purchaseOrderId_idx" ON "QuotationAwardLine"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "QuotationAwardLine_projectId_idx" ON "QuotationAwardLine"("projectId");

-- AddForeignKey
ALTER TABLE "QuotationRequestLine" ADD CONSTRAINT "QuotationRequestLine_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationInvite" ADD CONSTRAINT "QuotationInvite_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationLine" ADD CONSTRAINT "QuotationLine_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationAward" ADD CONSTRAINT "QuotationAward_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationAwardLine" ADD CONSTRAINT "QuotationAwardLine_awardId_fkey" FOREIGN KEY ("awardId") REFERENCES "QuotationAward"("id") ON DELETE CASCADE ON UPDATE CASCADE;
