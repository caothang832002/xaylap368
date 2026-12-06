-- M32-5 (docs/67 mục 3.3, 4.3): nhật ký nạp bộ cấu hình mẫu.

CREATE TABLE "ConfigTemplateLoad" (
    "id" UUID NOT NULL,
    "templateCode" TEXT NOT NULL,
    "templateVersion" TEXT NOT NULL,
    "loadedById" UUID NOT NULL,
    "loadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parts" TEXT[],
    "overwrite" BOOLEAN NOT NULL DEFAULT false,
    "results" JSONB NOT NULL,
    "policyIds" UUID[],
    CONSTRAINT "ConfigTemplateLoad_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConfigTemplateLoad_templateCode_loadedAt_idx" ON "ConfigTemplateLoad"("templateCode", "loadedAt");

-- Nhật ký nạp chỉ thêm, không sửa, không xóa.
CREATE OR REPLACE FUNCTION config_template_load_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký nạp cấu hình mẫu chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ConfigTemplateLoad_append_only" BEFORE UPDATE OR DELETE ON "ConfigTemplateLoad"
FOR EACH ROW EXECUTE FUNCTION config_template_load_append_only();
