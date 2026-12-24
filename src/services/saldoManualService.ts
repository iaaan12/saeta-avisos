import { listSaetaCards, updateSaetaCardManualSaldo } from '../storage/saetaCards.js';

export async function getUserManualBalances(chatId: string) {
  const cards = await listSaetaCards(chatId);
  return cards.map(c => ({
    numeroTarjeta: c.numeroTarjeta,
    alias: c.alias,
    saldoManual: c.saldoManual,
    fechaSaldoManual: c.fechaSaldoManual
  }));
}

export async function saveUserManualBalance(chatId: string, amountRaw: any, targetCardAliasOrNumber?: string) {
  if (amountRaw === null || amountRaw === undefined) {
    throw new Error('Monto inválido. Debes indicar un número.');
  }
  
  let amountStr = String(amountRaw).replace('$', '').replace(/\s/g, '');
  // Replace all dots if there is a comma (e.g. 2.500,50 -> 2500.50)
  if (amountStr.includes(',')) {
    amountStr = amountStr.replace(/\./g, '').replace(',', '.');
  }

  const amount = parseFloat(amountStr);
  if (isNaN(amount) || !isFinite(amount)) {
    throw new Error('Monto inválido. No es un número válido.');
  }

  if (amount <= 0) {
    throw new Error('Monto inválido. Debe ser mayor a 0.');
  }

  if (amount > 100000) {
    throw new Error('Monto inválido. Supera el límite permitido de $100000.');
  }
  const cards = await listSaetaCards(chatId);
  
  if (cards.length === 0) {
    throw new Error('NO_CARDS');
  }

  let cardToUpdate = null;

  if (cards.length === 1) {
    cardToUpdate = cards[0];
  } else {
    if (!targetCardAliasOrNumber) {
      throw new Error('MULTIPLE_CARDS_SPECIFY_ONE');
    }
    const lowerTarget = targetCardAliasOrNumber.toLowerCase();
    cardToUpdate = cards.find(c => 
      c.numeroTarjeta.includes(lowerTarget) || 
      (c.alias && c.alias.toLowerCase() === lowerTarget)
    );
    if (!cardToUpdate) {
      throw new Error('CARD_NOT_FOUND');
    }
  }

  await updateSaetaCardManualSaldo({
    telegramChatId: chatId,
    numeroTarjeta: cardToUpdate.numeroTarjeta,
    saldoManual: amount,
    saldoManualNota: 'Actualizado manualmente'
  });

  return {
    numeroTarjeta: cardToUpdate.numeroTarjeta,
    alias: cardToUpdate.alias,
    amount
  };
}
