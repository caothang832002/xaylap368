-- Việc M7-2 (docs/46 mục M7): thông báo nhắc hạn trong ứng dụng, mỗi người – mỗi mục – mỗi mốc một dòng.

-- CreateTable
CREATE TABLE "ReminderNotification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "level" TEXT NOT NULL,
    "milestone" INTEGER,
    "channels" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "ReminderNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReminderNotification_userId_readAt_idx" ON "ReminderNotification"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderNotification_userId_key_key" ON "ReminderNotification"("userId", "key");
