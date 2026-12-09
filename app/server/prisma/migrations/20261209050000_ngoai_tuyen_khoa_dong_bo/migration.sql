-- docs/71: khóa đồng bộ cho chấm vào/ra, biên bản nghiệm thu và đề xuất vật tư lập khi mất mạng.
-- NULL vẫn cho phép nhiều dòng (PostgreSQL). Gửi lại cùng khóa thì máy chủ trả bản đã có.

ALTER TABLE "SiteCheckIn" ADD COLUMN "syncKey" TEXT;
CREATE UNIQUE INDEX "SiteCheckIn_syncKey_key" ON "SiteCheckIn"("syncKey");

ALTER TABLE "AcceptanceRecord" ADD COLUMN "syncKey" TEXT;
CREATE UNIQUE INDEX "AcceptanceRecord_syncKey_key" ON "AcceptanceRecord"("syncKey");

ALTER TABLE "MaterialRequisition" ADD COLUMN "syncKey" TEXT;
CREATE UNIQUE INDEX "MaterialRequisition_syncKey_key" ON "MaterialRequisition"("syncKey");
