-- M22-1 (docs/55 mục 3.1): trạng thái của người xem với từng việc cần xử lý của trung tâm điều hành.
-- Việc cần xử lý không lưu riêng (tính khi xem). Không có projectId: chỉ đọc theo userId của chính người xem.

CREATE TYPE "AttentionItemStatus" AS ENUM ('DA_XEM', 'TAM_AN', 'DA_GIAO_VIEC');

CREATE TYPE "AttentionLevel" AS ENUM ('DO', 'VANG');

CREATE TABLE "AttentionItemState" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "itemKey" TEXT NOT NULL,
  "level" "AttentionLevel" NOT NULL,
  "status" "AttentionItemStatus" NOT NULL,
  "hiddenUntil" DATE,
  "workTaskId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AttentionItemState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AttentionItemState_userId_itemKey_key" ON "AttentionItemState"("userId", "itemKey");

ALTER TABLE "AttentionItemState"
  ADD CONSTRAINT "AttentionItemState_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
