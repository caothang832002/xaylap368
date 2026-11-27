-- Việc M8-3 (docs/46 mục M8; PL-17, PL-18 — CHUA-DOI-CHIEU): yêu cầu xuất, xóa dữ liệu cá nhân của chủ thể; sổ đăng ký chức năng AI.

-- CreateEnum
CREATE TYPE "PersonalDataRequestKind" AS ENUM ('XUAT', 'XOA');

-- CreateEnum
CREATE TYPE "PersonalDataSubjectType" AS ENUM ('NGUOI_DUNG', 'NHAN_SU_CHU_CHOT');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "personalDataErasedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "KeyPersonnel" ADD COLUMN "personalDataErasedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AiFunctionRegistration" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "riskLevel" TEXT NOT NULL DEFAULT 'CHUA_PHAN_LOAI',
    "riskNote" TEXT,
    "supervisorId" UUID,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiFunctionRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalDataRequest" (
    "id" UUID NOT NULL,
    "kind" "PersonalDataRequestKind" NOT NULL,
    "subjectType" "PersonalDataSubjectType" NOT NULL,
    "subjectId" UUID NOT NULL,
    "basis" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "handledById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalDataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiFunctionRegistration_code_key" ON "AiFunctionRegistration"("code");

-- CreateIndex
CREATE INDEX "PersonalDataRequest_subjectType_subjectId_idx" ON "PersonalDataRequest"("subjectType", "subjectId");

-- Sổ yêu cầu dữ liệu cá nhân CHỈ THÊM: chặn sửa, xóa ở cơ sở dữ liệu (như nhật ký truy cập).
CREATE OR REPLACE FUNCTION "personal_data_request_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sổ yêu cầu dữ liệu cá nhân chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PersonalDataRequest_chi_them" BEFORE UPDATE OR DELETE ON "PersonalDataRequest" FOR EACH ROW EXECUTE FUNCTION "personal_data_request_chi_them"();
