-- Việc M28-2d (docs/61 mục 3.2, 4.4; PL-73 CHUA-DOI-CHIEU): mốc kết thúc hợp đồng cho thời hạn lưu nhóm KET_THUC_HOP_DONG —
-- ngày kết thúc/thanh lý hợp đồng và gắn tài liệu kho hồ sơ với hợp đồng cùng dự án.

ALTER TABLE "Contract" ADD COLUMN "endedAt" DATE;

ALTER TABLE "ProjectDocument" ADD COLUMN "contractId" UUID;

CREATE INDEX "ProjectDocument_contractId_idx" ON "ProjectDocument"("contractId");

ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
