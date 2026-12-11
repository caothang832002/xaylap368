-- VC-4 (docs/74): xác thực hai lớp (email hoặc ứng dụng sinh mã TOTP), mã khôi phục.
-- Giá trị enum mới của nhật ký truy cập không dùng trong cùng migration này.
ALTER TYPE "AccessLogKind" ADD VALUE 'HAI_LOP_BAT';
ALTER TYPE "AccessLogKind" ADD VALUE 'HAI_LOP_TAT';
ALTER TYPE "AccessLogKind" ADD VALUE 'HAI_LOP_THAT_BAI';
ALTER TYPE "AccessLogKind" ADD VALUE 'HAI_LOP_MA_KHOI_PHUC';
ALTER TYPE "AccessLogKind" ADD VALUE 'HAI_LOP_DAT_LAI';

CREATE TYPE "TwoFactorMethod" AS ENUM ('EMAIL', 'TOTP');

CREATE TABLE "UserTwoFactor" (
    "userId" UUID NOT NULL,
    "method" "TwoFactorMethod" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "totpSecretEnc" TEXT,
    "lastTotpStep" INTEGER,
    "email" TEXT,
    "recoveryCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTwoFactor_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "TwoFactorChallenge" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "method" "TwoFactorMethod" NOT NULL,
    "codeHash" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TwoFactorChallenge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TwoFactorChallenge_userId_createdAt_idx" ON "TwoFactorChallenge"("userId", "createdAt");

ALTER TABLE "UserTwoFactor" ADD CONSTRAINT "UserTwoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TwoFactorChallenge" ADD CONSTRAINT "TwoFactorChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
