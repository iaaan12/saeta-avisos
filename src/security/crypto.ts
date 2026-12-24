import crypto from 'crypto';
import { loadConfig } from '../config/index.js';

const ENVELOPE_VERSION = 'enc-v1';

function decodeMasterKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, 'hex');
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length !== 32) {
    throw new Error('APP_DATA_ENCRYPTION_KEY debe representar exactamente 32 bytes.');
  }
  return decoded;
}

function getMasterKey(): Buffer {
  const raw = loadConfig().dataEncryptionKey;
  if (!raw) throw new Error('Falta APP_DATA_ENCRYPTION_KEY.');
  return decodeMasterKey(raw);
}

function deriveKey(purpose: 'encryption' | 'lookup'): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', getMasterKey(), Buffer.from('saeta-ai-first-v1'), Buffer.from(purpose), 32));
}

export function isEncryptedValue(value: string): boolean {
  return value.startsWith(`${ENVELOPE_VERSION}.`);
}

export function encryptSensitive(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey('encryption'), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENVELOPE_VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptSensitive(value: string): string {
  if (!isEncryptedValue(value)) return value;
  const [version, ivRaw, tagRaw, ciphertextRaw] = value.split('.');
  if (version !== ENVELOPE_VERSION || !ivRaw || !tagRaw || !ciphertextRaw) {
    throw new Error('El valor cifrado tiene un formato inválido.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('encryption'), Buffer.from(ivRaw, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextRaw, 'base64url')),
    decipher.final()
  ]).toString('utf8');
}

export function sensitiveLookupHash(value: string): string {
  return crypto.createHmac('sha256', deriveKey('lookup')).update(value).digest('hex');
}

export function hashPayload(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function getLastDigits(value: string, count = 4): string {
  return value.slice(-Math.max(1, count));
}

export function generateEncryptionKey(): string {
  return crypto.randomBytes(32).toString('base64');
}
