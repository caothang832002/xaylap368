-- SX-5 (docs/73): album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát — có hạn, thu hồi được, lưu vết người xem.

CREATE TABLE "PhotoAlbum" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "periodFrom" DATE,
  "periodTo" DATE,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PhotoAlbum_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PhotoAlbum_projectId_createdAt_idx" ON "PhotoAlbum"("projectId", "createdAt");

CREATE TABLE "PhotoAlbumItem" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "albumId" UUID NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" UUID NOT NULL,
  "caption" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "addedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PhotoAlbumItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PhotoAlbumItem_albumId_sourceType_sourceId_key" ON "PhotoAlbumItem"("albumId", "sourceType", "sourceId");
CREATE INDEX "PhotoAlbumItem_albumId_sortOrder_idx" ON "PhotoAlbumItem"("albumId", "sortOrder");

ALTER TABLE "PhotoAlbumItem" ADD CONSTRAINT "PhotoAlbumItem_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "PhotoAlbum"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PhotoAlbumShare" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "albumId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "canDownload" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "sharedById" UUID NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedById" UUID,
  "openCount" INTEGER NOT NULL DEFAULT 0,
  "lastOpenedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PhotoAlbumShare_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PhotoAlbumShare_userId_idx" ON "PhotoAlbumShare"("userId");
CREATE INDEX "PhotoAlbumShare_albumId_idx" ON "PhotoAlbumShare"("albumId");

ALTER TABLE "PhotoAlbumShare" ADD CONSTRAINT "PhotoAlbumShare_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "PhotoAlbum"("id") ON DELETE CASCADE ON UPDATE CASCADE;
