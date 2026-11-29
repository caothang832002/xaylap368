-- M17-2 (docs/51 mục M17.3, M17.4, mục 8): cơ hội dự thầu, hồ sơ nộp (không sửa, không xóa), làm rõ;
-- bảo lãnh dự thầu không cần dự án (Guarantee.projectId tùy chọn, bidOpportunityId).

-- CreateEnum
CREATE TYPE "BidOpportunityStatus" AS ENUM ('THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA', 'KHONG_THAM_GIA', 'DA_NOP', 'TRUNG', 'TRUOT', 'HUY');

-- CreateTable
CREATE TABLE "BidOpportunity" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "packageName" TEXT NOT NULL,
    "projectName" TEXT,
    "inviterId" UUID,
    "source" TEXT,
    "fundingSource" "FundingSource",
    "selectionMethod" TEXT,
    "contractType" TEXT,
    "packagePrice" BIGINT,
    "issueDate" DATE,
    "submissionDeadline" TIMESTAMP(3) NOT NULL,
    "openingAt" TIMESTAMP(3),
    "bidValidityDays" INTEGER,
    "securityAmount" BIGINT,
    "securityValidityDays" INTEGER,
    "requirements" JSONB NOT NULL,
    "jvPlan" JSONB NOT NULL,
    "ownerId" UUID,
    "status" "BidOpportunityStatus" NOT NULL DEFAULT 'THEO_DOI',
    "decisionNote" TEXT,
    "resultDate" DATE,
    "winningPrice" BIGINT,
    "lossReasonCode" TEXT,
    "resultNote" TEXT,
    "winnerName" TEXT,
    "winnerPrice" BIGINT,
    "closedReason" TEXT,
    "convertedProjectId" UUID,
    "convertedAt" TIMESTAMP(3),
    "convertedById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BidOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidSubmission" (
    "id" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "bidPrice" BIGINT NOT NULL,
    "discountAmount" BIGINT,
    "estimateId" UUID,
    "estimateLabel" TEXT,
    "receipt" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidClarification" (
    "id" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "direction" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "dueDate" DATE,
    "createdById" UUID,
    "answeredById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidClarification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BidOpportunity_code_key" ON "BidOpportunity"("code");
CREATE UNIQUE INDEX "BidOpportunity_convertedProjectId_key" ON "BidOpportunity"("convertedProjectId");
CREATE INDEX "BidOpportunity_status_submissionDeadline_idx" ON "BidOpportunity"("status", "submissionDeadline");
CREATE INDEX "BidSubmission_opportunityId_submittedAt_idx" ON "BidSubmission"("opportunityId", "submittedAt");
CREATE INDEX "BidClarification_opportunityId_date_idx" ON "BidClarification"("opportunityId", "date");

-- AddForeignKey
ALTER TABLE "BidSubmission" ADD CONSTRAINT "BidSubmission_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "BidOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BidClarification" ADD CONSTRAINT "BidClarification_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "BidOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable: bảo lãnh dự thầu không cần dự án
ALTER TABLE "Guarantee" ALTER COLUMN "projectId" DROP NOT NULL;
ALTER TABLE "Guarantee" ADD COLUMN "bidOpportunityId" UUID;
ALTER TABLE "GuaranteeAmendment" ALTER COLUMN "projectId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Guarantee_bidOpportunityId_idx" ON "Guarantee"("bidOpportunityId");

-- AddForeignKey
ALTER TABLE "Guarantee" ADD CONSTRAINT "Guarantee_bidOpportunityId_fkey" FOREIGN KEY ("bidOpportunityId") REFERENCES "BidOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- M17.7 số 6: hồ sơ đã nộp không sửa, không xóa — chặn ở cơ sở dữ liệu (như ApprovalStep, M14-2c).
CREATE OR REPLACE FUNCTION "bid_submission_khong_sua"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Hồ sơ dự thầu đã nộp không được sửa, không được xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "BidSubmission_khong_sua" BEFORE UPDATE OR DELETE ON "BidSubmission" FOR EACH ROW EXECUTE FUNCTION "bid_submission_khong_sua"();
