-- Việc VC-3 (docs/74): phiếu chuyển giao tài liệu kho hồ sơ cho tài khoản ngoài — số phiếu, mục đích, danh mục đúng phiên bản, xác nhận đã nhận.

-- CreateEnum
CREATE TYPE "TransmittalPurpose" AS ENUM ('DE_THI_CONG', 'DE_DUYET', 'DE_BIET');

-- CreateEnum
CREATE TYPE "TransmittalStatus" AS ENUM ('DA_GUI', 'DA_NHAN', 'HUY');

-- CreateTable
CREATE TABLE "DocumentTransmittal" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "scope" "DocStoreScope" NOT NULL,
    "projectId" UUID,
    "purpose" "TransmittalPurpose" NOT NULL,
    "recipientId" UUID NOT NULL,
    "note" TEXT,
    "canDownload" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "TransmittalStatus" NOT NULL DEFAULT 'DA_GUI',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3),
    "receivedNote" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelReason" TEXT,

    CONSTRAINT "DocumentTransmittal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentTransmittalItem" (
    "id" UUID NOT NULL,
    "transmittalId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "documentId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "documentName" TEXT NOT NULL,
    "documentNumber" TEXT,
    "fileName" TEXT,
    "sha256" TEXT,
    "shareId" UUID NOT NULL,

    CONSTRAINT "DocumentTransmittalItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTransmittal_number_key" ON "DocumentTransmittal"("number");

-- CreateIndex
CREATE INDEX "DocumentTransmittal_recipientId_idx" ON "DocumentTransmittal"("recipientId");

-- CreateIndex
CREATE INDEX "DocumentTransmittal_projectId_idx" ON "DocumentTransmittal"("projectId");

-- CreateIndex
CREATE INDEX "DocumentTransmittal_createdById_idx" ON "DocumentTransmittal"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTransmittalItem_transmittalId_documentId_key" ON "DocumentTransmittalItem"("transmittalId", "documentId");

-- CreateIndex
CREATE INDEX "DocumentTransmittalItem_documentId_idx" ON "DocumentTransmittalItem"("documentId");

-- AddForeignKey
ALTER TABLE "DocumentTransmittalItem" ADD CONSTRAINT "DocumentTransmittalItem_transmittalId_fkey" FOREIGN KEY ("transmittalId") REFERENCES "DocumentTransmittal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
