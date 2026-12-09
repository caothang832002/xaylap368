-- PL-48, Nghị định 212/2026: chỉ lưu mã định danh. Chưa kết nối hệ thống quốc gia (đặc tả chưa ban hành).
ALTER TABLE "Project" ADD COLUMN "stateIdCode" TEXT;
ALTER TABLE "WbsNode" ADD COLUMN "stateIdCode" TEXT;
ALTER TABLE "Partner" ADD COLUMN "stateIdCode" TEXT;
ALTER TABLE "OrgUnit" ADD COLUMN "stateIdCode" TEXT;
