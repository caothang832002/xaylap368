-- M26-3 (docs/58 mục C.2, C.5 số 2): nhóm, lĩnh vực, giai đoạn của dự án;
-- người theo dõi (không phải quyền xem); đánh dấu bước khởi tạo không áp dụng (có lý do, có vết).

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "groupCode" TEXT;
ALTER TABLE "Project" ADD COLUMN "fieldCode" TEXT;
ALTER TABLE "Project" ADD COLUMN "phaseCode" TEXT;

-- CreateIndex
CREATE INDEX "Project_phaseCode_idx" ON "Project"("phaseCode");

-- CreateTable
CREATE TABLE "ProjectFollower" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectFollower_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFollower_projectId_userId_key" ON "ProjectFollower"("projectId", "userId");
CREATE INDEX "ProjectFollower_userId_idx" ON "ProjectFollower"("userId");

-- AddForeignKey
ALTER TABLE "ProjectFollower" ADD CONSTRAINT "ProjectFollower_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectFollower" ADD CONSTRAINT "ProjectFollower_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "ProjectSetupWaiver" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "stepCode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectSetupWaiver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSetupWaiver_projectId_stepCode_key" ON "ProjectSetupWaiver"("projectId", "stepCode");
CREATE INDEX "ProjectSetupWaiver_userId_idx" ON "ProjectSetupWaiver"("userId");

-- AddForeignKey
ALTER TABLE "ProjectSetupWaiver" ADD CONSTRAINT "ProjectSetupWaiver_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectSetupWaiver" ADD CONSTRAINT "ProjectSetupWaiver_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
