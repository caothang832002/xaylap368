-- M20-6 (docs/53 mục 3.3, 4.6, 4.8): KPI cá nhân trên khung M18.
-- Giá trị enum mới không dùng trong cùng migration này.

ALTER TYPE "KpiObjectKind" ADD VALUE 'CA_NHAN';

ALTER TABLE "KpiTemplate" ADD COLUMN "jobTitleId" UUID;
ALTER TABLE "KpiTemplate" ADD CONSTRAINT "KpiTemplate_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "KpiScorecard" ADD COLUMN "employeeId" UUID;
ALTER TABLE "KpiScorecard" ADD CONSTRAINT "KpiScorecard_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "KpiScorecard_employeeId_fromDate_idx" ON "KpiScorecard"("employeeId", "fromDate");

ALTER TABLE "KpiScorecardLine" ADD COLUMN "groupProjectId" UUID;
ALTER TABLE "KpiScorecardLine" ADD CONSTRAINT "KpiScorecardLine_groupProjectId_fkey" FOREIGN KEY ("groupProjectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
