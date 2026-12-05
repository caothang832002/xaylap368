-- Việc M28-2b (docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU): đề nghị hủy tài liệu đến hạn lưu trữ (duyệt qua M14 loại HUY_TAI_LIEU),
-- hủy tệp có biên bản. Giữ bản ghi tài liệu, mô tả, mã băm.

CREATE TYPE "DocDisposalReqStatus" AS ENUM ('CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'HUY', 'DA_HUY_TEP');

CREATE TABLE "DocumentDisposalRequest" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "scope" "DocStoreScope" NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "reason" TEXT NOT NULL,
    "status" "DocDisposalReqStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "cancelReason" TEXT,
    "minutesAttachmentId" UUID,
    "destroyedAt" TIMESTAMP(3),
    "destroyedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentDisposalRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentDisposalRequest_number_key" ON "DocumentDisposalRequest"("number");
CREATE INDEX "DocumentDisposalRequest_status_idx" ON "DocumentDisposalRequest"("status");
CREATE INDEX "DocumentDisposalRequest_projectId_idx" ON "DocumentDisposalRequest"("projectId");

CREATE TABLE "DocumentDisposalItem" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "fileRemoved" BOOLEAN,

    CONSTRAINT "DocumentDisposalItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentDisposalItem_requestId_documentId_key" ON "DocumentDisposalItem"("requestId", "documentId");
CREATE INDEX "DocumentDisposalItem_documentId_idx" ON "DocumentDisposalItem"("documentId");
ALTER TABLE "DocumentDisposalItem" ADD CONSTRAINT "DocumentDisposalItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DocumentDisposalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
