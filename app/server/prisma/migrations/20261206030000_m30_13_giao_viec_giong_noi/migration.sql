-- M30-13 (docs/63 mục 3.6): giao việc bằng giọng nói — việc ghi đề xuất AI đã được người giao xem lại.
ALTER TABLE "WorkTask" ADD COLUMN "aiProposalId" UUID;

CREATE INDEX "WorkTask_aiProposalId_idx" ON "WorkTask"("aiProposalId");
