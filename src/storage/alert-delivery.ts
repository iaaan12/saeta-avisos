import prisma from './prisma.js';

export function alertDeliveryKey(chatId: string, codLinea: string, interno: string, cooldownMinutes: number) {
  const bucket = Math.floor(Date.now() / (cooldownMinutes * 60_000));
  return `${chatId}:${codLinea}:${interno}:${bucket}`;
}

export async function beginAlertDelivery(input: {
  idempotencyKey: string;
  telegramChatId: string;
  codLinea: string;
  interno: string;
}) {
  try {
    return await prisma.alertDelivery.create({ data: input });
  } catch {
    const existing = await prisma.alertDelivery.findUnique({
      where: { idempotencyKey: input.idempotencyKey }
    });
    if (!existing || existing.status !== 'FAILED') return null;
    return prisma.alertDelivery.update({
      where: { id: existing.id },
      data: {
        status: 'PENDING',
        attemptedAt: new Date(),
        errorMessage: null
      }
    });
  }
}

export async function markAlertDeliverySent(id: string) {
  return prisma.alertDelivery.update({
    where: { id },
    data: { status: 'SENT', sentAt: new Date(), errorMessage: null }
  });
}

export async function markAlertDeliveryFailed(id: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return prisma.alertDelivery.update({
    where: { id },
    data: { status: 'FAILED', errorMessage: message.slice(0, 500) }
  });
}

export async function cleanOldAlertDeliveries(days = 7) {
  return prisma.alertDelivery.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } }
  });
}
