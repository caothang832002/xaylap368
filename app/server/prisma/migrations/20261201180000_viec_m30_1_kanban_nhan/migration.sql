-- M30-1 (docs/63 mục 3.1, 4.1, 5): nhãn việc và bước bắt đầu làm.
-- BAT_DAU thêm vào enum sự kiện nhưng không dùng trong cùng migration này.
-- Nhãn miễn lọc phạm vi (projectId tùy chọn). Không xóa cứng nhãn.

ALTER TYPE "WorkTaskEventKind" ADD VALUE 'BAT_DAU';

CREATE TYPE "WorkLabelScope" AS ENUM ('CA_NHAN', 'DON_VI', 'DU_AN', 'CONG_TY');

CREATE TABLE "WorkLabel" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "scope" "WorkLabelScope" NOT NULL,
    "orgUnitId" UUID,
    "projectId" UUID,
    "createdById" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkLabel_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkLabel_color_check" CHECK ("color" IN ('dp-mau-0', 'dp-mau-1', 'dp-mau-2', 'dp-mau-3', 'dp-mau-4', 'dp-mau-5', 'dp-mau-6', 'dp-mau-7')),
    CONSTRAINT "WorkLabel_name_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80),
    CONSTRAINT "WorkLabel_scope_check" CHECK (
        ("scope" = 'CA_NHAN' AND "orgUnitId" IS NULL AND "projectId" IS NULL)
        OR ("scope" = 'DON_VI' AND "orgUnitId" IS NOT NULL AND "projectId" IS NULL)
        OR ("scope" = 'DU_AN' AND "orgUnitId" IS NULL AND "projectId" IS NOT NULL)
        OR ("scope" = 'CONG_TY' AND "orgUnitId" IS NULL AND "projectId" IS NULL)
    )
);

CREATE TABLE "WorkTaskLabel" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "labelId" UUID NOT NULL,
    "addedById" UUID NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkTaskLabel_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WorkLabel_createdById_idx" ON "WorkLabel"("createdById");
CREATE INDEX "WorkLabel_orgUnitId_idx" ON "WorkLabel"("orgUnitId");
CREATE INDEX "WorkLabel_projectId_idx" ON "WorkLabel"("projectId");
CREATE INDEX "WorkLabel_scope_idx" ON "WorkLabel"("scope");

CREATE UNIQUE INDEX "WorkLabel_personal_name_key" ON "WorkLabel"("createdById", "name") WHERE "scope" = 'CA_NHAN';
CREATE UNIQUE INDEX "WorkLabel_unit_name_key" ON "WorkLabel"("orgUnitId", "name") WHERE "scope" = 'DON_VI';
CREATE UNIQUE INDEX "WorkLabel_project_name_key" ON "WorkLabel"("projectId", "name") WHERE "scope" = 'DU_AN';
CREATE UNIQUE INDEX "WorkLabel_company_name_key" ON "WorkLabel"("name") WHERE "scope" = 'CONG_TY';

CREATE UNIQUE INDEX "WorkTaskLabel_taskId_labelId_key" ON "WorkTaskLabel"("taskId", "labelId");
CREATE INDEX "WorkTaskLabel_labelId_idx" ON "WorkTaskLabel"("labelId");

ALTER TABLE "WorkLabel" ADD CONSTRAINT "WorkLabel_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkLabel" ADD CONSTRAINT "WorkLabel_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkLabel" ADD CONSTRAINT "WorkLabel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkTaskLabel" ADD CONSTRAINT "WorkTaskLabel_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkTaskLabel" ADD CONSTRAINT "WorkTaskLabel_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "WorkLabel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkTaskLabel" ADD CONSTRAINT "WorkTaskLabel_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
