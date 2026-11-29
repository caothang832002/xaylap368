-- M17-1b (docs/51 mục M17.3, M17.4): công trình đã làm gắn hợp đồng nhận thầu trong phần mềm; số liệu lấy từ M1, M3.

-- AlterTable
ALTER TABLE "ReferenceProject" ADD COLUMN "contractId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceProject_contractId_key" ON "ReferenceProject"("contractId");
