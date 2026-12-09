-- docs/70: kênh nhắc email và Zalo. Tắt khi thiếu thông tin đăng nhập. Địa chỉ do người dùng tự nhập.
CREATE TYPE "NotifyChannel" AS ENUM ('EMAIL', 'ZALO');
CREATE TYPE "NotifyDeliveryStatus" AS ENUM ('GUI', 'BO_QUA', 'LOI');

CREATE TABLE "NotificationOptIn" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "channel" "NotifyChannel" NOT NULL,
    "enabled" BOOLEAN,
    "destination" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationOptIn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NotificationDelivery" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "projectId" UUID,
    "channel" "NotifyChannel" NOT NULL,
    "reminderKey" TEXT NOT NULL,
    "status" "NotifyDeliveryStatus" NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationOptIn_userId_channel_key" ON "NotificationOptIn"("userId", "channel");
CREATE INDEX "NotificationDelivery_userId_createdAt_idx" ON "NotificationDelivery"("userId", "createdAt");

ALTER TABLE "NotificationOptIn" ADD CONSTRAINT "NotificationOptIn_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
