-- SX-8 (docs/73): ghi chú và đánh dấu trên phiên bản bản vẽ. Không sửa tệp PDF.
-- So sánh chồng lớp tính khi xem, không lưu kết quả.

CREATE TYPE "DrawingMarkupKind" AS ENUM ('GHI_CHU', 'KHUNG', 'TO', 'MUI_TEN');

CREATE TYPE "DrawingMarkupColor" AS ENUM ('DO', 'VANG', 'XANH', 'XANH_DAM');

CREATE TABLE "DrawingMarkup" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "drawingId" UUID NOT NULL,
    "revisionId" UUID NOT NULL,
    "page" INTEGER NOT NULL DEFAULT 1,
    "kind" "DrawingMarkupKind" NOT NULL,
    "color" "DrawingMarkupColor" NOT NULL DEFAULT 'VANG',
    "xBp" INTEGER NOT NULL,
    "yBp" INTEGER NOT NULL,
    "wBp" INTEGER NOT NULL DEFAULT 0,
    "hBp" INTEGER NOT NULL DEFAULT 0,
    "x2Bp" INTEGER,
    "y2Bp" INTEGER,
    "text" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DrawingMarkup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DrawingMarkup_projectId_revisionId_idx" ON "DrawingMarkup"("projectId", "revisionId");

ALTER TABLE "DrawingMarkup" ADD CONSTRAINT "DrawingMarkup_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DrawingMarkup" ADD CONSTRAINT "DrawingMarkup_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DrawingRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DrawingMarkup" ADD CONSTRAINT "DrawingMarkup_xy_check" CHECK ("xBp" BETWEEN 0 AND 10000 AND "yBp" BETWEEN 0 AND 10000 AND "page" BETWEEN 1 AND 500);
ALTER TABLE "DrawingMarkup" ADD CONSTRAINT "DrawingMarkup_wh_check" CHECK ("wBp" BETWEEN 0 AND 10000 AND "hBp" BETWEEN 0 AND 10000 AND ("x2Bp" IS NULL OR "x2Bp" BETWEEN 0 AND 10000) AND ("y2Bp" IS NULL OR "y2Bp" BETWEEN 0 AND 10000));
ALTER TABLE "DrawingMarkup" ADD CONSTRAINT "DrawingMarkup_kind_check" CHECK (
    ("kind" = 'GHI_CHU' AND "text" IS NOT NULL AND btrim("text") <> '' AND "wBp" = 0 AND "hBp" = 0 AND "x2Bp" IS NULL AND "y2Bp" IS NULL)
    OR ("kind" IN ('KHUNG', 'TO') AND "wBp" >= 50 AND "hBp" >= 50 AND "xBp" + "wBp" <= 10000 AND "yBp" + "hBp" <= 10000 AND "x2Bp" IS NULL AND "y2Bp" IS NULL AND "text" IS NULL)
    OR ("kind" = 'MUI_TEN' AND "x2Bp" IS NOT NULL AND "y2Bp" IS NOT NULL AND "wBp" = 0 AND "hBp" = 0 AND "text" IS NULL AND (("xBp" - "x2Bp") * ("xBp" - "x2Bp") + ("yBp" - "y2Bp") * ("yBp" - "y2Bp")) >= 2500)
);
