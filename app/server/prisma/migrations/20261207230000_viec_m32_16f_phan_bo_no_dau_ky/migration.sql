-- M32-16f (docs/66 mục 7; docs/67 mục 4.5): phân bổ tiền thu sau ngày chốt vào nợ trên phiếu giá đầu kỳ.
ALTER TABLE "CashAllocation" ADD COLUMN "openingBalanceId" UUID;

CREATE INDEX "CashAllocation_openingBalanceId_idx" ON "CashAllocation"("openingBalanceId");

ALTER TABLE "CashAllocation" ADD CONSTRAINT "CashAllocation_openingBalanceId_fkey" FOREIGN KEY ("openingBalanceId") REFERENCES "ProjectOpeningBalance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
