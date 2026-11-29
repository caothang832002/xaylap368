-- M16-1b (docs/51 mục M16.4): mẫu ghép cột tệp trạm đã lưu; thông báo nhắc hạn không thuộc dự án (nhắc TRAM_TRON).
ALTER TABLE "MixingPlant" ADD COLUMN "fileMapping" JSONB;

ALTER TABLE "ReminderNotification" ALTER COLUMN "projectId" DROP NOT NULL;
