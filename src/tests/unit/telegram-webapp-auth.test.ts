import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createLiveMapGrant, readLiveMapGrant } from '../../security/live-map-grant.js';
import { validateTelegramWebAppInitData } from '../../security/telegram-webapp.js';

const BOT_TOKEN = '123456:unit-test-token';

function signedInitData(userId: string, authDate: number, token = BOT_TOKEN) {
  const values = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'unit-query',
    user: JSON.stringify({ id: Number(userId), first_name: 'Prueba' })
  });
  const dataCheckString = [...values.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  values.set('hash', crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex'));
  return values.toString();
}

test('valida identidad Telegram firmada y reciente', () => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const result = validateTelegramWebAppInitData(signedInitData('1000000001', nowSeconds), BOT_TOKEN);
  assert.equal(result.valid, true);
  assert.equal(result.userId, '1000000001');
});

test('rechaza firma alterada y auth_date vencido', () => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  assert.equal(validateTelegramWebAppInitData(signedInitData('1000000001', nowSeconds) + 'x', BOT_TOKEN).valid, false);
  assert.equal(validateTelegramWebAppInitData(signedInitData('1000000001', nowSeconds - 900), BOT_TOKEN).valid, false);
});

test('la concesión del mapa queda cifrada, vinculada y vence', () => {
  const previous = process.env.APP_DATA_ENCRYPTION_KEY;
  process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 22).toString('base64');
  try {
    const token = createLiveMapGrant({ chatId: '1000000001', codLinea: '500', ttlMs: 60_000 });
    assert.doesNotMatch(token, /1000000001|500/);
    const grant = readLiveMapGrant(token);
    assert.equal(grant?.chatId, '1000000001');
    assert.equal(grant?.codLinea, '500');
    assert.equal(readLiveMapGrant(createLiveMapGrant({ chatId: '1', codLinea: '2', ttlMs: -1 })), null);
  } finally {
    if (previous === undefined) delete process.env.APP_DATA_ENCRYPTION_KEY;
    else process.env.APP_DATA_ENCRYPTION_KEY = previous;
  }
});
