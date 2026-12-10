-- SX-1 (docs/73): ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và tạo phiếu khắc phục (dùng lại bảng SiteIssue).

ALTER TYPE "SiteIssueSourceType" ADD VALUE 'ANH_360';

CREATE TYPE "SitePhoto360PinKind" AS ENUM ('AN_TOAN', 'VE_SINH', 'CHAT_LUONG');

CREATE TABLE "SitePhoto360Pin" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "photoId" UUID NOT NULL,
  "xBp" INTEGER NOT NULL,
  "yBp" INTEGER NOT NULL,
  "kind" "SitePhoto360PinKind" NOT NULL,
  "siteIssueId" UUID NOT NULL,
  "assigneeUserId" UUID,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SitePhoto360Pin_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SitePhoto360Pin_projectId_photoId_idx" ON "SitePhoto360Pin"("projectId", "photoId");
CREATE INDEX "SitePhoto360Pin_projectId_kind_idx" ON "SitePhoto360Pin"("projectId", "kind");
CREATE INDEX "SitePhoto360Pin_siteIssueId_idx" ON "SitePhoto360Pin"("siteIssueId");

ALTER TABLE "SitePhoto360Pin" ADD CONSTRAINT "SitePhoto360Pin_xBp_check" CHECK ("xBp" BETWEEN 0 AND 10000);
ALTER TABLE "SitePhoto360Pin" ADD CONSTRAINT "SitePhoto360Pin_yBp_check" CHECK ("yBp" BETWEEN 0 AND 10000);
ALTER TABLE "SitePhoto360Pin" ADD CONSTRAINT "SitePhoto360Pin_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "SitePhoto360"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SitePhoto360Pin" ADD CONSTRAINT "SitePhoto360Pin_siteIssueId_fkey" FOREIGN KEY ("siteIssueId") REFERENCES "SiteIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
