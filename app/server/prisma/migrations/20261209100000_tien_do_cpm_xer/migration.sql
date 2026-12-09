-- Đường găng và đề xuất dời việc kế tiếp (không tự dời). Nhập tệp .xer của Primavera.
ALTER TYPE "ScheduleTaskChangeKind" ADD VALUE 'DE_XUAT_DICH';
ALTER TYPE "ScheduleImportKind" ADD VALUE 'XER';

CREATE TYPE "ScheduleShiftProposalStatus" AS ENUM ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'HUY');

CREATE TABLE "ScheduleShiftProposal" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "sourceTaskId" UUID NOT NULL,
    "sourceTaskKey" UUID NOT NULL,
    "sourceTaskName" TEXT NOT NULL,
    "sourceStartBefore" DATE NOT NULL,
    "sourceEndBefore" DATE NOT NULL,
    "sourceStartAfter" DATE NOT NULL,
    "sourceEndAfter" DATE NOT NULL,
    "status" "ScheduleShiftProposalStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "lines" JSONB NOT NULL,
    "warnings" JSONB NOT NULL,
    "proposedById" UUID,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleShiftProposal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScheduleShiftProposal_projectId_idx" ON "ScheduleShiftProposal"("projectId");
CREATE INDEX "ScheduleShiftProposal_scheduleId_status_idx" ON "ScheduleShiftProposal"("scheduleId", "status");

ALTER TABLE "ScheduleShiftProposal" ADD CONSTRAINT "ScheduleShiftProposal_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
