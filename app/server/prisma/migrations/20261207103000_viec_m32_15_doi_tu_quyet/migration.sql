-- M32-15 (docs/67 mục 11 điểm 3): kiểu bậc "đội tự quyết" trong bảng hạn mức M14.
ALTER TABLE "ApprovalPolicyTier" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'THUONG';
ALTER TABLE "ApprovalPolicyTier" ADD CONSTRAINT "ApprovalPolicyTier_kind_check" CHECK ("kind" IN ('THUONG', 'TU_QUYET'));
