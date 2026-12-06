-- M32-12 (docs/67 mục 3.6, 4.7): thép quy đổi — đường kính, đơn trọng ở danh mục vật tư; dòng phiếu kho nhập theo mét dài.

ALTER TABLE "Material" ADD COLUMN "diameterMm" INTEGER;
ALTER TABLE "Material" ADD COLUMN "unitWeightKgPerM" DECIMAL(20,4);
ALTER TABLE "Material" ADD CONSTRAINT "Material_unitWeight_check" CHECK ("unitWeightKgPerM" IS NULL OR ("unitWeightKgPerM" > 0 AND "unitWeightKgPerM" <= 100));
ALTER TABLE "Material" ADD CONSTRAINT "Material_diameter_check" CHECK ("diameterMm" IS NULL OR ("diameterMm" BETWEEN 1 AND 100));

ALTER TABLE "StockVoucherLine" ADD COLUMN "inputLengthM" DECIMAL(20,4);
ALTER TABLE "StockVoucherLine" ADD COLUMN "unitWeightUsed" DECIMAL(20,4);
-- Nhập theo mét thì phải chụp đơn trọng.
ALTER TABLE "StockVoucherLine" ADD CONSTRAINT "StockVoucherLine_length_check" CHECK ("inputLengthM" IS NULL OR ("unitWeightUsed" IS NOT NULL AND "unitWeightUsed" > 0));
