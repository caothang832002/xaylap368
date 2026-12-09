-- docs/70: ghim tồn tại hoặc hỏi đáp kỹ thuật lên phiên bản bản vẽ. Tọa độ theo phần vạn.
CREATE TYPE "DrawingPinKind" AS ENUM ('TON_TAI', 'HOI_DAP');
CREATE TYPE "DrawingPinStatus" AS ENUM ('MO', 'DANG_XU_LY', 'DONG', 'HUY');

CREATE TABLE "DrawingPin" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "drawingId" UUID NOT NULL,
    "revisionId" UUID NOT NULL,
    "xBp" INTEGER NOT NULL,
    "yBp" INTEGER NOT NULL,
    "page" INTEGER NOT NULL DEFAULT 1,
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
    CONSTRAINT "DrawingPin_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DrawingPin_projectId_revisionId_idx" ON "DrawingPin"("projectId", "revisionId");
CREATE INDEX "DrawingPin_siteIssueId_idx" ON "DrawingPin"("siteIssueId");
CREATE INDEX "DrawingPin_rfiId_idx" ON "DrawingPin"("rfiId");

ALTER TABLE "DrawingPin" ADD CONSTRAINT "DrawingPin_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DrawingPin" ADD CONSTRAINT "DrawingPin_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DrawingRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DrawingPin" ADD CONSTRAINT "DrawingPin_xy_check" CHECK ("xBp" BETWEEN 0 AND 10000 AND "yBp" BETWEEN 0 AND 10000 AND "page" >= 1);
ALTER TABLE "DrawingPin" ADD CONSTRAINT "DrawingPin_target_check" CHECK (
    ("kind" = 'TON_TAI' AND "siteIssueId" IS NOT NULL AND "rfiId" IS NULL)
    OR ("kind" = 'HOI_DAP' AND "rfiId" IS NOT NULL AND "siteIssueId" IS NULL)
);
