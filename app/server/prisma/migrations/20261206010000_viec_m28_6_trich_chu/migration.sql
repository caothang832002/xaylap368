-- M28-6 (docs/61 mục 3.7, 4.7): trích chữ và nhận dạng chữ cho tệp kho hồ sơ.
CREATE TYPE "TextExtractionMethod" AS ENUM ('LOP_CHU_PDF', 'WORD', 'EXCEL', 'OCR');
CREATE TYPE "TextExtractionStatus" AS ENUM ('CHO', 'DANG_CHAY', 'XONG', 'LOI');

CREATE TABLE "TextExtractionJob" (
    "id" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "method" "TextExtractionMethod" NOT NULL,
    "status" "TextExtractionStatus" NOT NULL DEFAULT 'CHO',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "providerCode" TEXT,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "pageCount" INTEGER,
    "runAfter" TIMESTAMP(3),
    "requestedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "TextExtractionJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TextExtractionJob_status_runAfter_idx" ON "TextExtractionJob"("status", "runAfter");
CREATE INDEX "TextExtractionJob_attachmentId_idx" ON "TextExtractionJob"("attachmentId");
ALTER TABLE "TextExtractionJob" ADD CONSTRAINT "TextExtractionJob_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- external luôn false ở bản này (docs/61 mục 4.7; TC-PL-016).
ALTER TABLE "TextExtractionJob" ADD CONSTRAINT "TextExtractionJob_external_check" CHECK ("external" = false);

CREATE TABLE "FileTextPage" (
    "id" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "textFolded" TEXT NOT NULL,
    "confidence" INTEGER,
    "blocks" JSONB,
    "searchVector" tsvector GENERATED ALWAYS AS (to_tsvector('simple', "textFolded")) STORED,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileTextPage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FileTextPage_attachmentId_pageNumber_key" ON "FileTextPage"("attachmentId", "pageNumber");
CREATE INDEX "FileTextPage_searchVector_idx" ON "FileTextPage" USING GIN ("searchVector");
ALTER TABLE "FileTextPage" ADD CONSTRAINT "FileTextPage_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FileTextPage" ADD CONSTRAINT "FileTextPage_pageNumber_check" CHECK ("pageNumber" >= 1);
