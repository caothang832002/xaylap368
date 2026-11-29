-- M17-3 (docs/51 mục M17.3 "Giá dự thầu", M17.4; BID-02): giá dự thầu có phương án và phiên bản, dòng, phân tích đơn giá, bảng giá phương án.

-- CreateEnum
CREATE TYPE "BidEstimateStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET');
CREATE TYPE "BidCostKind" AS ENUM ('VAT_LIEU', 'NHAN_CONG', 'MAY', 'VAN_CHUYEN', 'THAU_PHU', 'KHAC');
CREATE TYPE "BidPriceSource" AS ENUM ('NHAP_TAY', 'GIA_MUA_GAN_NHAT', 'THUC_TE_CONG_TRINH', 'BANG_GIA_PHUONG_AN');

-- CreateTable
CREATE TABLE "BidEstimate" (
    "id" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "option" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "BidEstimateStatus" NOT NULL DEFAULT 'NHAP',
    "assumptions" TEXT,
    "overheadBp" INTEGER,
    "contingencyBp" INTEGER,
    "profitBp" INTEGER,
    "vatEnabled" BOOLEAN NOT NULL DEFAULT false,
    "vatRateBp" INTEGER,
    "basedOnId" UUID,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BidEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidEstimateLine" (
    "id" UUID NOT NULL,
    "estimateId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "wbsName" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BidEstimateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidEstimateCost" (
    "id" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "kind" "BidCostKind" NOT NULL,
    "objectKey" TEXT NOT NULL,
    "objectName" TEXT NOT NULL,
    "materialId" UUID,
    "norm" DECIMAL(20,6) NOT NULL,
    "unitPrice" BIGINT,
    "priceSource" "BidPriceSource" NOT NULL DEFAULT 'NHAP_TAY',
    "sourceRef" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BidEstimateCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidPriceItem" (
    "id" UUID NOT NULL,
    "estimateId" UUID NOT NULL,
    "kind" "BidCostKind" NOT NULL,
    "objectKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "unitPrice" BIGINT NOT NULL,

    CONSTRAINT "BidPriceItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BidEstimate_opportunityId_option_version_key" ON "BidEstimate"("opportunityId", "option", "version");
CREATE UNIQUE INDEX "BidEstimateLine_estimateId_code_key" ON "BidEstimateLine"("estimateId", "code");
CREATE UNIQUE INDEX "BidPriceItem_estimateId_kind_objectKey_key" ON "BidPriceItem"("estimateId", "kind", "objectKey");

-- AddForeignKey
ALTER TABLE "BidEstimate" ADD CONSTRAINT "BidEstimate_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "BidOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BidEstimateLine" ADD CONSTRAINT "BidEstimateLine_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "BidEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BidEstimateCost" ADD CONSTRAINT "BidEstimateCost_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "BidEstimateLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BidPriceItem" ADD CONSTRAINT "BidPriceItem_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "BidEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
