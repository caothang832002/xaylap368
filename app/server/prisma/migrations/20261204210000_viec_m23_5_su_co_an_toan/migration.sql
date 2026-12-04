-- Việc M23-5 (docs/56 mục 3.5, 3.8, 4.5, 4.8): sự cố, tai nạn, suýt xảy ra — người liên quan, chi tiết nhạy cảm tách bảng (PL-17),
-- điều tra, nghĩa vụ báo cáo theo tham số, hành động khắc phục (tồn tại), ghi chú bổ sung, quan sát từ nguồn ngoài;
-- lệnh dừng thi công lập từ sự cố; tồn tại hiện trường thêm nguồn SU_CO_AN_TOAN, CAMERA.

-- AlterEnum
ALTER TYPE "SiteIssueSourceType" ADD VALUE 'SU_CO_AN_TOAN';
ALTER TYPE "SiteIssueSourceType" ADD VALUE 'CAMERA';

-- CreateEnum
CREATE TYPE "SafetyEventKind" AS ENUM ('SUYT_XAY_RA', 'SO_CUU', 'TAI_NAN_LAO_DONG', 'SU_CO_THIET_BI', 'SU_CO_MOI_TRUONG', 'CHAY_NO', 'SU_CO_CONG_TRINH', 'GIAO_THONG_KHU_VUC_THI_CONG', 'KHAC');
CREATE TYPE "SafetyEventSeverity" AS ENUM ('NHE', 'TRUNG_BINH', 'NGHIEM_TRONG', 'RAT_NGHIEM_TRONG');
CREATE TYPE "SafetyEventStatus" AS ENUM ('MOI', 'DA_TIEP_NHAN', 'DANG_DIEU_TRA', 'CHO_DUYET_KET_LUAN', 'DONG', 'HUY');
CREATE TYPE "SafetyEventPersonRole" AS ENUM ('NGUOI_BI_NAN', 'NGUOI_CHUNG_KIEN', 'NGUOI_SO_CUU', 'KHAC');
CREATE TYPE "SafetyInvestigationStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TRA_LAI');
CREATE TYPE "SafetyObservationSource" AS ENUM ('CAMERA', 'KHAC');
CREATE TYPE "SafetyObservationStatus" AS ENUM ('CHO_XAC_NHAN', 'XAC_NHAN', 'BAO_SAI');
CREATE TYPE "SafetyObservationOutcome" AS ENUM ('TAO_TON_TAI', 'SU_CO_SUYT_XAY_RA', 'CHI_GHI_NHAN');

-- AlterTable
ALTER TABLE "StopWorkOrder" ADD COLUMN "safetyEventId" UUID;

-- CreateTable
CREATE TABLE "SafetyEvent" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "SafetyEventKind" NOT NULL,
    "severity" "SafetyEventSeverity" NOT NULL DEFAULT 'NHE',
    "regulatoryClass" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "location" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "wbsNodeId" UUID,
    "crewId" UUID,
    "partnerId" UUID,
    "description" TEXT NOT NULL,
    "machineId" UUID,
    "equipmentId" UUID,
    "permitId" UUID,
    "jhaId" UUID,
    "reporterId" UUID NOT NULL,
    "hideReporter" BOOLEAN NOT NULL DEFAULT false,
    "syncKey" TEXT NOT NULL,
    "status" "SafetyEventStatus" NOT NULL DEFAULT 'MOI',
    "investigationRequired" BOOLEAN,
    "receivedById" UUID,
    "receivedAt" TIMESTAMP(3),
    "receiveNote" TEXT,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "closeOverrideReason" TEXT,
    "urgentNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyEventPerson" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "workerId" UUID,
    "employeeId" UUID,
    "userId" UUID,
    "outsiderName" TEXT,
    "outsiderOrg" TEXT,
    "role" "SafetyEventPersonRole" NOT NULL,
    "statement" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyEventPerson_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyEventPerson_subject_check" CHECK (num_nonnulls("workerId", "employeeId", "userId", "outsiderName") = 1),
    CONSTRAINT "SafetyEventPerson_outsider_org_check" CHECK ("outsiderOrg" IS NULL OR "outsiderName" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "SafetyEventSensitive" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "injury" TEXT,
    "treatmentPlace" TEXT,
    "daysOff" INTEGER,
    "note" TEXT,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyEventSensitive_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyEventSensitive_days_check" CHECK ("daysOff" IS NULL OR "daysOff" >= 0)
);

