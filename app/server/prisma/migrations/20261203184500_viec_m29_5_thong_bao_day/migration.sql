-- M29-5 (docs/62 mục 3.5, 4.5): đăng ký nhận đẩy, lần đã gửi, và đánh dấu ý định đã xử lý.
-- Khóa VAPID chỉ ở biến môi trường, không lưu ở đây.
-- Chữ của lần đã gửi là chữ đã đưa cho dịch vụ đẩy (mặc định không có nội dung tin, PL-45).

ALTER TABLE "ChatPushIntent" ADD COLUMN "sentAt" TIMESTAMP(3);

CREATE INDEX "ChatPushIntent_sentAt_createdAt_idx" ON "ChatPushIntent"("sentAt", "createdAt");

CREATE TABLE "PushSubscription" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushSubscription_endpoint_len" CHECK (char_length("endpoint") BETWEEN 1 AND 2000),
  CONSTRAINT "PushSubscription_label_len" CHECK (char_length("label") BETWEEN 1 AND 80)
);

CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

CREATE TABLE "ChatPushDelivery" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "subscriptionId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "messageCount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatPushDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ChatPushDelivery_messageCount_pos" CHECK ("messageCount" >= 1)
);

CREATE INDEX "ChatPushDelivery_userId_createdAt_idx" ON "ChatPushDelivery"("userId", "createdAt");
CREATE INDEX "ChatPushDelivery_conversationId_idx" ON "ChatPushDelivery"("conversationId");

ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatPushDelivery" ADD CONSTRAINT "ChatPushDelivery_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPushDelivery" ADD CONSTRAINT "ChatPushDelivery_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPushDelivery" ADD CONSTRAINT "ChatPushDelivery_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "PushSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
