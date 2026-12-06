-- M32-3 (docs/67 mục 3.2, 4.2): khu vực, đội thi công; dự án gắn khu vực, đội; vai trò gán theo khu vực/đội; bốn vai trò mới.

ALTER TYPE "OrgUnitType" ADD VALUE 'KHU_VUC';
ALTER TYPE "OrgUnitType" ADD VALUE 'DOI_THI_CONG';

ALTER TYPE "Role" ADD VALUE 'PHO_GIAM_DOC_KHU_VUC';
ALTER TYPE "Role" ADD VALUE 'PHO_GIAM_DOC_THUONG_TRUC';
ALTER TYPE "Role" ADD VALUE 'BAN_DIEU_HANH_KV';
ALTER TYPE "Role" ADD VALUE 'PHONG_TONG_HOP';

ALTER TABLE "Project" ADD COLUMN "regionUnitId" UUID;
ALTER TABLE "Project" ADD COLUMN "teamUnitId" UUID;
CREATE INDEX "Project_regionUnitId_idx" ON "Project"("regionUnitId");
CREATE INDEX "Project_teamUnitId_idx" ON "Project"("teamUnitId");
ALTER TABLE "Project" ADD CONSTRAINT "Project_regionUnitId_fkey" FOREIGN KEY ("regionUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Project" ADD CONSTRAINT "Project_teamUnitId_fkey" FOREIGN KEY ("teamUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RoleAssignment" ADD COLUMN "orgUnitId" UUID;
CREATE INDEX "RoleAssignment_orgUnitId_idx" ON "RoleAssignment"("orgUnitId");
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Xóa đơn vị thì xóa luôn vai trò gán theo đơn vị đó (không để rơi thành vai trò toàn công ty).
-- Vai trò theo dự án HOẶC theo đơn vị, không cả hai (hai cùng trống = toàn công ty).
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_scope_check" CHECK ("projectId" IS NULL OR "orgUnitId" IS NULL);
