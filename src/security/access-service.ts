import { AuthorizedUserRole, AuthorizedUserStatus, Prisma } from '@prisma/client';
import { loadConfig } from '../config/index.js';
import prisma from '../storage/prisma.js';

const REQUEST_NOTIFICATION_WINDOW_MS = 24 * 60 * 60 * 1000;
const REVOCATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface TelegramIdentity {
  chatId: string;
  username?: string;
  displayName?: string;
}

function requireOwnerChatId(): string {
  const ownerChatId = loadConfig().telegramOwnerChatId;
  if (!ownerChatId) throw new Error('Falta TELEGRAM_OWNER_CHAT_ID.');
  return ownerChatId;
}

export function isOwnerChatId(chatId: string): boolean {
  return chatId === loadConfig().telegramOwnerChatId;
}

export async function ensureOwner() {
  const telegramChatId = requireOwnerChatId();
  return prisma.authorizedUser.upsert({
    where: { telegramChatId },
    update: {
      role: AuthorizedUserRole.OWNER,
      status: AuthorizedUserStatus.ACTIVE,
      approvedAt: new Date(),
      approvedByChatId: telegramChatId,
      revokedAt: null,
      deleteAfter: null
    },
    create: {
      telegramChatId,
      role: AuthorizedUserRole.OWNER,
      status: AuthorizedUserStatus.ACTIVE,
      approvedAt: new Date(),
      approvedByChatId: telegramChatId
    }
  });
}

export async function getAccessUser(chatId: string) {
  if (isOwnerChatId(chatId)) return ensureOwner();
  return prisma.authorizedUser.findUnique({ where: { telegramChatId: chatId } });
}

export async function isAuthorized(chatId: string): Promise<boolean> {
  const user = await getAccessUser(chatId);
  return user?.status === AuthorizedUserStatus.ACTIVE;
}

export async function requestAccess(identity: TelegramIdentity) {
  if (isOwnerChatId(identity.chatId)) {
    const owner = await ensureOwner();
    return { user: owner, authorized: true, shouldNotifyOwner: false };
  }

  const existing = await prisma.authorizedUser.findUnique({ where: { telegramChatId: identity.chatId } });
  if (existing?.status === AuthorizedUserStatus.ACTIVE) {
    if (identity.username !== existing.telegramUsername || identity.displayName !== existing.telegramDisplayName) {
      await prisma.authorizedUser.update({
        where: { id: existing.id },
        data: { telegramUsername: identity.username, telegramDisplayName: identity.displayName }
      });
    }
    return { user: existing, authorized: true, shouldNotifyOwner: false };
  }

  const now = new Date();
  const shouldNotifyOwner = !existing?.lastRequestNotifiedAt ||
    now.getTime() - existing.lastRequestNotifiedAt.getTime() >= REQUEST_NOTIFICATION_WINDOW_MS;
  const user = await prisma.authorizedUser.upsert({
    where: { telegramChatId: identity.chatId },
    update: {
      telegramUsername: identity.username,
      telegramDisplayName: identity.displayName,
      status: AuthorizedUserStatus.PENDING,
      requestedAt: now,
      revokedAt: null,
      deleteAfter: null
    },
    create: {
      telegramChatId: identity.chatId,
      telegramUsername: identity.username,
      telegramDisplayName: identity.displayName,
      status: AuthorizedUserStatus.PENDING,
      requestedAt: now,
      lastRequestNotifiedAt: null
    }
  });
  return { user, authorized: false, shouldNotifyOwner };
}

export async function markAccessRequestNotified(chatId: string) {
  return prisma.authorizedUser.update({
    where: { telegramChatId: chatId },
    data: { lastRequestNotifiedAt: new Date() }
  });
}

async function assertOwner(actorChatId: string) {
  if (!isOwnerChatId(actorChatId)) throw new Error('OWNER_REQUIRED');
  await ensureOwner();
}

export async function approveUser(actorChatId: string, targetChatId: string) {
  await assertOwner(actorChatId);
  if (isOwnerChatId(targetChatId)) return ensureOwner();
  return prisma.authorizedUser.update({
    where: { telegramChatId: targetChatId },
    data: {
      status: AuthorizedUserStatus.ACTIVE,
      role: AuthorizedUserRole.USER,
      approvedAt: new Date(),
      approvedByChatId: actorChatId,
      revokedAt: null,
      deleteAfter: null
    }
  });
}

