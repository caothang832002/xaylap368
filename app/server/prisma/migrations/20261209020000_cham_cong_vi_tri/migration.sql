-- docs/70: chấm công vào/ra trên điện thoại. Ngoài bán kính thì gắn cờ, không chặn.
CREATE TYPE "SiteCheckKind" AS ENUM ('VAO', 'RA');

CREATE TABLE "SiteCheckIn" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "SiteCheckKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "accuracyM" INTEGER,
    "distanceM" INTEGER,
    "radiusM" INTEGER,
    "outsideRadius" BOOLEAN NOT NULL DEFAULT false,
    "unchecked" BOOLEAN NOT NULL DEFAULT false,
    "warning" TEXT,
    "overrideById" UUID,
    "overrideReason" TEXT,
    "overrideAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteCheckIn_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SiteCheckIn_projectId_at_idx" ON "SiteCheckIn"("projectId", "at");
CREATE INDEX "SiteCheckIn_userId_at_idx" ON "SiteCheckIn"("userId", "at");

ALTER TABLE "SiteCheckIn" ADD CONSTRAINT "SiteCheckIn_accuracy_check" CHECK ("accuracyM" IS NULL OR "accuracyM" >= 0);
ALTER TABLE "SiteCheckIn" ADD CONSTRAINT "SiteCheckIn_distance_check" CHECK ("distanceM" IS NULL OR "distanceM" >= 0);
ALTER TABLE "SiteCheckIn" ADD CONSTRAINT "SiteCheckIn_radius_check" CHECK ("radiusM" IS NULL OR "radiusM" > 0);
