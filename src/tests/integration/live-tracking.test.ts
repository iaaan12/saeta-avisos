import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { assertSafeTestDatabaseUrl } from '../../security/test-database.js';

process.env.DATABASE_URL = assertSafeTestDatabaseUrl();
process.env.TELEGRAM_OWNER_CHAT_ID = '9999990001';
process.env.TELEGRAM_BOT_TOKEN = '123456:integration-map-token';
process.env.USE_TELEGRAM_TEST_BOT = 'false';
process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 33).toString('base64');

const prefix = `live-tracking-${Date.now()}`;
const chatId = String(7_000_000_000 + Math.floor(Math.random() * 100_000_000));
const codLinea = `${prefix}-500`;
const interno = '217';

let prisma: (typeof import('../../storage/prisma.js'))['prisma'];
let access: typeof import('../../security/access-service.js');
let tracking: typeof import('../../services/internalTrackingService.js');
let storage: typeof import('../../storage/index.js');
let main: typeof import('../../main.js');
let grants: typeof import('../../security/live-map-grant.js');

function signedInitData(userId: string) {
  const values = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'integration-query',
    user: JSON.stringify({ id: Number(userId), first_name: 'Integración' })
  });
  const data = [...values.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.TELEGRAM_BOT_TOKEN!).digest();
  values.set('hash', crypto.createHmac('sha256', secret).update(data).digest('hex'));
  return values.toString();
}

before(async () => {
  ({ prisma } = await import('../../storage/prisma.js'));
  access = await import('../../security/access-service.js');
  tracking = await import('../../services/internalTrackingService.js');
  storage = await import('../../storage/index.js');
  main = await import('../../main.js');
  grants = await import('../../security/live-map-grant.js');
  await access.ensureOwner();
  await prisma.authorizedUser.create({ data: { telegramChatId: chatId, status: 'ACTIVE', approvedAt: new Date(), approvedByChatId: '9999990001' } });
  await prisma.linea.create({ data: { codLinea, descripcion: '5A Integración' } });
  await prisma.parada.createMany({ data: [
    { codLinea, codigoParada: `${prefix}-behind`, descripcionParada: 'Atrás', lat: -24.795, lng: -65.42, orden: 1 },
    { codLinea, codigoParada: `${prefix}-target`, descripcionParada: 'Destino prueba', lat: -24.76, lng: -65.42, orden: 2 }
  ] });
  await prisma.nodoRuta.createMany({ data: [
    { codLinea, lat: -24.80, lng: -65.42, orden: 1 },
    { codLinea, lat: -24.78, lng: -65.42, orden: 2 },
    { codLinea, lat: -24.76, lng: -65.42, orden: 3 },
    { codLinea, lat: -24.74, lng: -65.42, orden: 4 }
  ] });
  await prisma.userConfig.create({ data: {
    telegramChatId: chatId,
    currentLocationLat: -24.76,
    currentLocationLng: -65.42,
    currentLocationUpdatedAt: new Date()
  } });
  await prisma.busPosition.create({ data: {
    codLinea,
    nombreLinea: '5A Integración',
    interno,
    lat: -24.79,
    lng: -65.42,
    proximaParada: 'Atrás',
    timestamp: new Date()
  } });
  await storage.loadRouteCache();
});

after(async () => {
  await prisma.alertDelivery.deleteMany({ where: { telegramChatId: chatId } });
  await prisma.busWatch.deleteMany({ where: { telegramChatId: chatId } });
  await prisma.busPosition.deleteMany({ where: { codLinea } });
  await prisma.userConfig.deleteMany({ where: { telegramChatId: chatId } });
  await prisma.authorizedUser.deleteMany({ where: { telegramChatId: { in: [chatId, '9999990001'] } } });
  await prisma.parada.deleteMany({ where: { codLinea } });
  await prisma.nodoRuta.deleteMany({ where: { codLinea } });
  await prisma.linea.deleteMany({ where: { codLinea } });
  await prisma.$disconnect();
});

test('crea un único seguimiento activo y permite cancelarlo una vez', async () => {
  const first = await tracking.startBusWatch(chatId, codLinea, interno);
  assert.equal(first.success, true);
  if (!first.success) return;
  assert.equal(first.watch.thresholdMinutes, 5);
  const second = await tracking.startBusWatch(chatId, codLinea, interno);
  assert.equal(second.success, true);
  if (!second.success) return;
  assert.equal(second.watch.id, first.watch.id);
  assert.equal(await prisma.busWatch.count({ where: { telegramChatId: chatId, status: 'ACTIVE' } }), 1);
  assert.equal(await storage.cancelBusWatch(first.watch.id, chatId), true);
  assert.equal(await storage.cancelBusWatch(first.watch.id, chatId), false);
  const refreshed = await tracking.startBusWatch(chatId, codLinea, interno);
  assert.equal(refreshed.success, true);
  if (!refreshed.success) return;
  assert.equal(await storage.markBusWatchNotified(refreshed.watch.id), true);
  assert.equal(await storage.markBusWatchNotified(refreshed.watch.id), false);
  assert.equal((await prisma.busWatch.findUniqueOrThrow({ where: { id: refreshed.watch.id } })).status, 'NOTIFIED');
});

test('el mapa no entrega datos sin Telegram y sí los entrega al usuario autorizado', async () => {
  const state: import('../../main.js').ApplicationRuntimeState = {
    startedAt: new Date().toISOString(), configValid: true, configErrors: [], catalog: null, routeCache: null,
    botReady: false, schedulerReady: false, startupError: null
  };
  const server = main.createApplicationServer(state);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const grant = grants.createLiveMapGrant({ chatId, codLinea });
    const url = `http://127.0.0.1:${address.port}/api/mapa/linea?grant=${encodeURIComponent(grant)}`;
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(url, { headers: { 'X-Telegram-Init-Data': signedInitData(chatId) } });
    assert.equal(response.status, 200);
    const data = await response.json() as any;
    assert.equal(data.lineName, '5A Integración');
    assert.equal(data.buses[0].interno, interno);
    assert.equal(data.userLocation.lat, -24.76);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('revocar acceso cancela seguimientos y bloquea el mapa inmediatamente', async () => {
  const watch = await tracking.startBusWatch(chatId, codLinea, interno);
  assert.equal(watch.success, true);
  await access.revokeUser('9999990001', chatId);
  assert.equal(await prisma.busWatch.count({ where: { telegramChatId: chatId, status: 'ACTIVE' } }), 0);
  assert.equal(await access.isAuthorized(chatId), false);
});
