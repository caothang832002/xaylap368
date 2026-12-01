-- M19-7 (docs/52 mục 3.6, 4.7): khung năng lực, yêu cầu theo chức danh, chứng chỉ nhân viên, đánh giá năng lực có thực chứng.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- CreateEnum
CREATE TYPE "CompetencyGroup" AS ENUM ('CHUYEN_MON', 'QUAN_LY', 'AN_TOAN', 'PHAN_MEM', 'KHAC');

-- CreateEnum
CREATE TYPE "JobRequirementKind" AS ENUM ('NANG_LUC', 'CHUNG_CHI', 'KINH_NGHIEM', 'CONG_TRINH');

-- CreateEnum
CREATE TYPE "CertificateSource" AS ENUM ('NHAP_TAY', 'DAO_TAO');

-- CreateEnum
CREATE TYPE "CompetencyEvidenceKind" AS ENUM ('CONG_TRINH', 'CHUNG_CHI', 'DAO_TAO', 'TEP', 'GHI_CHU');

-- CreateTable
CREATE TABLE "Competency" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" "CompetencyGroup" NOT NULL,
    "levels" INTEGER NOT NULL DEFAULT 4,
    "levelDescriptions" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Competency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobTitleRequirement" (
    "id" UUID NOT NULL,
    "jobTitleId" UUID NOT NULL,
    "kind" "JobRequirementKind" NOT NULL,
    "competencyId" UUID,
    "minLevel" INTEGER,
    "certType" TEXT,
    "minGrade" "CapabilityGrade",
    "minMonths" INTEGER,
    "workTypeCode" TEXT,
    "workGrade" "WorkGrade",
    "minCount" INTEGER,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobTitleRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeCertificate" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "certType" TEXT NOT NULL,
    "field" TEXT,
    "grade" "CapabilityGrade",
    "machineType" TEXT,
    "number" TEXT,
    "issuer" TEXT,
    "issueDate" DATE,
    "expiryDate" DATE,
    "source" "CertificateSource" NOT NULL DEFAULT 'NHAP_TAY',
    "fileId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetencyAssessment" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "competencyId" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "assessedOn" DATE NOT NULL,
    "assessorId" UUID NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetencyAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetencyEvidence" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "kind" "CompetencyEvidenceKind" NOT NULL,
    "refId" UUID,
    "note" TEXT,

    CONSTRAINT "CompetencyEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Competency_code_key" ON "Competency"("code");

-- CreateIndex
CREATE INDEX "JobTitleRequirement_jobTitleId_idx" ON "JobTitleRequirement"("jobTitleId");

-- CreateIndex
CREATE INDEX "JobTitleRequirement_competencyId_idx" ON "JobTitleRequirement"("competencyId");

-- CreateIndex
CREATE INDEX "EmployeeCertificate_employeeId_idx" ON "EmployeeCertificate"("employeeId");

-- CreateIndex
CREATE INDEX "EmployeeCertificate_expiryDate_idx" ON "EmployeeCertificate"("expiryDate");

-- CreateIndex
CREATE INDEX "CompetencyAssessment_employeeId_competencyId_assessedOn_idx" ON "CompetencyAssessment"("employeeId", "competencyId", "assessedOn");

-- CreateIndex
CREATE INDEX "CompetencyEvidence_assessmentId_idx" ON "CompetencyEvidence"("assessmentId");

-- AddForeignKey
ALTER TABLE "JobTitleRequirement" ADD CONSTRAINT "JobTitleRequirement_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobTitleRequirement" ADD CONSTRAINT "JobTitleRequirement_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCertificate" ADD CONSTRAINT "EmployeeCertificate_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyEvidence" ADD CONSTRAINT "CompetencyEvidence_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "CompetencyAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
