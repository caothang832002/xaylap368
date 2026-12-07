-- M32-11 (docs/67 mục 3.5, 4.5 điểm 3, 6.11): kế hoạch sản xuất kinh doanh năm.
-- Kế hoạch nghiệm thu (doanh thu) tháng trong dòng kế hoạch sản lượng M21 (dùng chung phiên bản, duyệt của kế hoạch sản lượng).
ALTER TABLE "OutputPlanLine" ADD COLUMN "plannedAcceptanceAmount" BIGINT NOT NULL DEFAULT 0;

-- Kế hoạch năm của gói thầu dự kiến trúng (M17).
ALTER TABLE "BidOpportunity" ADD COLUMN "planYear" INTEGER;
ALTER TABLE "BidOpportunity" ADD COLUMN "plannedOutputAmount" BIGINT;
ALTER TABLE "BidOpportunity" ADD COLUMN "plannedAcceptanceAmount" BIGINT;
