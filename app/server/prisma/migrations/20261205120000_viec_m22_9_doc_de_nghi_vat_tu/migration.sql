-- M22-9 (docs/58 mục H): đọc phiếu đề nghị vật tư bằng giấy → đề xuất vật tư nháp.
ALTER TYPE "DocumentExtractionKind" ADD VALUE 'DE_NGHI_VAT_TU';

ALTER TABLE "DocumentExtraction" ADD COLUMN "requisitionId" UUID;

ALTER TABLE "DocumentExtractionLine" ADD COLUMN "neededDate" DATE,
ADD COLUMN "wbsNodeId" UUID,
ADD COLUMN "boqLineKey" UUID,
ADD COLUMN "locationText" TEXT,
ADD COLUMN "note" TEXT;
