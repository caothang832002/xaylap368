-- Việc M28-4 (docs/61 mục 3.4, 4.5; PL-72 CHUA-DOI-CHIEU): văn thư — chuyển xử lý văn bản đến (chỉ thêm), sinh việc M20.

CREATE TYPE "CorrespondenceRoutingRole" AS ENUM ('CHO_Y_KIEN', 'XU_LY_CHINH', 'PHOI_HOP', 'DE_BIET');

CREATE TABLE "CorrespondenceRouting" (
    "id" UUID NOT NULL,
    "correspondenceId" UUID NOT NULL,
    "fromUserId" UUID NOT NULL,
    "toUserId" UUID,
    "toOrgUnitId" UUID,
    "receiverId" UUID NOT NULL,
    "role" "CorrespondenceRoutingRole" NOT NULL,
    "instruction" TEXT,
    "dueDate" DATE,
    "workTaskId" UUID,
    "seenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorrespondenceRouting_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CorrespondenceRouting_correspondenceId_idx" ON "CorrespondenceRouting"("correspondenceId");
CREATE INDEX "CorrespondenceRouting_receiverId_idx" ON "CorrespondenceRouting"("receiverId");
CREATE INDEX "CorrespondenceRouting_workTaskId_idx" ON "CorrespondenceRouting"("workTaskId");
ALTER TABLE "CorrespondenceRouting" ADD CONSTRAINT "CorrespondenceRouting_correspondenceId_fkey" FOREIGN KEY ("correspondenceId") REFERENCES "Correspondence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Người nhận: đúng một trong hai (một người hoặc một đơn vị).
ALTER TABLE "CorrespondenceRouting" ADD CONSTRAINT "CorrespondenceRouting_target_check" CHECK (("toUserId" IS NULL) <> ("toOrgUnitId" IS NULL));

-- Chỉ thêm: không xóa; không sửa, trừ "seenAt" (đã xem lúc) do hệ thống ghi.
CREATE OR REPLACE FUNCTION "correspondence_routing_chi_them"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Dòng chuyển xử lý chỉ được thêm, không sửa, không xóa.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."correspondenceId" IS DISTINCT FROM OLD."correspondenceId"
    OR NEW."fromUserId" IS DISTINCT FROM OLD."fromUserId"
    OR NEW."toUserId" IS DISTINCT FROM OLD."toUserId"
    OR NEW."toOrgUnitId" IS DISTINCT FROM OLD."toOrgUnitId"
    OR NEW."receiverId" IS DISTINCT FROM OLD."receiverId"
    OR NEW."role" IS DISTINCT FROM OLD."role"
    OR NEW."instruction" IS DISTINCT FROM OLD."instruction"
    OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate"
    OR NEW."workTaskId" IS DISTINCT FROM OLD."workTaskId"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Dòng chuyển xử lý chỉ được thêm, không sửa, không xóa.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "CorrespondenceRouting_chi_them" BEFORE UPDATE OR DELETE ON "CorrespondenceRouting" FOR EACH ROW EXECUTE FUNCTION "correspondence_routing_chi_them"();
