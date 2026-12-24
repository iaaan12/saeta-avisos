-- AlterTable
ALTER TABLE "UserConfig" ADD COLUMN "pendingDestinationQuery" TEXT,
ADD COLUMN "pendingDestinationUpdatedAt" TIMESTAMP(3);
