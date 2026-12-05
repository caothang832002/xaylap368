-- Việc M28-1 (docs/61 mục 3.1–3.3, 4.9, 5): kho hồ sơ toàn công ty — mở rộng bảng hồ sơ dự án của M27 (không đổi tên bảng).
-- Phạm vi CONG_TY, DON_VI, DU_AN; projectId thành tùy chọn; ràng buộc CHECK theo phạm vi; chỉ định người xem; vai trò VAN_THU.
-- Bản ghi M27 đã có giữ phạm vi DU_AN (giá trị mặc định).

ALTER TYPE "Role" ADD VALUE 'VAN_THU';

CREATE TYPE "DocStoreScope" AS ENUM ('CONG_TY', 'DON_VI', 'DU_AN');
CREATE TYPE "DocConfidentiality" AS ENUM ('BINH_THUONG', 'HAN_CHE', 'MAT');
CREATE TYPE "DocDisposalStatus" AS ENUM ('KHONG', 'DEN_HAN', 'DE_NGHI_HUY', 'DA_HUY_TEP');
CREATE TYPE "DocTextStatus" AS ENUM ('CHUA', 'DANG_XU_LY', 'XONG', 'LOI', 'KHONG_AP_DUNG');
CREATE TYPE "DocAccessLevel" AS ENUM ('XEM', 'XEM_TAI');

-- Thư mục
ALTER TABLE "ProjectFolder" ALTER COLUMN "projectId" DROP NOT NULL;
ALTER TABLE "ProjectFolder" ADD COLUMN "scope" "DocStoreScope" NOT NULL DEFAULT 'DU_AN';
ALTER TABLE "ProjectFolder" ADD COLUMN "orgUnitId" UUID;
ALTER TABLE "ProjectFolder" ADD COLUMN "defaultDocType" TEXT;
ALTER TABLE "ProjectFolder" ADD COLUMN "defaultConfidentiality" "DocConfidentiality";
ALTER TABLE "ProjectFolder" ADD COLUMN "uploadRoles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProjectFolder" ADD CONSTRAINT "ProjectFolder_scope_check" CHECK (
    ("scope" = 'DU_AN' AND "projectId" IS NOT NULL AND "orgUnitId" IS NULL)
 OR ("scope" = 'DON_VI' AND "orgUnitId" IS NOT NULL AND "projectId" IS NULL)
 OR ("scope" = 'CONG_TY' AND "projectId" IS NULL AND "orgUnitId" IS NULL)
);
ALTER TABLE "ProjectFolder" ADD CONSTRAINT "ProjectFolder_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ProjectFolder_scope_orgUnitId_idx" ON "ProjectFolder"("scope", "orgUnitId");
-- Mã mẫu duy nhất trong cây công ty và trong cây mỗi đơn vị (cây dự án đã có khóa duy nhất projectId + templateCode).
CREATE UNIQUE INDEX "ProjectFolder_company_template_key" ON "ProjectFolder"("templateCode") WHERE "scope" = 'CONG_TY';
CREATE UNIQUE INDEX "ProjectFolder_unit_template_key" ON "ProjectFolder"("orgUnitId", "templateCode") WHERE "scope" = 'DON_VI';

-- Tài liệu
ALTER TABLE "ProjectDocument" ALTER COLUMN "projectId" DROP NOT NULL;
ALTER TABLE "ProjectDocument" ADD COLUMN "scope" "DocStoreScope" NOT NULL DEFAULT 'DU_AN';
ALTER TABLE "ProjectDocument" ADD COLUMN "orgUnitId" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "docTypeCode" TEXT;
ALTER TABLE "ProjectDocument" ADD COLUMN "confidentiality" "DocConfidentiality" NOT NULL DEFAULT 'BINH_THUONG';
ALTER TABLE "ProjectDocument" ADD COLUMN "summary" TEXT;
ALTER TABLE "ProjectDocument" ADD COLUMN "signerName" TEXT;
ALTER TABLE "ProjectDocument" ADD COLUMN "issuedAt" TIMESTAMP(3);
ALTER TABLE "ProjectDocument" ADD COLUMN "issuedById" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "retentionGroup" TEXT;
ALTER TABLE "ProjectDocument" ADD COLUMN "retentionUntil" DATE;
ALTER TABLE "ProjectDocument" ADD COLUMN "legalHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectDocument" ADD COLUMN "legalHoldReason" TEXT;
ALTER TABLE "ProjectDocument" ADD COLUMN "legalHoldById" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "legalHoldAt" TIMESTAMP(3);
ALTER TABLE "ProjectDocument" ADD COLUMN "disposalStatus" "DocDisposalStatus" NOT NULL DEFAULT 'KHONG';
ALTER TABLE "ProjectDocument" ADD COLUMN "textStatus" "DocTextStatus" NOT NULL DEFAULT 'CHUA';
ALTER TABLE "ProjectDocument" ADD COLUMN "correspondenceId" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "hasPaperOriginal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectDocument" ADD COLUMN "paperLocation" TEXT;
ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_scope_check" CHECK (
    ("scope" = 'DU_AN' AND "projectId" IS NOT NULL AND "orgUnitId" IS NULL)
 OR ("scope" = 'DON_VI' AND "orgUnitId" IS NOT NULL AND "projectId" IS NULL)
 OR ("scope" = 'CONG_TY' AND "projectId" IS NULL AND "orgUnitId" IS NULL)
);
ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ProjectDocument_scope_orgUnitId_idx" ON "ProjectDocument"("scope", "orgUnitId");
CREATE INDEX "ProjectDocument_folderId_idx" ON "ProjectDocument"("folderId");

-- Phiên bản: tài liệu công ty, đơn vị không có dự án.
ALTER TABLE "ProjectDocumentVersion" ALTER COLUMN "projectId" DROP NOT NULL;

-- Chỉ định người xem
CREATE TABLE "DocumentAccessGrant" (
    "id" UUID NOT NULL,
    "documentId" UUID,
    "folderId" UUID,
    "userId" UUID NOT NULL,
    "level" "DocAccessLevel" NOT NULL DEFAULT 'XEM',
    "reason" TEXT NOT NULL,
    "grantedById" UUID,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentAccessGrant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentAccessGrant_target_check" CHECK (("documentId" IS NULL) <> ("folderId" IS NULL))
);
CREATE INDEX "DocumentAccessGrant_userId_idx" ON "DocumentAccessGrant"("userId");
CREATE INDEX "DocumentAccessGrant_documentId_idx" ON "DocumentAccessGrant"("documentId");
CREATE INDEX "DocumentAccessGrant_folderId_idx" ON "DocumentAccessGrant"("folderId");
ALTER TABLE "DocumentAccessGrant" ADD CONSTRAINT "DocumentAccessGrant_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentAccessGrant" ADD CONSTRAINT "DocumentAccessGrant_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "ProjectFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
