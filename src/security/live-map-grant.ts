import crypto from 'node:crypto';
import { decryptSensitive, encryptSensitive } from './crypto.js';

export interface LiveMapGrant {
  version: 1;
  chatId: string;
  codLinea: string;
  expiresAt: number;
  nonce: string;
}

export function createLiveMapGrant(input: { chatId: string; codLinea: string; ttlMs?: number }) {
  const grant: LiveMapGrant = {
    version: 1,
    chatId: input.chatId,
    codLinea: input.codLinea,
    expiresAt: Date.now() + (input.ttlMs ?? 30 * 60 * 1000),
    nonce: crypto.randomBytes(12).toString('base64url')
  };
  return encryptSensitive(JSON.stringify(grant));
}

export function readLiveMapGrant(token: string): LiveMapGrant | null {
  try {
    const parsed = JSON.parse(decryptSensitive(token)) as Partial<LiveMapGrant>;
    if (parsed.version !== 1 || !parsed.chatId || !parsed.codLinea || !parsed.expiresAt || !parsed.nonce) return null;
    if (parsed.expiresAt <= Date.now()) return null;
    return parsed as LiveMapGrant;
  } catch {
    return null;
  }
}
