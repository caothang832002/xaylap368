-- M29-8 (docs/62 mục 3.3, 4.6): gắn tin nhắn làm căn cứ.
-- Bản chụp và mã băm chỉ thêm. Không có projectId — đọc không đi qua lớp lọc phạm vi dự án.
-- Không khóa ngoại sang bảng thuộc dự án, không khóa ngoại User (xóa dữ liệu cá nhân là M29-11).

CREATE TYPE "ChatEvidenceTarget" AS ENUM (
  'NHAT_KY',
  'TON_TAI',
  'HOI_DAP',
  'DE_TRINH',
  'THAY_DOI_HOP_DONG',
  'CONG_VIEC',
  'TAI_LIEU_KHO'
);

CREATE TABLE "ChatEvidenceLink" (
  "id" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  "targetType" "ChatEvidenceTarget" NOT NULL,
  "targetId" UUID NOT NULL,
  "snapshot" JSONB NOT NULL,
  "snapshotHash" TEXT NOT NULL,
  "linkedById" UUID NOT NULL,
  "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  CONSTRAINT "ChatEvidenceLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatEvidenceLink_messageId_targetType_targetId_key" ON "ChatEvidenceLink"("messageId", "targetType", "targetId");
CREATE INDEX "ChatEvidenceLink_targetType_targetId_idx" ON "ChatEvidenceLink"("targetType", "targetId");
CREATE INDEX "ChatEvidenceLink_messageId_idx" ON "ChatEvidenceLink"("messageId");

ALTER TABLE "ChatEvidenceLink"
  ADD CONSTRAINT "ChatEvidenceLink_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "chat_evidence_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Căn cứ từ tin nhắn chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ChatEvidenceLink_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "ChatEvidenceLink"
FOR EACH ROW EXECUTE FUNCTION "chat_evidence_chi_them"();

CREATE TRIGGER "ChatEvidenceLink_khong_xoa_trang" BEFORE TRUNCATE ON "ChatEvidenceLink"
FOR EACH STATEMENT EXECUTE FUNCTION "chat_evidence_chi_them"();
