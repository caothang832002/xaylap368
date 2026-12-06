-- Việc M28-13 (docs/61 mục 4.8): tìm theo nghĩa — việc lập chỉ mục, đoạn đã nhúng (véc-tơ), nhà cung cấp véc-tơ trong nhật ký tìm.
-- Máy chủ kiểm thử và máy chủ chạy thử chưa có phần mở rộng pgvector: véc-tơ lưu mảng double precision, so bằng hàm xl_dot dưới đây.

-- CreateEnum
CREATE TYPE "EmbeddingJobStatus" AS ENUM ('CHO', 'DANG_CHAY', 'XONG', 'LOI');
CREATE TYPE "EmbeddingSegmentKind" AS ENUM ('TRANG', 'ANH', 'AM_THANH', 'VIDEO');

-- AlterTable
ALTER TABLE "DocumentSearchLog" ADD COLUMN "semanticProvider" TEXT;

-- CreateTable
CREATE TABLE "EmbeddingJob" (
    "id" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" "EmbeddingJobStatus" NOT NULL DEFAULT 'CHO',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "providerCode" TEXT,
    "model" TEXT,
    "segmentCount" INTEGER,
    "runAfter" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "EmbeddingJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EmbeddingJob_status_runAfter_idx" ON "EmbeddingJob"("status", "runAfter");
CREATE INDEX "EmbeddingJob_attachmentId_idx" ON "EmbeddingJob"("attachmentId");
ALTER TABLE "EmbeddingJob" ADD CONSTRAINT "EmbeddingJob_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "FileEmbedding" (
    "id" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "kind" "EmbeddingSegmentKind" NOT NULL,
    "pageNumber" INTEGER,
    "startMs" INTEGER,
    "endMs" INTEGER,
    "providerCode" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dim" INTEGER NOT NULL,
    "vector" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileEmbedding_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileEmbedding_attachmentId_idx" ON "FileEmbedding"("attachmentId");
ALTER TABLE "FileEmbedding" ADD CONSTRAINT "FileEmbedding_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Số chiều khớp độ dài véc-tơ.
ALTER TABLE "FileEmbedding" ADD CONSTRAINT "FileEmbedding_dim_check" CHECK ("dim" > 0 AND cardinality("vector") = "dim");

-- Tích vô hướng hai véc-tơ cùng số chiều (đã chuẩn hóa độ dài 1 nên bằng độ giống cosin). Khác số chiều → NULL.
CREATE OR REPLACE FUNCTION "xl_dot"(a DOUBLE PRECISION[], b DOUBLE PRECISION[]) RETURNS DOUBLE PRECISION
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN cardinality(a) = cardinality(b) THEN (SELECT sum(x * y) FROM unnest(a, b) AS t(x, y)) END
$$;
