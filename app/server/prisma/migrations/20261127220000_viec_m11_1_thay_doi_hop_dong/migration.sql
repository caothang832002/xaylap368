-- Việc M11-1 (docs/47 mục 3, 4.1–4.3; PL-25, PL-27, PL-30 — CHUA-DOI-CHIEU): hồ sơ thay đổi hợp đồng, căn cứ, dòng phát sinh, bước duyệt nội bộ.

-- CreateEnum
CREATE TYPE "ContractChangeKind" AS ENUM ('PHAT_SINH', 'DIEU_CHINH_GIA', 'GIA_HAN');

-- CreateEnum
CREATE TYPE "ContractChangeOrigin" AS ENUM ('CDT_YEU_CAU', 'THAY_DOI_THIET_KE', 'DIEU_KIEN_HIEN_TRUONG', 'NHA_THAU_DE_XUAT', 'BIEN_DONG_GIA', 'BAT_KHA_KHANG', 'KHAC');

-- CreateEnum
CREATE TYPE "ContractChangeStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN', 'DA_VAO_PHU_LUC', 'HUY');

-- CreateEnum
CREATE TYPE "ContractChangeSourceKind" AS ENUM ('RFI', 'SU_VIEC_NHAT_KY', 'LENH_DUNG', 'BAN_VE', 'DE_TRINH', 'TON_TAI');

-- CreateEnum
CREATE TYPE "ContractChangePriceBasis" AS ENUM ('DON_GIA_HOP_DONG', 'DON_GIA_TUONG_TU', 'DON_GIA_MOI');

-- CreateEnum
CREATE TYPE "ContractChangeDecision" AS ENUM ('DUYET', 'TRA_LAI');

-- CreateTable
CREATE TABLE "ContractChange" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "ContractChangeKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "origin" "ContractChangeOrigin" NOT NULL,
    "eventDate" DATE NOT NULL,
    "noticeDueDate" DATE,
    "notifiedDate" DATE,
    "noticeDocument" TEXT,
    "status" "ContractChangeStatus" NOT NULL DEFAULT 'NHAP',
    "isSubcontract" BOOLEAN NOT NULL,
    "proposedAmount" BIGINT NOT NULL DEFAULT 0,
    "proposedDays" INTEGER NOT NULL DEFAULT 0,
    "approvedAmount" BIGINT,
    "approvedDays" INTEGER,
    "decisionDate" DATE,
    "decisionDocument" TEXT,
    "decisionNote" TEXT,
    "decidedById" UUID,
    "contractVersionId" UUID,
    "parentChangeId" UUID,
    "approvalPlan" JSONB,
    "approvalRound" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "sentById" UUID,
    "sentAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "ContractChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractChangeSource" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "kind" "ContractChangeSourceKind" NOT NULL,
    "sourceId" UUID NOT NULL,

    CONSTRAINT "ContractChangeSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractChangeLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "partId" UUID NOT NULL,
    "boqLineKey" UUID,
    "code" TEXT,
    "description" TEXT NOT NULL,
    "unit" TEXT,
    "wbsNodeId" UUID,
    "section" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "priceBasis" "ContractChangePriceBasis",
    "priceBasisNote" TEXT,
    "amount" BIGINT NOT NULL,
    "approvedQuantity" DECIMAL(20,4),
    "approvedUnitPrice" BIGINT,
    "approvedAmount" BIGINT,
    "newLineKey" UUID,
    "isSubcontract" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContractChangeLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractChangeApproval" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "level" INTEGER NOT NULL,
    "requiredRole" TEXT NOT NULL,
    "decision" "ContractChangeDecision" NOT NULL,
    "userId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "ContractChangeApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractChange_contractId_seq_key" ON "ContractChange"("contractId", "seq");

-- CreateIndex
CREATE INDEX "ContractChange_projectId_status_idx" ON "ContractChange"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ContractChangeSource_changeId_kind_sourceId_key" ON "ContractChangeSource"("changeId", "kind", "sourceId");

-- CreateIndex
CREATE INDEX "ContractChangeSource_kind_sourceId_idx" ON "ContractChangeSource"("kind", "sourceId");

-- CreateIndex
CREATE INDEX "ContractChangeLine_changeId_idx" ON "ContractChangeLine"("changeId");

-- CreateIndex
CREATE INDEX "ContractChangeLine_contractId_boqLineKey_idx" ON "ContractChangeLine"("contractId", "boqLineKey");

-- CreateIndex
CREATE INDEX "ContractChangeApproval_changeId_round_idx" ON "ContractChangeApproval"("changeId", "round");

-- AddForeignKey
ALTER TABLE "ContractChangeSource" ADD CONSTRAINT "ContractChangeSource_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ContractChange"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractChangeLine" ADD CONSTRAINT "ContractChangeLine_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ContractChange"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractChangeApproval" ADD CONSTRAINT "ContractChangeApproval_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ContractChange"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Bước duyệt nội bộ CHỈ THÊM: chặn sửa, xóa ở cơ sở dữ liệu (docs/47 mục 3).
CREATE OR REPLACE FUNCTION "contract_change_approval_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bước duyệt thay đổi hợp đồng chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ContractChangeApproval_chi_them" BEFORE UPDATE OR DELETE ON "ContractChangeApproval" FOR EACH ROW EXECUTE FUNCTION "contract_change_approval_chi_them"();
