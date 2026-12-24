ALTER TABLE "UserConfig"
ADD COLUMN "recurringAlertsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "pendingRecurringAlertLine" TEXT,
ADD COLUMN "pendingRecurringAlertUpdatedAt" TIMESTAMP(3);

UPDATE "UserConfig"
SET "recurringAlertsEnabled" = false;
