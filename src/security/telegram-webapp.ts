import crypto from 'node:crypto';

export interface TelegramWebAppValidation {
  valid: boolean;
  userId?: string;
  authDate?: number;
  error?: string;
}

function safeHexEqual(left: string, right: string) {
  if (!/^[0-9a-f]+$/i.test(left) || !/^[0-9a-f]+$/i.test(right) || left.length !== right.length) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

export function validateTelegramWebAppInitData(
  raw: string,
  botToken: string,
  options: { nowMs?: number; maxAgeSeconds?: number } = {}
): TelegramWebAppValidation {
  if (!raw || !botToken) return { valid: false, error: 'MISSING_AUTH_DATA' };
  try {
    const params = new URLSearchParams(raw);
    const receivedHash = params.get('hash') ?? '';
    params.delete('hash');
    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expectedHash = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
    if (!safeHexEqual(receivedHash, expectedHash)) return { valid: false, error: 'INVALID_SIGNATURE' };

    const authDate = Number(params.get('auth_date'));
    const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
    const maxAge = options.maxAgeSeconds ?? 5 * 60;
    if (!Number.isInteger(authDate) || authDate > nowSeconds + 60 || nowSeconds - authDate > maxAge) {
      return { valid: false, error: 'AUTH_DATA_EXPIRED' };
    }
    const user = JSON.parse(params.get('user') ?? '{}') as { id?: number | string };
    if (user.id === undefined || user.id === null) return { valid: false, error: 'USER_MISSING' };
    return { valid: true, userId: String(user.id), authDate };
  } catch {
    return { valid: false, error: 'INVALID_AUTH_DATA' };
  }
}
