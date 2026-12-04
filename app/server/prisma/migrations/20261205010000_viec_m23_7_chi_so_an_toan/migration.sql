-- M23-7 (docs/56 mục 4.7): giờ công nhập tay theo tháng cho chỉ số an toàn (chỉ dùng khi tháng chưa có thẻ chấm công đã duyệt).

-- CreateTable
CREATE TABLE "SafetyManhourEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "hours" INTEGER NOT NULL,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyManhourEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SafetyManhourEntry_projectId_month_key" ON "SafetyManhourEntry"("projectId", "month");

-- Số giờ không âm.
ALTER TABLE "SafetyManhourEntry" ADD CONSTRAINT "SafetyManhourEntry_hours_check" CHECK ("hours" >= 0);
