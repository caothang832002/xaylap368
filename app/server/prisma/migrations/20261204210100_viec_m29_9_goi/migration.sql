-- M29-9 (docs/62 mục 3.4, 4.7, 4.8): cuộc gọi và cờ liên lạc của tài khoản ngoài.
-- Bảng gọi không có projectId. Đọc theo thành viên cuộc trò chuyện.
-- Sự kiện nhà cung cấp chỉ thêm. Không khóa ngoại sang bảng thuộc dự án.

ALTER TABLE "ExternalAccessSetting"
  ADD COLUMN "externalChat" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "externalDirectChat" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "externalCalls" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "CallMediaKind" AS ENUM ('THOAI', 'VIDEO');
CREATE TYPE "CallProviderCode" AS ENUM ('GIA_LAP', 'LIVEKIT_TU_DAT', 'LIVEKIT_CLOUD');
CREATE TYPE "CallStatus" AS ENUM ('DANG_GOI_CHUONG', 'DANG_DIEN_RA', 'DA_KET_THUC', 'NHO', 'TU_CHOI', 'LOI');

CREATE TABLE "CallSession" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "objectType" TEXT,
  "objectId" UUID,
  "kind" "CallMediaKind" NOT NULL,
  "providerCode" "CallProviderCode" NOT NULL,
  "providerRoom" TEXT NOT NULL,
  "startedById" UUID NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "status" "CallStatus" NOT NULL,
  "screenShare" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CallSession_providerRoom_key" ON "CallSession"("providerRoom");
CREATE INDEX "CallSession_conversationId_status_idx" ON "CallSession"("conversationId", "status");
CREATE INDEX "CallSession_startedById_idx" ON "CallSession"("startedById");
CREATE INDEX "CallSession_objectType_objectId_idx" ON "CallSession"("objectType", "objectId");

ALTER TABLE "CallSession"
  ADD CONSTRAINT "CallSession_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CallSession"
  ADD CONSTRAINT "CallSession_startedById_fkey"
  FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CallParticipant" (
  "id" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "joinedAt" TIMESTAMP(3),
  "leftAt" TIMESTAMP(3),
  "declinedAt" TIMESTAMP(3),
  "providerIdentity" TEXT NOT NULL,
  CONSTRAINT "CallParticipant_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CallParticipant_sessionId_userId_idx" ON "CallParticipant"("sessionId", "userId");
CREATE INDEX "CallParticipant_userId_idx" ON "CallParticipant"("userId");

ALTER TABLE "CallParticipant"
  ADD CONSTRAINT "CallParticipant_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "CallSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CallParticipant"
  ADD CONSTRAINT "CallParticipant_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CallProviderEvent" (
  "id" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "signatureValid" BOOLEAN NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallProviderEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CallProviderEvent_sessionId_receivedAt_idx" ON "CallProviderEvent"("sessionId", "receivedAt");

ALTER TABLE "CallProviderEvent"
  ADD CONSTRAINT "CallProviderEvent_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "CallSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "call_provider_event_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sự kiện nhà cung cấp cuộc gọi chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CallProviderEvent_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "CallProviderEvent"
FOR EACH ROW EXECUTE FUNCTION "call_provider_event_chi_them"();

CREATE TRIGGER "CallProviderEvent_khong_xoa_trang" BEFORE TRUNCATE ON "CallProviderEvent"
FOR EACH STATEMENT EXECUTE FUNCTION "call_provider_event_chi_them"();
