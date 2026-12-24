import prisma from '../../storage/prisma.js';
import { decryptSensitive, encryptSensitive } from '../../security/crypto.js';
import { redactSensitiveForStorage } from '../../security/redaction.js';
import type { AiMessage } from './types.js';

const HISTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_HISTORY_MESSAGES = 20;

function sanitizeText(text: string): string {
  return redactSensitiveForStorage(text);
}

export function sanitizeMessages(messages: AiMessage[]): AiMessage[] {
  return messages.slice(-MAX_HISTORY_MESSAGES).map(message => ({
    ...message,
    text: message.text ? sanitizeText(message.text) : undefined,
    toolCalls: message.toolCalls?.map(call => ({ ...call, args: sanitizeObject(call.args) as Record<string, unknown> })),
    toolResults: message.toolResults?.map(result => ({ ...result, result: sanitizeObject(result.result) }))
  }));
}

function sanitizeObject(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeText(value);
  if (Array.isArray(value)) return value.map(sanitizeObject);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => {
      if (/token|cookie|secret|api.?key|numeroTarjeta|currentLocation(Lat|Lng)/i.test(key) || /^(lat|lng|latitude|longitude)$/i.test(key)) {
        return [key, '[dato sensible ocultado]'];
      }
      return [key, sanitizeObject(item)];
    }));
  }
  return value;
}

export async function loadConversation(chatId: string): Promise<AiMessage[]> {
  const session = await prisma.conversationSession.findUnique({ where: { telegramChatId: chatId } });
  if (!session || session.expiresAt <= new Date()) return [];
  try {
    return JSON.parse(decryptSensitive(session.historyEncrypted)) as AiMessage[];
  } catch {
    return [];
  }
}

export async function saveConversation(chatId: string, messages: AiMessage[], provider?: string, turnId?: string) {
  const sanitized = sanitizeMessages(messages);
  await prisma.conversationSession.upsert({
    where: { telegramChatId: chatId },
    update: {
      historyEncrypted: encryptSensitive(JSON.stringify(sanitized)),
      provider,
      lastTurnId: turnId,
      expiresAt: new Date(Date.now() + HISTORY_TTL_MS)
    },
    create: {
      telegramChatId: chatId,
      historyEncrypted: encryptSensitive(JSON.stringify(sanitized)),
      provider,
      lastTurnId: turnId,
      expiresAt: new Date(Date.now() + HISTORY_TTL_MS)
    }
  });
}

export async function deleteExpiredConversations() {
  return prisma.conversationSession.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}
