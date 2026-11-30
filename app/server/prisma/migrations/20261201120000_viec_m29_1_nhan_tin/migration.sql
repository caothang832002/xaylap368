-- M29-1 (docs/62 mục 3.1, 3.2, 3.5, 3.6): nhắn tin nội bộ — cuộc trò chuyện, thành viên, tin,
-- đã đọc thông báo xử lý dữ liệu, mức thông báo, ý định gửi đẩy.
-- Đọc tin không đi qua lớp lọc phạm vi dự án: kiểm thành viên ở tầng nghiệp vụ.

CREATE TYPE "ChatConversationKind" AS ENUM ('MOT_MOT', 'NHOM', 'DU_AN', 'DON_VI', 'DOI_TUONG');
CREATE TYPE "ChatMemberRole" AS ENUM ('QUAN_TRI_NHOM', 'THANH_VIEN');
CREATE TYPE "ChatMemberSource" AS ENUM ('TU_THEM', 'TU_GOM');
CREATE TYPE "ChatMessageKind" AS ENUM ('VAN_BAN', 'ANH', 'TEP', 'VI_TRI', 'HE_THONG', 'CUOC_GOI');
CREATE TYPE "ChatNotifyLevel" AS ENUM ('TAT_CA', 'CHI_NHAC_TEN', 'TAT');
CREATE TYPE "ChatPushReason" AS ENUM ('TIN', 'NHAC_TEN');

CREATE TABLE "ChatConversation" (
  "id" UUID NOT NULL,
  "kind" "ChatConversationKind" NOT NULL,
  "name" TEXT,
  "avatarAttachmentId" UUID,
  "projectId" UUID,
  "orgUnitId" UUID,
  "objectType" TEXT,
  "objectId" TEXT,
  "allowExternal" BOOLEAN NOT NULL DEFAULT false,
  "createdById" UUID,
  "archivedAt" TIMESTAMP(3),
  "lastSeq" INTEGER NOT NULL DEFAULT 0,
  "lastMessageAt" TIMESTAMP(3),
  "directKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatConversation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatConversation_directKey_key" ON "ChatConversation"("directKey");
CREATE INDEX "ChatConversation_projectId_idx" ON "ChatConversation"("projectId");
CREATE INDEX "ChatConversation_orgUnitId_idx" ON "ChatConversation"("orgUnitId");
CREATE INDEX "ChatConversation_objectType_objectId_idx" ON "ChatConversation"("objectType", "objectId");
CREATE INDEX "ChatConversation_kind_idx" ON "ChatConversation"("kind");

ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_last_seq_nonneg" CHECK ("lastSeq" >= 0);
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_direct_check" CHECK (
  ("kind" = 'MOT_MOT' AND "directKey" IS NOT NULL AND "name" IS NULL)
  OR ("kind" <> 'MOT_MOT' AND "directKey" IS NULL)
);

CREATE TABLE "ChatMember" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" "ChatMemberRole" NOT NULL,
  "source" "ChatMemberSource" NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  "lastReadSeq" INTEGER NOT NULL DEFAULT 0,
  "mutedUntil" TIMESTAMP(3),
  "pinnedAt" TIMESTAMP(3),
  CONSTRAINT "ChatMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatMember_conversationId_userId_key" ON "ChatMember"("conversationId", "userId");
CREATE INDEX "ChatMember_userId_idx" ON "ChatMember"("userId");

ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_read_seq_nonneg" CHECK ("lastReadSeq" >= 0);

CREATE TABLE "ChatMessage" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "senderId" UUID,
  "clientMessageId" UUID,
  "kind" "ChatMessageKind" NOT NULL,
  "body" TEXT,
  "replyToId" UUID,
  "replySnapshot" TEXT,
  "mentionUserIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "mentionAll" BOOLEAN NOT NULL DEFAULT false,
  "latitude" DECIMAL(9, 6),
  "longitude" DECIMAL(9, 6),
  "accuracyMeters" INTEGER,
  "locationLabel" TEXT,
  "clientCreatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "queuedOffline" BOOLEAN NOT NULL DEFAULT false,
  "recalledAt" TIMESTAMP(3),
  "recalledById" UUID,
  "evidenceLocked" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatMessage_conversationId_seq_key" ON "ChatMessage"("conversationId", "seq");
CREATE UNIQUE INDEX "ChatMessage_senderId_clientMessageId_key" ON "ChatMessage"("senderId", "clientMessageId");
CREATE INDEX "ChatMessage_conversationId_createdAt_idx" ON "ChatMessage"("conversationId", "createdAt");

ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_seq_positive" CHECK ("seq" > 0);
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_body_len" CHECK ("body" IS NULL OR char_length("body") <= 4000);
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_snapshot_len" CHECK ("replySnapshot" IS NULL OR char_length("replySnapshot") <= 200);
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_latitude_range" CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90));
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_longitude_range" CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180));
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_accuracy_nonneg" CHECK ("accuracyMeters" IS NULL OR "accuracyMeters" >= 0);

CREATE TABLE "ChatDataNoticeAck" (
  "userId" UUID NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChatDataNoticeAck_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "ChatNotificationPref" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "level" "ChatNotifyLevel" NOT NULL,
  "quietFrom" TEXT,
  "quietTo" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatNotificationPref_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatNotificationPref_userId_scopeKey_key" ON "ChatNotificationPref"("userId", "scopeKey");
CREATE INDEX "ChatNotificationPref_userId_idx" ON "ChatNotificationPref"("userId");

CREATE TABLE "ChatPushIntent" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  "reason" "ChatPushReason" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatPushIntent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatPushIntent_userId_messageId_key" ON "ChatPushIntent"("userId", "messageId");
CREATE INDEX "ChatPushIntent_userId_createdAt_idx" ON "ChatPushIntent"("userId", "createdAt");
CREATE INDEX "ChatPushIntent_conversationId_idx" ON "ChatPushIntent"("conversationId");

ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "ChatMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_recalledById_fkey" FOREIGN KEY ("recalledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ChatDataNoticeAck" ADD CONSTRAINT "ChatDataNoticeAck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatNotificationPref" ADD CONSTRAINT "ChatNotificationPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPushIntent" ADD CONSTRAINT "ChatPushIntent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPushIntent" ADD CONSTRAINT "ChatPushIntent_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPushIntent" ADD CONSTRAINT "ChatPushIntent_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
