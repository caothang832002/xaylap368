-- M26-1 (docs/58 mục A.3, C.1): tùy chỉnh theo người (trang đầu, dự án gần đây).
-- Không có projectId: không thuộc phạm vi một dự án.

-- CreateTable
CREATE TABLE "UserTablePreference" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTablePreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserTablePreference_userId_code_key" ON "UserTablePreference"("userId", "code");

-- AddForeignKey
ALTER TABLE "UserTablePreference" ADD CONSTRAINT "UserTablePreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
