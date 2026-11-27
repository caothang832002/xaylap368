-- Việc M8-2 (docs/46 mục M8): nhật ký truy cập (chỉ thêm) và tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ).

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'TU_VAN_GIAM_SAT';
ALTER TYPE "Role" ADD VALUE 'CHU_DAU_TU';
ALTER TYPE "Role" ADD VALUE 'THAU_PHU';

-- CreateEnum
CREATE TYPE "AccessLogKind" AS ENUM ('DANG_NHAP', 'DANG_NHAP_THAT_BAI', 'XEM_NHAY_CAM', 'XUAT_NHAY_CAM', 'DOI_QUYEN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "external" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partnerId" UUID,
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "invitedById" UUID;

-- CreateTable
CREATE TABLE "AccessLog" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" "AccessLogKind" NOT NULL,
    "userId" UUID,
    "username" TEXT NOT NULL,
    "category" TEXT,
    "projectId" UUID,
    "method" TEXT,
    "path" TEXT,
    "detail" JSONB,

    CONSTRAINT "AccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccessLog_userId_at_idx" ON "AccessLog"("userId", "at");

-- CreateIndex
CREATE INDEX "AccessLog_at_idx" ON "AccessLog"("at");

-- CreateIndex
CREATE INDEX "AccessLog_kind_at_idx" ON "AccessLog"("kind", "at");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Nhật ký truy cập không sửa, không xóa được (docs/46 mục M8): chặn ngay ở cơ sở dữ liệu, không chỉ ở API.
-- Viết tay (Prisma không mô tả được trigger).
CREATE FUNCTION "AccessLog_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký truy cập chỉ được thêm, không sửa, không xóa được.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AccessLog_khong_sua_xoa" BEFORE UPDATE OR DELETE ON "AccessLog"
FOR EACH ROW EXECUTE FUNCTION "AccessLog_chi_them"();

CREATE TRIGGER "AccessLog_khong_xoa_trang" BEFORE TRUNCATE ON "AccessLog"
FOR EACH STATEMENT EXECUTE FUNCTION "AccessLog_chi_them"();
