-- M29-3 (docs/62 mục 3.2, 4.2): tìm bỏ dấu trong cuộc trò chuyện.
-- Tệp tin nhắn (Attachment entityType ChatMessage) có thể không thuộc dự án (cuộc trò chuyện 1–1).

ALTER TABLE "ChatMessage" ADD COLUMN "searchText" TEXT;

ALTER TABLE "Attachment" ALTER COLUMN "projectId" DROP NOT NULL;
