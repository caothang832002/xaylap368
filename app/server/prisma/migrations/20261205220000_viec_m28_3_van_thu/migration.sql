-- Việc M28-3 (docs/61 mục 3.4, 3.5, 4.5; PL-72 CHUA-DOI-CHIEU): văn thư — sổ (mỗi năm một dòng, cùng mã) và mục sổ.
-- Số cấp trong giao dịch có khóa dòng sổ; số duy nhất trong sổ – năm; hủy giữ số.

CREATE TYPE "CorrespondenceStatus" AS ENUM ('MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY', 'DA_XU_LY', 'LUU_THAM_KHAO', 'NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_PHAT_HANH', 'HUY');

CREATE TABLE "CorrespondenceBook" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "DocumentDirection" NOT NULL,
    "scope" "DocStoreScope" NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "numberPattern" TEXT NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,
    "docTypeCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CorrespondenceBook_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CorrespondenceBook_code_year_key" ON "CorrespondenceBook"("code", "year");
CREATE INDEX "CorrespondenceBook_scope_projectId_idx" ON "CorrespondenceBook"("scope", "projectId");
-- Phạm vi như kho hồ sơ: công ty không có dự án, đơn vị; đơn vị có orgUnitId; dự án có projectId.
ALTER TABLE "CorrespondenceBook" ADD CONSTRAINT "CorrespondenceBook_scope_check" CHECK (
  ("scope" = 'CONG_TY' AND "projectId" IS NULL AND "orgUnitId" IS NULL)
  OR ("scope" = 'DON_VI' AND "projectId" IS NULL AND "orgUnitId" IS NOT NULL)
  OR ("scope" = 'DU_AN' AND "projectId" IS NOT NULL)
);
ALTER TABLE "CorrespondenceBook" ADD CONSTRAINT "CorrespondenceBook_currentNumber_check" CHECK ("currentNumber" >= 0);

CREATE TABLE "Correspondence" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "scope" "DocStoreScope" NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "direction" "DocumentDirection" NOT NULL,
    "number" INTEGER,
    "reference" TEXT,
    "originalReference" TEXT,
    "docTypeCode" TEXT,
    "documentDate" DATE,
    "receivedDate" DATE,
    "issuedDate" DATE,
    "senderPartnerId" UUID,
    "senderName" TEXT,
    "recipients" JSONB NOT NULL DEFAULT '[]',
    "summary" TEXT NOT NULL,
    "signerName" TEXT,
    "confidentiality" "DocConfidentiality" NOT NULL DEFAULT 'BINH_THUONG',
    "urgency" TEXT NOT NULL,
    "pageCount" INTEGER,
    "copyCount" INTEGER,
    "channel" TEXT,
    "contractId" UUID,
    "dueDate" DATE,
    "status" "CorrespondenceStatus" NOT NULL,
    "documentId" UUID,
    "replyToId" UUID,
    "resultNote" TEXT,
    "createdById" UUID NOT NULL,
    "numberedById" UUID,
    "numberedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Correspondence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Correspondence_bookId_number_key" ON "Correspondence"("bookId", "number");
CREATE INDEX "Correspondence_projectId_idx" ON "Correspondence"("projectId");
CREATE INDEX "Correspondence_documentId_idx" ON "Correspondence"("documentId");
CREATE INDEX "Correspondence_replyToId_idx" ON "Correspondence"("replyToId");
CREATE INDEX "Correspondence_bookId_status_idx" ON "Correspondence"("bookId", "status");
ALTER TABLE "Correspondence" ADD CONSTRAINT "Correspondence_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "CorrespondenceBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Correspondence" ADD CONSTRAINT "Correspondence_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Correspondence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Correspondence" ADD CONSTRAINT "Correspondence_number_check" CHECK ("number" IS NULL OR "number" > 0);
-- Văn bản đến có số ngay khi vào sổ; văn bản đi, nội bộ chỉ có số khi phát hành (hủy giữ số đã cấp, nếu có).
ALTER TABLE "Correspondence" ADD CONSTRAINT "Correspondence_number_status_check" CHECK (
  ("direction" = 'DEN' AND "number" IS NOT NULL)
  OR ("direction" <> 'DEN' AND (
    ("status" = 'DA_PHAT_HANH' AND "number" IS NOT NULL)
    OR "status" = 'HUY'
    OR ("status" IN ('NHAP', 'CHO_DUYET', 'DA_DUYET') AND "number" IS NULL)
  ))
);

-- Thư mục "15 Thư từ, công văn đi – đến" của cây hồ sơ dự án (M27) thành tự gom văn thư (docs/61 mục 4.5, 10) — chỉ thư mục mẫu còn trống
-- (chưa có tài liệu, chưa có thư mục con); thư mục đã có tài liệu giữ nguyên là thư mục thường để không làm mất chỗ của tài liệu đã tải.
UPDATE "ProjectFolder" f SET "kind" = 'TU_GOM', "collectKind" = 'VAN_THU', "externalUpload" = false
WHERE f."scope" = 'DU_AN' AND f."templateCode" = '15' AND f."kind" = 'THUONG' AND f."parentId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "ProjectDocument" d WHERE d."folderId" = f."id")
  AND NOT EXISTS (SELECT 1 FROM "ProjectFolder" c WHERE c."parentId" = f."id");
