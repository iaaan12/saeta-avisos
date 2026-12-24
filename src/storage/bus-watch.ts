import { BusWatchStatus } from '@prisma/client';
import prisma from './prisma.js';

function activeKey(telegramChatId: string, codLinea: string, interno: string) {
  return `${telegramChatId}:${codLinea}:${interno}`;
}

export async function createOrRefreshBusWatch(input: {
  telegramChatId: string;
  codLinea: string;
  interno: string;
  codigoParada: string;
  thresholdMinutes?: number;
  expiresAt: Date;
}) {
  const key = activeKey(input.telegramChatId, input.codLinea, input.interno);
  return prisma.busWatch.upsert({
    where: { activeKey: key },
    create: {
      ...input,
      thresholdMinutes: input.thresholdMinutes ?? 5,
      activeKey: key,
      status: BusWatchStatus.ACTIVE
    },
    update: {
      codigoParada: input.codigoParada,
      thresholdMinutes: input.thresholdMinutes ?? 5,
      expiresAt: input.expiresAt,
      status: BusWatchStatus.ACTIVE,
      notifiedAt: null,
      cancelledAt: null,
      errorMessage: null
    }
  });
}

export async function getActiveBusWatch(id: string, telegramChatId?: string) {
  return prisma.busWatch.findFirst({
    where: { id, telegramChatId, status: BusWatchStatus.ACTIVE }
  });
}

export async function listActiveBusWatches() {
  return prisma.busWatch.findMany({
    where: { status: BusWatchStatus.ACTIVE, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'asc' }
  });
}

export async function listActiveBusWatchesForLine(codLinea: string) {
  return prisma.busWatch.findMany({
    where: { codLinea, status: BusWatchStatus.ACTIVE, expiresAt: { gt: new Date() } }
  });
}

export async function getActiveWatchedLineCodes() {
  const rows = await prisma.busWatch.findMany({
    where: { status: BusWatchStatus.ACTIVE, expiresAt: { gt: new Date() } },
    select: { codLinea: true },
    distinct: ['codLinea']
  });
  return rows.map(row => row.codLinea);
}

export async function cancelBusWatch(id: string, telegramChatId: string) {
  const result = await prisma.busWatch.updateMany({
    where: { id, telegramChatId, status: BusWatchStatus.ACTIVE },
    data: { status: BusWatchStatus.CANCELLED, activeKey: null, cancelledAt: new Date() }
  });
  return result.count === 1;
}

export async function markBusWatchNotified(id: string) {
  const result = await prisma.busWatch.updateMany({
    where: { id, status: BusWatchStatus.ACTIVE },
    data: { status: BusWatchStatus.NOTIFIED, activeKey: null, notifiedAt: new Date() }
  });
  return result.count === 1;
}

export async function failBusWatch(id: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const result = await prisma.busWatch.updateMany({
    where: { id, status: BusWatchStatus.ACTIVE },
    data: { status: BusWatchStatus.FAILED, activeKey: null, errorMessage: message.slice(0, 500) }
  });
  return result.count === 1;
}

export async function expireBusWatches(now = new Date()) {
  return prisma.busWatch.updateMany({
    where: { status: BusWatchStatus.ACTIVE, expiresAt: { lte: now } },
    data: { status: BusWatchStatus.EXPIRED, activeKey: null }
  });
}

export async function cancelBusWatchesForUser(telegramChatId: string) {
  return prisma.busWatch.updateMany({
    where: { telegramChatId, status: BusWatchStatus.ACTIVE },
    data: { status: BusWatchStatus.CANCELLED, activeKey: null, cancelledAt: new Date() }
  });
}
