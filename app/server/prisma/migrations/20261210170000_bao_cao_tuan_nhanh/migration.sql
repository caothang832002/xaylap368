-- SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại — điền khối lượng theo hạng mục, tự cộng kế hoạch so với thực tế và dự báo ngày xong (ước tính).

CREATE TABLE "WeeklyQuickReport" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "weekKey" TEXT NOT NULL,
  "fromDate" DATE NOT NULL,
  "toDate" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NHAP',
  "note" TEXT,
  "authorId" UUID,
  "submittedById" UUID,
  "submittedAt" TIMESTAMP(3),
  "confirmedById" UUID,
  "confirmedAt" TIMESTAMP(3),
  "returnReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WeeklyQuickReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeeklyQuickReport_projectId_weekKey_key" ON "WeeklyQuickReport"("projectId", "weekKey");
CREATE INDEX "WeeklyQuickReport_projectId_fromDate_idx" ON "WeeklyQuickReport"("projectId", "fromDate");

CREATE TABLE "WeeklyQuickReportLine" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "reportId" UUID NOT NULL,
  "itemKey" TEXT NOT NULL,
  "wbsNodeId" UUID,
  "boqLineKey" UUID,
  "description" TEXT NOT NULL,
  "unit" TEXT,
  "reportedQuantity" DECIMAL(18, 4) NOT NULL,
  "manualTotalPlan" DECIMAL(18, 4),
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "WeeklyQuickReportLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeeklyQuickReportLine_reportId_itemKey_key" ON "WeeklyQuickReportLine"("reportId", "itemKey");
CREATE INDEX "WeeklyQuickReportLine_projectId_itemKey_idx" ON "WeeklyQuickReportLine"("projectId", "itemKey");

ALTER TABLE "WeeklyQuickReportLine" ADD CONSTRAINT "WeeklyQuickReportLine_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "WeeklyQuickReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
