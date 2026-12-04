-- M22-4 (docs/55 mục 3.2, 4.3): trợ lý hỏi đáp — phiên, lượt, câu hỏi mẫu, từ điển nghiệp vụ.
-- AiProposal.projectId cho phép trống: lượt hỏi đáp chạm nhiều dự án hoặc toàn công ty vẫn ghi một dòng vết AI.

ALTER TABLE "AiProposal" ALTER COLUMN "projectId" DROP NOT NULL;

CREATE TABLE "AssistantConversation" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "projectId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantConversation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssistantConversation_userId_createdAt_idx" ON "AssistantConversation"("userId", "createdAt");

ALTER TABLE "AssistantConversation"
  ADD CONSTRAINT "AssistantConversation_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AssistantTurn" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "question" TEXT NOT NULL,
  "providerCode" TEXT NOT NULL,
  "external" BOOLEAN NOT NULL DEFAULT false,
  "plan" JSONB NOT NULL,
  "toolResults" JSONB NOT NULL,
  "answer" TEXT NOT NULL,
  "sources" JSONB NOT NULL,
  "numberCheck" JSONB NOT NULL,
  "replaced" BOOLEAN NOT NULL DEFAULT false,
  "answered" BOOLEAN NOT NULL DEFAULT true,
  "rating" TEXT,
  "ratingNote" TEXT,
  "ratedAt" TIMESTAMP(3),
  "aiProposalId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantTurn_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssistantTurn_conversationId_createdAt_idx" ON "AssistantTurn"("conversationId", "createdAt");
CREATE INDEX "AssistantTurn_rating_createdAt_idx" ON "AssistantTurn"("rating", "createdAt");

ALTER TABLE "AssistantTurn"
  ADD CONSTRAINT "AssistantTurn_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "AssistantConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AssistantSampleQuestion" (
  "id" UUID NOT NULL,
  "question" TEXT NOT NULL,
  "toolCode" TEXT NOT NULL,
  "keywords" TEXT[],
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantSampleQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssistantTerm" (
  "id" UUID NOT NULL,
  "term" TEXT NOT NULL,
  "synonyms" TEXT[],
  "meaning" TEXT,
  "toolCode" TEXT,
  "projectId" UUID,
  "createdById" UUID NOT NULL,
  "confirmedById" UUID,
  "confirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssistantTerm_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssistantTerm_term_key" ON "AssistantTerm"("term");
