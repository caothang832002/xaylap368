-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'KY_THUAT_HIEN_TRUONG';

-- CreateEnum
CREATE TYPE "DiaryStatus" AS ENUM ('NHAP', 'CHO_XAC_NHAN', 'DA_XAC_NHAN', 'TU_CHOI');

-- CreateEnum
CREATE TYPE "DiaryShift" AS ENUM ('CA_NGAY', 'CA_DEM');

-- CreateEnum
CREATE TYPE "DiaryResourceKind" AS ENUM ('NHAN_LUC', 'THIET_BI');

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "capturedAt" TIMESTAMP(3),
ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "longitude" DECIMAL(9,6);

-- CreateTable
CREATE TABLE "SiteDiary" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID,
    "date" DATE NOT NULL,
    "shift" "DiaryShift" NOT NULL,
    "authorId" UUID NOT NULL,
    "status" "DiaryStatus" NOT NULL DEFAULT 'NHAP',
    "weatherMorning" TEXT,
    "weatherAfternoon" TEXT,
    "weatherNight" TEXT,
    "generalNote" TEXT,
    "syncKey" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteDiary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteDiaryWorkLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "location" TEXT,
    "chainageFromM" INTEGER,
    "chainageToM" INTEGER,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(20,4),
    "unit" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteDiaryWorkLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteDiaryResource" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "kind" "DiaryResourceKind" NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" TEXT,
    "partnerId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteDiaryResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteDiaryMaterial" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" TEXT,
    "lotNumber" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteDiaryMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteDiaryTemplate" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requiredFields" TEXT[],
    "basis" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteDiaryTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteDiary_syncKey_key" ON "SiteDiary"("syncKey");

-- CreateIndex
CREATE INDEX "SiteDiary_projectId_date_idx" ON "SiteDiary"("projectId", "date");

-- CreateIndex
CREATE INDEX "SiteDiary_authorId_date_idx" ON "SiteDiary"("authorId", "date");

-- CreateIndex
CREATE INDEX "SiteDiaryWorkLine_diaryId_idx" ON "SiteDiaryWorkLine"("diaryId");

-- CreateIndex
CREATE INDEX "SiteDiaryWorkLine_projectId_boqLineKey_idx" ON "SiteDiaryWorkLine"("projectId", "boqLineKey");

-- CreateIndex
CREATE INDEX "SiteDiaryResource_diaryId_idx" ON "SiteDiaryResource"("diaryId");

-- CreateIndex
CREATE INDEX "SiteDiaryMaterial_diaryId_idx" ON "SiteDiaryMaterial"("diaryId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteDiaryTemplate_projectId_key" ON "SiteDiaryTemplate"("projectId");

-- AddForeignKey
ALTER TABLE "SiteDiaryWorkLine" ADD CONSTRAINT "SiteDiaryWorkLine_diaryId_fkey" FOREIGN KEY ("diaryId") REFERENCES "SiteDiary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteDiaryResource" ADD CONSTRAINT "SiteDiaryResource_diaryId_fkey" FOREIGN KEY ("diaryId") REFERENCES "SiteDiary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteDiaryMaterial" ADD CONSTRAINT "SiteDiaryMaterial_diaryId_fkey" FOREIGN KEY ("diaryId") REFERENCES "SiteDiary"("id") ON DELETE CASCADE ON UPDATE CASCADE;
