-- M12-12 (docs/58 mục A.3, A.4.4): cờ chia sẻ tiến độ chỉ đọc cho chủ đầu tư, tư vấn giám sát, theo từng dự án. Mặc định tắt.
ALTER TABLE "ExternalAccessSetting" ADD COLUMN "ownerSchedule" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ExternalAccessSetting" ADD COLUMN "supervisorSchedule" BOOLEAN NOT NULL DEFAULT false;
