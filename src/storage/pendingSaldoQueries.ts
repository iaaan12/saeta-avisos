import { prisma } from './prisma.js';
import { decryptSensitive, encryptSensitive } from '../security/crypto.js';

export async function createPendingSaldoQuery(data: {
  telegramChatId: string;
  numeroTarjeta: string;
  sessionCookie: string;
  captchaCacheKey?: string;
  ttlMinutes?: number;
}) {
  const ttl = data.ttlMinutes || 5;
  const expiresAt = new Date(Date.now() + ttl * 60000);

  // Remove any previous pending queries for this user to avoid confusion
  await prisma.pendingSaldoQuery.deleteMany({
    where: { telegramChatId: data.telegramChatId }
  });

  return await prisma.pendingSaldoQuery.create({
    data: {
      telegramChatId: data.telegramChatId,
      numeroTarjeta: encryptSensitive(data.numeroTarjeta),
      sessionCookie: encryptSensitive(data.sessionCookie),
      captchaCacheKey: data.captchaCacheKey,
      expiresAt
    }
  });
}

export async function getLatestPendingSaldoQuery(telegramChatId: string) {
  const query = await prisma.pendingSaldoQuery.findFirst({
    where: { telegramChatId },
    orderBy: { createdAt: 'desc' }
  });
  return query ? {
    ...query,
    numeroTarjeta: decryptSensitive(query.numeroTarjeta),
    sessionCookie: decryptSensitive(query.sessionCookie)
  } : null;
}

export async function deletePendingSaldoQuery(id: number) {
  return await prisma.pendingSaldoQuery.delete({
    where: { id }
  }).catch(() => null); // ignore if already deleted
}

export async function deleteExpiredPendingSaldoQueries() {
  return await prisma.pendingSaldoQuery.deleteMany({
    where: {
      expiresAt: {
        lt: new Date()
      }
    }
  });
}

export async function cancelPendingSaldoQuery(telegramChatId: string) {
  return await prisma.pendingSaldoQuery.deleteMany({
    where: { telegramChatId }
  });
}
