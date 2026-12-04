-- M23-5b (docs/56 mục 4.8): cờ mở sự cố an toàn cho tư vấn giám sát, theo từng dự án. Mặc định tắt.
ALTER TABLE "ExternalAccessSetting" ADD COLUMN "supervisorSafety" BOOLEAN NOT NULL DEFAULT false;
