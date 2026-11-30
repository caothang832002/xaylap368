-- Việc M27-3 (docs/58 mục F.3, F.4): trạng thái theo từng bên của tồn tại, hỏi đáp, đề trình.
-- Mỗi lần đổi là một dòng mới. Trạng thái hiện tại = dòng có seq lớn nhất của bên đó.
-- Cơ sở dữ liệu chặn sửa, xóa (chỉ thêm). Cấu hình theo dự án: chưa có dòng = mặc định trong mã.

-- CreateEnum
CREATE TYPE "PartyObjectType" AS ENUM ('TON_TAI', 'HOI_DAP', 'DE_TRINH');

-- CreateEnum
CREATE TYPE "PartySide" AS ENUM ('NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU');

-- CreateEnum
CREATE TYPE "PartyState" AS ENUM ('CHUA_XEM', 'DANG_XEM', 'DONG_Y', 'KHONG_DONG_Y', 'CAN_BO_SUNG', 'KHONG_AP_DUNG');

-- CreateTable
CREATE TABLE "ProjectPartySetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "tonTai" "PartySide"[] NOT NULL DEFAULT ARRAY[]::"PartySide"[],
    "hoiDap" "PartySide"[] NOT NULL DEFAULT ARRAY[]::"PartySide"[],
    "deTrinh" "PartySide"[] NOT NULL DEFAULT ARRAY[]::"PartySide"[],
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectPartySetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPartySetting_projectId_key" ON "ProjectPartySetting"("projectId");

-- CreateTable
CREATE TABLE "PartyStatus" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "objectType" "PartyObjectType" NOT NULL,
    "objectId" UUID NOT NULL,
    "party" "PartySide" NOT NULL,
    "status" "PartyState" NOT NULL,
    "seq" INTEGER NOT NULL,
    "note" TEXT,
    "recordedName" TEXT,
    "onBehalf" BOOLEAN NOT NULL DEFAULT false,
    "attachmentId" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartyStatus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartyStatus_objectType_objectId_party_seq_key" ON "PartyStatus"("objectType", "objectId", "party", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "PartyStatus_attachmentId_key" ON "PartyStatus"("attachmentId");

-- CreateIndex
CREATE INDEX "PartyStatus_projectId_objectType_objectId_idx" ON "PartyStatus"("projectId", "objectType", "objectId");

-- Trạng thái theo bên không sửa, không xóa được (docs/58 mục F.3: lịch sử chỉ thêm).
CREATE FUNCTION "party_status_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Trạng thái theo bên chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PartyStatus_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "PartyStatus"
FOR EACH ROW EXECUTE FUNCTION "party_status_chi_them"();

CREATE TRIGGER "PartyStatus_khong_xoa_trang" BEFORE TRUNCATE ON "PartyStatus"
FOR EACH STATEMENT EXECUTE FUNCTION "party_status_chi_them"();
