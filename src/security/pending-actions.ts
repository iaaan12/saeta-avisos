import { PendingActionStatus } from '@prisma/client';
import prisma from '../storage/prisma.js';
import { decryptSensitive, encryptSensitive, hashPayload } from './crypto.js';

export interface PendingActionPayload {
  [key: string]: unknown;
}

export async function createPendingAction(input: {
  telegramChatId: string;
  requestedByChatId: string;
  actionType: string;
  payload: PendingActionPayload;
  ttlMinutes?: number;
}) {
  const serialized = JSON.stringify(input.payload);
  const expiresAt = new Date(Date.now() + (input.ttlMinutes ?? 10) * 60_000);
  return prisma.pendingAction.create({
    data: {
      telegramChatId: input.telegramChatId,
      requestedByChatId: input.requestedByChatId,
      actionType: input.actionType,
      payloadEncrypted: encryptSensitive(serialized),
      payloadHash: hashPayload(serialized),
      expiresAt
    }
  });
}

export async function readPendingAction(id: string) {
  const action = await prisma.pendingAction.findUnique({ where: { id } });
  if (!action) return null;
  const serialized = decryptSensitive(action.payloadEncrypted);
  if (hashPayload(serialized) !== action.payloadHash) throw new Error('PENDING_ACTION_TAMPERED');
  return { ...action, payload: JSON.parse(serialized) as PendingActionPayload };
}

export async function claimPendingAction(id: string, confirmedByChatId: string) {
  const now = new Date();
  const claimed = await prisma.pendingAction.updateMany({
    where: { id, status: PendingActionStatus.PENDING, expiresAt: { gt: now } },
    data: {
      status: PendingActionStatus.CONFIRMED,
      confirmedAt: now,
      confirmedByChatId
    }
  });
  if (claimed.count !== 1) {
    const current = await prisma.pendingAction.findUnique({ where: { id } });
    if (!current) throw new Error('PENDING_ACTION_NOT_FOUND');
    if (current.expiresAt <= now || current.status === PendingActionStatus.EXPIRED) throw new Error('PENDING_ACTION_EXPIRED');
    throw new Error('PENDING_ACTION_ALREADY_RESOLVED');
  }
  return readPendingAction(id);
}

export async function cancelPendingAction(id: string, actorChatId: string) {
  const action = await prisma.pendingAction.findUnique({ where: { id } });
  if (!action) throw new Error('PENDING_ACTION_NOT_FOUND');
  if (action.requestedByChatId !== actorChatId && action.telegramChatId !== actorChatId) {
    throw new Error('PENDING_ACTION_FORBIDDEN');
  }
  const updated = await prisma.pendingAction.updateMany({
    where: { id, status: PendingActionStatus.PENDING },
    data: { status: PendingActionStatus.CANCELLED }
  });
  if (updated.count !== 1) throw new Error('PENDING_ACTION_ALREADY_RESOLVED');
}

export async function failPendingAction(id: string, error: unknown) {
  await prisma.pendingAction.update({
    where: { id },
    data: {
      status: PendingActionStatus.FAILED,
      errorMessage: error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500)
    }
  });
}

export async function expirePendingActions(now = new Date()) {
  return prisma.pendingAction.updateMany({
    where: { status: PendingActionStatus.PENDING, expiresAt: { lte: now } },
    data: { status: PendingActionStatus.EXPIRED }
  });
}
