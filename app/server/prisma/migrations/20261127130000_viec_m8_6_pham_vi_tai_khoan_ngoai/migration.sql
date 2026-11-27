-- Việc M8-6 (docs/46 mục M8): phần việc mở thêm cho tài khoản ngoài, bật theo từng dự án, mặc định tắt.

-- CreateTable
CREATE TABLE "ExternalAccessSetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "subPayments" BOOLEAN NOT NULL DEFAULT false,
    "subSupplied" BOOLEAN NOT NULL DEFAULT false,
    "subSiteIssues" BOOLEAN NOT NULL DEFAULT false,
    "subOwnPrices" BOOLEAN NOT NULL DEFAULT false,
    "supervisorContract" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalAccessSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccessSetting_projectId_key" ON "ExternalAccessSetting"("projectId");
