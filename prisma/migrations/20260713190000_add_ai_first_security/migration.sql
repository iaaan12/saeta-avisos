-- CreateEnum
CREATE TYPE "AuthorizedUserRole" AS ENUM ('OWNER', 'USER');

-- CreateEnum
CREATE TYPE "AuthorizedUserStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'SCHEDULED_FOR_DELETION');

-- CreateEnum
CREATE TYPE "PendingActionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "ToolExecutionStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "AlertDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "SaetaCard"
ADD COLUMN "numeroLookupHash" TEXT,
ADD COLUMN "numeroLast4" TEXT;

-- CreateTable
CREATE TABLE "AuthorizedUser" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "telegramUsername" TEXT,
    "telegramDisplayName" TEXT,
    "role" "AuthorizedUserRole" NOT NULL DEFAULT 'USER',
    "status" "AuthorizedUserStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRequestNotifiedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedByChatId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "deleteAfter" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AuthorizedUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingAction" (
    "id" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "requestedByChatId" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "payloadEncrypted" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" "PendingActionStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "confirmedByChatId" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PendingAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationSession" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "historyEncrypted" TEXT NOT NULL,
    "provider" TEXT,
    "lastTurnId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConversationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolExecution" (
    "id" TEXT NOT NULL,
    "turnId" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "status" "ToolExecutionStatus" NOT NULL DEFAULT 'RUNNING',
    "resultEncrypted" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ToolExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuntimeState" (
    "key" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RuntimeState_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AlertDelivery" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "codLinea" TEXT NOT NULL,
    "interno" TEXT NOT NULL,
    "status" "AlertDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AlertDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SaetaCard_telegramChatId_numeroLookupHash_key" ON "SaetaCard"("telegramChatId", "numeroLookupHash");
CREATE UNIQUE INDEX "AuthorizedUser_telegramChatId_key" ON "AuthorizedUser"("telegramChatId");
CREATE INDEX "AuthorizedUser_status_idx" ON "AuthorizedUser"("status");
CREATE INDEX "AuthorizedUser_deleteAfter_idx" ON "AuthorizedUser"("deleteAfter");
CREATE INDEX "PendingAction_telegramChatId_status_idx" ON "PendingAction"("telegramChatId", "status");
CREATE INDEX "PendingAction_expiresAt_idx" ON "PendingAction"("expiresAt");
CREATE UNIQUE INDEX "ConversationSession_telegramChatId_key" ON "ConversationSession"("telegramChatId");
CREATE INDEX "ConversationSession_expiresAt_idx" ON "ConversationSession"("expiresAt");
CREATE UNIQUE INDEX "ToolExecution_fingerprint_key" ON "ToolExecution"("fingerprint");
CREATE INDEX "ToolExecution_turnId_idx" ON "ToolExecution"("turnId");
CREATE INDEX "ToolExecution_telegramChatId_createdAt_idx" ON "ToolExecution"("telegramChatId", "createdAt");
CREATE UNIQUE INDEX "AlertDelivery_idempotencyKey_key" ON "AlertDelivery"("idempotencyKey");
CREATE INDEX "AlertDelivery_telegramChatId_createdAt_idx" ON "AlertDelivery"("telegramChatId", "createdAt");
CREATE INDEX "AlertDelivery_status_attemptedAt_idx" ON "AlertDelivery"("status", "attemptedAt");
