-- Mã định mức khi nhập dự toán Excel (Eta, GXD). Chưa đối chiếu tệp xuất thật.
ALTER TABLE "BoqLine" ADD COLUMN "normCode" TEXT;
ALTER TABLE "CostBudgetLine" ADD COLUMN "normCode" TEXT;
