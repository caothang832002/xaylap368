-- M19-6b (docs/52 mục 4.6, 4.8): chứng từ xuất kế toán BANG_LUONG khi chốt kỳ lương, ánh xạ thành phần lương và đơn vị sang mã bên kế toán.
-- Chứng từ lương không thuộc dự án: AccountingOutbox.projectId và AccountingRefMismatch.projectId cho phép null.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- AlterEnum
ALTER TYPE "AccountingSourceType" ADD VALUE 'BANG_LUONG';

-- AlterEnum
ALTER TYPE "AccountingMappingKind" ADD VALUE 'DON_VI';
ALTER TYPE "AccountingMappingKind" ADD VALUE 'THANH_PHAN_LUONG';

-- AlterTable
ALTER TABLE "AccountingOutbox" ALTER COLUMN "projectId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "AccountingRefMismatch" ALTER COLUMN "projectId" DROP NOT NULL;
