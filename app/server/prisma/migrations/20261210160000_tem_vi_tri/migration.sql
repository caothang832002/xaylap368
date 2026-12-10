-- docs/73 SX-4: tem QR vị trí (trụ, nhịp, lý trình) và mục gắn trên tem.
-- Không khóa ngoại sang dự án hay hạng mục. Xóa tem thì xóa mục gắn.

CREATE TYPE "LocationTagKind" AS ENUM ('TRU', 'NHIP', 'LY_TRINH');
CREATE TYPE "LocationTagLinkKind" AS ENUM ('ANH', 'ANH_360', 'BAN_VE', 'HO_SO', 'LOI');

CREATE TABLE "LocationTag" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "kind" "LocationTagKind" NOT NULL,
  "name" TEXT NOT NULL,
  "qrCode" TEXT NOT NULL,
  "wbsNodeId" UUID,
  "chainageFromM" INTEGER,
  "chainageToM" INTEGER,
  "note" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LocationTag_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LocationTag_chainage_check" CHECK (
    ("chainageFromM" IS NULL OR "chainageFromM" >= 0)
    AND ("chainageToM" IS NULL OR ("chainageFromM" IS NOT NULL AND "chainageToM" >= "chainageFromM"))
    AND ("kind" <> 'LY_TRINH' OR "chainageFromM" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX "LocationTag_qrCode_key" ON "LocationTag"("qrCode");
CREATE UNIQUE INDEX "LocationTag_projectId_name_key" ON "LocationTag"("projectId", "name");
CREATE INDEX "LocationTag_projectId_idx" ON "LocationTag"("projectId");

CREATE TABLE "LocationTagLink" (
  "id" UUID NOT NULL,
  "tagId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "kind" "LocationTagLinkKind" NOT NULL,
  "targetId" UUID NOT NULL,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LocationTagLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LocationTagLink_tagId_kind_targetId_key" ON "LocationTagLink"("tagId", "kind", "targetId");
CREATE INDEX "LocationTagLink_projectId_idx" ON "LocationTagLink"("projectId");

ALTER TABLE "LocationTagLink" ADD CONSTRAINT "LocationTagLink_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "LocationTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