-- CreateTable
CREATE TABLE "SafetyInvestigation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "teamUserIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "teamNames" TEXT,
    "fromDate" DATE,
    "toDate" DATE,
    "narrative" TEXT,
    "directCause" TEXT,
    "rootCauses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "factors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "conclusion" TEXT,
    "status" "SafetyInvestigationStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID NOT NULL,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnedById" UUID,
    "returnReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyInvestigation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyInvestigation_root_causes_check" CHECK (cardinality("rootCauses") <= 5)
);

-- CreateTable
CREATE TABLE "SafetyEventObligation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "authority" TEXT,
    "dueAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "doneById" UUID,
    "doneNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyEventObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyEventAction" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "siteIssueId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyEventAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyEventNote" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyEventNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyObservation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "source" "SafetyObservationSource" NOT NULL,
    "externalKey" TEXT,
    "kind" TEXT NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "cameraRef" TEXT,
    "confidence" INTEGER,
    "photoAttachmentId" UUID,
    "status" "SafetyObservationStatus" NOT NULL DEFAULT 'CHO_XAC_NHAN',
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "outcome" "SafetyObservationOutcome",
    "siteIssueId" UUID,
    "safetyEventId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyObservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyObservation_confidence_check" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 10000))
);

-- CreateIndex
CREATE UNIQUE INDEX "SafetyEvent_syncKey_key" ON "SafetyEvent"("syncKey");
CREATE UNIQUE INDEX "SafetyEvent_projectId_seq_key" ON "SafetyEvent"("projectId", "seq");
CREATE INDEX "SafetyEvent_projectId_status_idx" ON "SafetyEvent"("projectId", "status");
CREATE INDEX "SafetyEvent_projectId_occurredAt_idx" ON "SafetyEvent"("projectId", "occurredAt");
CREATE INDEX "SafetyEvent_permitId_idx" ON "SafetyEvent"("permitId");
CREATE INDEX "SafetyEventPerson_eventId_idx" ON "SafetyEventPerson"("eventId");
CREATE INDEX "SafetyEventPerson_projectId_idx" ON "SafetyEventPerson"("projectId");
CREATE UNIQUE INDEX "SafetyEventSensitive_personId_key" ON "SafetyEventSensitive"("personId");
CREATE INDEX "SafetyEventSensitive_eventId_idx" ON "SafetyEventSensitive"("eventId");
CREATE UNIQUE INDEX "SafetyInvestigation_eventId_key" ON "SafetyInvestigation"("eventId");
CREATE INDEX "SafetyEventObligation_eventId_idx" ON "SafetyEventObligation"("eventId");
CREATE UNIQUE INDEX "SafetyEventAction_siteIssueId_key" ON "SafetyEventAction"("siteIssueId");
CREATE INDEX "SafetyEventAction_eventId_idx" ON "SafetyEventAction"("eventId");
CREATE INDEX "SafetyEventNote_eventId_idx" ON "SafetyEventNote"("eventId");
CREATE UNIQUE INDEX "SafetyObservation_source_externalKey_key" ON "SafetyObservation"("source", "externalKey");
CREATE INDEX "SafetyObservation_projectId_status_idx" ON "SafetyObservation"("projectId", "status");

-- AddForeignKey
ALTER TABLE "SafetyEventPerson" ADD CONSTRAINT "SafetyEventPerson_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "SafetyEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SafetyEventObligation" ADD CONSTRAINT "SafetyEventObligation_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "SafetyEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SafetyEventAction" ADD CONSTRAINT "SafetyEventAction_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "SafetyEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SafetyEventNote" ADD CONSTRAINT "SafetyEventNote_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "SafetyEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
