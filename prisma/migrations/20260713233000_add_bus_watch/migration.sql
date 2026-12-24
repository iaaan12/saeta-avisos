CREATE TYPE "BusWatchStatus" AS ENUM ('ACTIVE', 'NOTIFIED', 'CANCELLED', 'EXPIRED', 'FAILED');

ALTER TABLE "UserConfig"
ADD COLUMN "pendingBusWatchLine" TEXT,
ADD COLUMN "pendingBusWatchInternal" TEXT,
ADD COLUMN "pendingBusWatchUpdatedAt" TIMESTAMP(3);

CREATE TABLE "BusWatch" (
    "id" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "codLinea" TEXT NOT NULL,
    "interno" TEXT NOT NULL,
    "codigoParada" TEXT NOT NULL,
    "thresholdMinutes" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "status" "BusWatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "activeKey" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusWatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BusWatch_activeKey_key" ON "BusWatch"("activeKey");
CREATE INDEX "BusWatch_telegramChatId_status_idx" ON "BusWatch"("telegramChatId", "status");
CREATE INDEX "BusWatch_codLinea_interno_status_idx" ON "BusWatch"("codLinea", "interno", "status");
CREATE INDEX "BusWatch_status_expiresAt_idx" ON "BusWatch"("status", "expiresAt");
