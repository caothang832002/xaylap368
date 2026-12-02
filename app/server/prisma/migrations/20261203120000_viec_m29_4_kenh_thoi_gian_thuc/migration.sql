-- M29-4 (docs/62 mục 4.4, 4.8): nhật ký sự kiện kênh thời gian thực.
-- Không có projectId. Đọc theo thành viên ở tầng nghiệp vụ, không qua lớp lọc phạm vi dự án.
-- Con trỏ tăng đơn điệu. Khoảng trống khi giao dịch hủy là được: máy khách lấy sự kiện có con trỏ lớn hơn mốc đã thấy.

CREATE TYPE "ChatRealtimeKind" AS ENUM (
  'TIN_MOI',
  'THU_HOI',
  'DA_XEM',
  'THANH_VIEN',
  'CUOC_GOI_DEN',
  'CUOC_GOI_KET_THUC',
  'GHI_AM_BAT_DAU',
  'GHI_AM_DUNG'
);

CREATE SEQUENCE "ChatRealtimeEvent_cursor_seq";

CREATE TABLE "ChatRealtimeEvent" (
  "id" UUID NOT NULL,
  "cursor" BIGINT NOT NULL DEFAULT nextval('"ChatRealtimeEvent_cursor_seq"'),
  "kind" "ChatRealtimeKind" NOT NULL,
  "conversationId" UUID NOT NULL,
  "userId" UUID,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatRealtimeEvent_pkey" PRIMARY KEY ("id")
);

ALTER SEQUENCE "ChatRealtimeEvent_cursor_seq" OWNED BY "ChatRealtimeEvent"."cursor";

CREATE UNIQUE INDEX "ChatRealtimeEvent_cursor_key" ON "ChatRealtimeEvent"("cursor");
CREATE INDEX "ChatRealtimeEvent_conversationId_cursor_idx" ON "ChatRealtimeEvent"("conversationId", "cursor");

ALTER TABLE "ChatRealtimeEvent" ADD CONSTRAINT "ChatRealtimeEvent_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatRealtimeEvent" ADD CONSTRAINT "ChatRealtimeEvent_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
