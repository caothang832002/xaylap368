-- Việc M20-6e (docs/53 mục 4.6): loại người duyệt của một cấp trong bảng hạn mức M14.
ALTER TABLE "ApprovalPolicyLevel" ADD COLUMN "approverKind" TEXT NOT NULL DEFAULT 'VAI_TRO';
