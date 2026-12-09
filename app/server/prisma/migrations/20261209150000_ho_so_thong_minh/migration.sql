-- docs/72: hồ sơ nói một lần, soi ngày, đèn kiểm tra, kế hoạch vốn năm, gia hạn, luật đổi, việc sợ mưa, sổ tay nghiệm thu.
-- Mọi căn cứ pháp lý ghi CHUA-DOI-CHIEU. Tiền là số nguyên đồng.

CREATE TABLE "PublicCapitalPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "amountVnd" BIGINT NOT NULL,
    "agencyDays" INTEGER,
    "note" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PublicCapitalPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PublicCapitalPlan_projectId_fiscalYear_key" ON "PublicCapitalPlan"("projectId", "fiscalYear");
ALTER TABLE "PublicCapitalPlan" ADD CONSTRAINT "PublicCapitalPlan_amount_check" CHECK ("amountVnd" >= 0);
ALTER TABLE "PublicCapitalPlan" ADD CONSTRAINT "PublicCapitalPlan_year_check" CHECK ("fiscalYear" BETWEEN 2000 AND 2100);
ALTER TABLE "PublicCapitalPlan" ADD CONSTRAINT "PublicCapitalPlan_days_check" CHECK ("agencyDays" IS NULL OR ("agencyDays" >= 0 AND "agencyDays" <= 365));

CREATE TABLE "AgencyPaymentMark" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "paymentPeriodId" UUID NOT NULL,
    "sentToAgencyOn" DATE,
    "agencyName" TEXT,
    "moneyBackOn" DATE,
    "amountVnd" BIGINT,
    "note" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgencyPaymentMark_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgencyPaymentMark_paymentPeriodId_key" ON "AgencyPaymentMark"("paymentPeriodId");
CREATE INDEX "AgencyPaymentMark_projectId_idx" ON "AgencyPaymentMark"("projectId");
ALTER TABLE "AgencyPaymentMark" ADD CONSTRAINT "AgencyPaymentMark_amount_check" CHECK ("amountVnd" IS NULL OR "amountVnd" >= 0);

CREATE TABLE "LawTransition" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "replacesTitle" TEXT,
    "effectiveOn" DATE NOT NULL,
    "formNotes" TEXT NOT NULL,
    "transitionNote" TEXT,
    "legalStatus" TEXT NOT NULL DEFAULT 'CHUA_DOI_CHIEU',
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LawTransition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LawTransition_code_key" ON "LawTransition"("code");

-- Hai mốc nêu trong đề xuất. Ngày hiệu lực lấy từ đề xuất, CHƯA đối chiếu bản gốc. Pháp chế sửa được câu chuyển tiếp.
INSERT INTO "LawTransition" ("id", "code", "title", "replacesTitle", "effectiveOn", "formNotes", "transitionNote", "legalStatus", "updatedAt") VALUES
('11111111-1111-4111-8111-111111111207', 'ND-207-2026', 'Nghị định 207/2026/NĐ-CP', 'Nghị định 06/2021/NĐ-CP', DATE '2026-07-01', 'Nhật ký thi công (mô tả Phụ lục IIa trong đề xuất, chưa đối chiếu bản gốc) và danh mục hồ sơ hoàn thành.', 'Chưa nhập điều khoản chuyển tiếp. Cần luật sư đối chiếu.', 'CHUA_DOI_CHIEU', CURRENT_TIMESTAMP),
('11111111-1111-4111-8111-111111111254', 'ND-254-2025', 'Nghị định 254/2025/NĐ-CP', 'Nghị định 99/2021/NĐ-CP', DATE '2025-09-26', 'Hồ sơ thanh toán vốn đầu tư công và kế hoạch vốn năm.', 'Chưa nhập điều khoản chuyển tiếp. Cần luật sư đối chiếu. Chưa ghi số điều về giải ngân trong kế hoạch vốn năm.', 'CHUA_DOI_CHIEU', CURRENT_TIMESTAMP);

CREATE TABLE "AcceptanceHandbookRule" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "workCode" TEXT NOT NULL,
    "workName" TEXT NOT NULL,
    "tests" JSONB NOT NULL,
    "note" TEXT,
    "legalStatus" TEXT NOT NULL DEFAULT 'CHUA_DOI_CHIEU',
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AcceptanceHandbookRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AcceptanceHandbookRule_projectId_workCode_key" ON "AcceptanceHandbookRule"("projectId", "workCode");

CREATE TABLE "ExtensionBundle" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "draftText" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "changeId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExtensionBundle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExtensionBundle_projectId_idx" ON "ExtensionBundle"("projectId");

CREATE TABLE "RainWorkMark" (
    "taskId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sensitive" BOOLEAN NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RainWorkMark_pkey" PRIMARY KEY ("taskId")
);

CREATE INDEX "RainWorkMark_projectId_idx" ON "RainWorkMark"("projectId");
