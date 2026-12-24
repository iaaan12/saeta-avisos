import prisma from './prisma.js';
import { decryptSensitive, encryptSensitive, getLastDigits, sensitiveLookupHash } from '../security/crypto.js';

function toDomainCard<T extends { numeroTarjeta: string }>(card: T): T {
  return { ...card, numeroTarjeta: decryptSensitive(card.numeroTarjeta) };
}

export async function saveSaetaCard(data: { telegramChatId: string; numeroTarjeta: string; alias?: string }) {
  const numeroLookupHash = sensitiveLookupHash(data.numeroTarjeta);
  const existing = await prisma.saetaCard.findFirst({
    where: {
      telegramChatId: data.telegramChatId,
      OR: [{ numeroLookupHash }, { numeroTarjeta: data.numeroTarjeta }]
    }
  });
  const stored = existing
    ? await prisma.saetaCard.update({
        where: { id: existing.id },
        data: {
          alias: data.alias,
          numeroTarjeta: encryptSensitive(data.numeroTarjeta),
          numeroLookupHash,
          numeroLast4: getLastDigits(data.numeroTarjeta)
        }
      })
    : await prisma.saetaCard.create({
        data: {
          telegramChatId: data.telegramChatId,
          numeroTarjeta: encryptSensitive(data.numeroTarjeta),
          numeroLookupHash,
          numeroLast4: getLastDigits(data.numeroTarjeta),
          alias: data.alias
        }
      });
  return toDomainCard(stored);
}

export async function listSaetaCards(telegramChatId: string) {
  const cards = await prisma.saetaCard.findMany({
    where: { telegramChatId },
    orderBy: { createdAt: 'asc' }
  });
  return cards.map(toDomainCard);
}

export async function deleteSaetaCard(data: { telegramChatId: string; numeroTarjeta: string }) {
  const numeroLookupHash = sensitiveLookupHash(data.numeroTarjeta);
  return await prisma.saetaCard.deleteMany({
    where: {
      telegramChatId: data.telegramChatId,
      OR: [{ numeroLookupHash }, { numeroTarjeta: data.numeroTarjeta }]
    }
  });
}

export async function getSaetaCard(data: { telegramChatId: string; numeroTarjeta: string }) {
  const numeroLookupHash = sensitiveLookupHash(data.numeroTarjeta);
  const card = await prisma.saetaCard.findFirst({
    where: {
      telegramChatId: data.telegramChatId,
      OR: [{ numeroLookupHash }, { numeroTarjeta: data.numeroTarjeta }]
    }
  });
  return card ? toDomainCard(card) : null;
}

export async function updateSaetaCardManualSaldo(data: { telegramChatId: string; numeroTarjeta: string; saldoManual: number; saldoManualNota?: string }) {
  const numeroLookupHash = sensitiveLookupHash(data.numeroTarjeta);
  const card = await prisma.saetaCard.findFirst({
    where: {
      telegramChatId: data.telegramChatId,
      OR: [{ numeroLookupHash }, { numeroTarjeta: data.numeroTarjeta }]
    }
  });
  if (!card) throw new Error('CARD_NOT_FOUND');
  const updated = await prisma.saetaCard.update({
    where: { id: card.id },
    data: {
      saldoManual: data.saldoManual,
      fechaSaldoManual: new Date(),
      saldoManualNota: data.saldoManualNota
    }
  });
  return toDomainCard(updated);
}
