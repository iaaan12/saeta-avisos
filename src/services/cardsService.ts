import { normalizeCardNumber } from '../utils/masking.js';
import { 
  saveSaetaCard, 
  listSaetaCards, 
  deleteSaetaCard,
  updateSaetaCardManualSaldo
} from '../storage/saetaCards.js';

export async function getUserCards(chatId: string) {
  return await listSaetaCards(chatId);
}

export async function saveUserCard(chatId: string, numero: string, alias?: string) {
  const normalized = normalizeCardNumber(numero);
  await saveSaetaCard({ telegramChatId: chatId, numeroTarjeta: normalized, alias });
  return normalized;
}

export async function deleteUserCard(chatId: string, numero: string) {
  const normalized = normalizeCardNumber(numero);
  const result = await deleteSaetaCard({ telegramChatId: chatId, numeroTarjeta: normalized });
  return { normalized, deletedCount: result.count };
}
