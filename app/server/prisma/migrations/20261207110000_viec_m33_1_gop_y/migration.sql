-- M33-1 (docs/68): phiếu góp ý của người dùng và tin trả lời. Tệp đính kèm dùng bảng Attachment (entityType GopY, GopYTinNhan).

-- CreateTable
CREATE TABLE "Feedback" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'MOI',
    "priority" TEXT NOT NULL,
    "priorityManual" BOOLEAN NOT NULL DEFAULT false,
    "impact" TEXT,
    "hasWorkaround" BOOLEAN,
    "route" TEXT,
    "url" TEXT,
    "userAgent" TEXT,
    "screenSize" TEXT,
    "appVersion" TEXT,
    "reporterId" UUID NOT NULL,
    "handlerId" UUID,
    "fixVersion" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "reopenReason" TEXT,
    "satisfaction" INTEGER,
    "unreadForReporter" BOOLEAN NOT NULL DEFAULT false,
    "unreadForHandler" BOOLEAN NOT NULL DEFAULT true,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstResponseAt" TIMESTAMP(3),
    "responseDueAt" TIMESTAMP(3),
    "fixDueAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackMessage" (
    "id" UUID NOT NULL,
    "feedbackId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "fromHandler" BOOLEAN NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_seq_key" ON "Feedback"("seq");
CREATE INDEX "Feedback_reporterId_lastMessageAt_idx" ON "Feedback"("reporterId", "lastMessageAt");
CREATE INDEX "Feedback_status_lastMessageAt_idx" ON "Feedback"("status", "lastMessageAt");
CREATE INDEX "FeedbackMessage_feedbackId_createdAt_idx" ON "FeedbackMessage"("feedbackId", "createdAt");

-- AddForeignKey
ALTER TABLE "FeedbackMessage" ADD CONSTRAINT "FeedbackMessage_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ràng buộc giá trị (giống các bảng khác của kho: chặn ở cơ sở dữ liệu, không chỉ ở máy chủ).
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_kind_check" CHECK ("kind" IN ('LOI', 'HOI', 'DE_XUAT', 'DU_LIEU'));
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_status_check" CHECK ("status" IN ('MOI', 'DA_TIEP_NHAN', 'DANG_XU_LY', 'CHO_XAC_NHAN', 'DA_DONG', 'MO_LAI'));
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_priority_check" CHECK ("priority" IN ('P1', 'P2', 'P3', 'P4'));
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_impact_check" CHECK ("impact" IS NULL OR "impact" IN ('MINH_TOI', 'CA_BO_PHAN', 'NHIEU_BO_PHAN'));
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_satisfaction_check" CHECK ("satisfaction" IS NULL OR ("satisfaction" BETWEEN 1 AND 5));