export async function rejectUser(actorChatId: string, targetChatId: string) {
  await assertOwner(actorChatId);
  if (isOwnerChatId(targetChatId)) throw new Error('OWNER_CANNOT_BE_REJECTED');
  const now = new Date();
  const user = await prisma.authorizedUser.update({
    where: { telegramChatId: targetChatId },
    data: {
      status: AuthorizedUserStatus.REVOKED,
      revokedAt: now,
      deleteAfter: new Date(now.getTime() + REVOCATION_RETENTION_MS)
    }
  });
  await prisma.busWatch.updateMany({
    where: { telegramChatId: targetChatId, status: 'ACTIVE' },
    data: { status: 'CANCELLED', activeKey: null, cancelledAt: now }
  });
  return user;
}

export async function revokeUser(actorChatId: string, targetChatId: string) {
  await assertOwner(actorChatId);
  if (isOwnerChatId(targetChatId)) throw new Error('OWNER_CANNOT_BE_REVOKED');
  const now = new Date();
  const user = await prisma.authorizedUser.update({
    where: { telegramChatId: targetChatId },
    data: {
      status: AuthorizedUserStatus.SCHEDULED_FOR_DELETION,
      revokedAt: now,
      deleteAfter: new Date(now.getTime() + REVOCATION_RETENTION_MS)
    }
  });
  await prisma.busWatch.updateMany({
    where: { telegramChatId: targetChatId, status: 'ACTIVE' },
    data: { status: 'CANCELLED', activeKey: null, cancelledAt: now }
  });
  return user;
}

export async function listAuthorizedUsers() {
  return prisma.authorizedUser.findMany({
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    select: {
      telegramChatId: true,
      telegramUsername: true,
      telegramDisplayName: true,
      role: true,
      status: true,
      approvedAt: true,
      deleteAfter: true
    }
  });
}

export async function resolveUserReference(reference: string) {
  const normalized = reference.trim().replace(/^@/, '').toLowerCase();
  if (!normalized) return { status: 'not_found' as const };
  const users = await prisma.authorizedUser.findMany({ where: { role: AuthorizedUserRole.USER } });
  const matches = users.filter(user =>
    user.telegramChatId === reference.trim() ||
    user.telegramUsername?.toLowerCase() === normalized ||
    user.telegramDisplayName?.toLowerCase() === normalized
  );
  if (matches.length === 1) return { status: 'ok' as const, user: matches[0] };
  if (matches.length > 1) {
    return {
      status: 'ambiguous' as const,
      options: matches.map(user => ({
        telegramChatId: user.telegramChatId,
        username: user.telegramUsername,
        displayName: user.telegramDisplayName,
        status: user.status
      }))
    };
  }
  return { status: 'not_found' as const };
}

export async function deleteAllUserData(actorChatId: string, targetChatId: string) {
  if (actorChatId !== targetChatId) await assertOwner(actorChatId);
  if (isOwnerChatId(targetChatId)) throw new Error('OWNER_CANNOT_BE_DELETED');
  return prisma.$transaction(async tx => {
    await tx.pendingSaldoQuery.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.saldoQueryLog.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.saetaCard.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.alertDelivery.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.alertState.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.busWatch.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.conversationSession.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.toolExecution.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.pendingAction.deleteMany({
      where: { OR: [{ telegramChatId: targetChatId }, { requestedByChatId: targetChatId }] }
    });
    await tx.userConfig.deleteMany({ where: { telegramChatId: targetChatId } });
    await tx.authorizedUser.deleteMany({ where: { telegramChatId: targetChatId } });
    return { success: true, telegramChatId: targetChatId };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function deleteUsersPastRetention(now = new Date()) {
  const users = await prisma.authorizedUser.findMany({
    where: {
      role: AuthorizedUserRole.USER,
      status: { in: [AuthorizedUserStatus.PENDING, AuthorizedUserStatus.REVOKED, AuthorizedUserStatus.SCHEDULED_FOR_DELETION] },
      deleteAfter: { lte: now }
    },
    select: { telegramChatId: true }
  });
  for (const user of users) await deleteAllUserData(requireOwnerChatId(), user.telegramChatId);
  return users.length;
}
