import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { assertSafeTestDatabaseUrl } from '../../security/test-database.js';

const testUrl = assertSafeTestDatabaseUrl();
process.env.DATABASE_URL = testUrl;
process.env.TELEGRAM_OWNER_CHAT_ID = '9999990001';
process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 11).toString('base64');

let prisma: (typeof import('../../storage/prisma.js'))['prisma'];
let access: typeof import('../../security/access-service.js');
let cards: typeof import('../../storage/saetaCards.js');
let actions: typeof import('../../security/pending-actions.js');
let deliveries: typeof import('../../storage/alert-delivery.js');
let executor: typeof import('../../bot/ai-core/tool-executor.js');
let mainModule: typeof import('../../main.js');
let botModule: typeof import('../../bot/bot.js');
let sensitiveMigration: typeof import('../../scripts/migrate-sensitive-data.js');

const prefix = `integration-${Date.now()}`;
const userChatId = `${prefix}-user`;

before(async () => {
  ({ prisma } = await import('../../storage/prisma.js'));
  access = await import('../../security/access-service.js');
  cards = await import('../../storage/saetaCards.js');
  actions = await import('../../security/pending-actions.js');
  deliveries = await import('../../storage/alert-delivery.js');
  executor = await import('../../bot/ai-core/tool-executor.js');
  mainModule = await import('../../main.js');
  botModule = await import('../../bot/bot.js');
  sensitiveMigration = await import('../../scripts/migrate-sensitive-data.js');
  await access.ensureOwner();
});

after(async () => {
  await prisma.pendingAction.deleteMany({ where: { OR: [{ telegramChatId: { startsWith: prefix } }, { requestedByChatId: { startsWith: prefix } }, { telegramChatId: '9999990001' }] } });
  await prisma.pendingSaldoQuery.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.saldoQueryLog.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.toolExecution.deleteMany({ where: { OR: [{ telegramChatId: { startsWith: prefix } }, { turnId: { startsWith: prefix } }] } });
  await prisma.alertDelivery.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.alertState.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.conversationSession.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.saetaCard.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.userConfig.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.authorizedUser.deleteMany({ where: { telegramChatId: { startsWith: prefix } } });
  await prisma.parada.deleteMany({ where: { codLinea: { startsWith: prefix } } });
  await prisma.linea.deleteMany({ where: { codLinea: { startsWith: prefix } } });
  await prisma.authorizedUser.deleteMany({ where: { telegramChatId: '9999990001' } });
  await prisma.$disconnect();
});

test('solicitud, aprobación y revocación son fail-closed', async () => {
  const request = await access.requestAccess({ chatId: userChatId, username: 'integration_user' });
  assert.equal(request.authorized, false);
  assert.equal(request.user.status, 'PENDING');
  await assert.rejects(() => access.approveUser(userChatId, userChatId), /OWNER_REQUIRED/);
  const approved = await access.approveUser('9999990001', userChatId);
  assert.equal(approved.status, 'ACTIVE');
  const revoked = await access.revokeUser('9999990001', userChatId);
  assert.equal(revoked.status, 'SCHEDULED_FOR_DELETION');
  assert.ok(revoked.deleteAfter);
});

test('las tarjetas se guardan cifradas y se consultan por HMAC', async () => {
  const chatId = `${prefix}-cards`;
  const number = '1234567890123456';
  await cards.saveSaetaCard({ telegramChatId: chatId, numeroTarjeta: number, alias: 'Prueba' });
  const raw = await prisma.saetaCard.findFirstOrThrow({ where: { telegramChatId: chatId } });
  assert.notEqual(raw.numeroTarjeta, number);
  assert.match(raw.numeroTarjeta, /^enc-v1\./);
  assert.equal(raw.numeroLast4, '3456');
  assert.equal((await cards.getSaetaCard({ telegramChatId: chatId, numeroTarjeta: number }))?.numeroTarjeta, number);
});

test('la migración sensible detecta y cifra datos heredados', async () => {
  const chatId = `${prefix}-legacy-sensitive`;
  const card = await prisma.saetaCard.create({
    data: { telegramChatId: chatId, numeroTarjeta: '9988776655443322', alias: 'Legacy' }
  });
  const pending = await prisma.pendingSaldoQuery.create({
    data: {
      telegramChatId: chatId,
      numeroTarjeta: '9988776655443322',
      sessionCookie: 'legacy-cookie',
      expiresAt: new Date(Date.now() + 60_000)
    }
  });
  const check = await sensitiveMigration.migrateSensitiveData({ apply: false });
  assert.ok(check.cardsToMigrate >= 1);
  assert.ok(check.cookiesToMigrate >= 1);
  assert.ok(check.pendingCardNumbersToMigrate >= 1);
  await sensitiveMigration.migrateSensitiveData({ apply: true });
  const [rawCard, rawPending] = await Promise.all([
    prisma.saetaCard.findUniqueOrThrow({ where: { id: card.id } }),
    prisma.pendingSaldoQuery.findUniqueOrThrow({ where: { id: pending.id } })
  ]);
  assert.match(rawCard.numeroTarjeta, /^enc-v1\./);
  assert.match(rawPending.numeroTarjeta, /^enc-v1\./);
  assert.match(rawPending.sessionCookie, /^enc-v1\./);
});

test('una confirmación vence y solo puede reclamarse una vez', async () => {
  const chatId = `${prefix}-action`;
  const action = await actions.createPendingAction({
    telegramChatId: chatId,
    requestedByChatId: chatId,
    actionType: 'test',
    payload: { value: 1 }
  });
  assert.equal((await actions.readPendingAction(action.id))?.payload.value, 1);
  await actions.claimPendingAction(action.id, chatId);
  await assert.rejects(() => actions.claimPendingAction(action.id, chatId), /ALREADY_RESOLVED/);

  const expired = await actions.createPendingAction({
    telegramChatId: chatId,
    requestedByChatId: chatId,
    actionType: 'test',
    payload: {},
    ttlMinutes: -1
  });
  await assert.rejects(() => actions.claimPendingAction(expired.id, chatId), /EXPIRED/);
});

test('un envío fallido se puede reintentar sin duplicar uno enviado', async () => {
  const input = {
    idempotencyKey: `${prefix}-delivery`,
    telegramChatId: `${prefix}-delivery-user`,
    codLinea: 'L1',
    interno: 'B1'
  };
  const first = await deliveries.beginAlertDelivery(input);
  assert.ok(first);
  await deliveries.markAlertDeliveryFailed(first.id, new Error('telegram unavailable'));
  const retry = await deliveries.beginAlertDelivery(input);
  assert.equal(retry?.id, first.id);
  await deliveries.markAlertDeliverySent(first.id);
  assert.equal(await deliveries.beginAlertDelivery(input), null);
});

test('el ledger impide repetir una mutación idéntica del mismo turno', async () => {
  const chatId = `${prefix}-ledger`;
  await prisma.userConfig.create({ data: { telegramChatId: chatId } });
  const call = { id: 'call-1', name: 'setCaminata', args: { minutos: 12 } };
  const first = await executor.executeToolCall({ chatId, role: 'USER', turnId: 'turn-1', call, userText: 'Camino 12 minutos' });
  const second = await executor.executeToolCall({ chatId, role: 'USER', turnId: 'turn-1', call, userText: 'Camino 12 minutos' });
  assert.equal(first.result.success, true);
  assert.deepEqual(second, first);
  assert.equal(await prisma.toolExecution.count({ where: { telegramChatId: chatId } }), 1);
});

test('sí confirma una línea o parada solo si la IA presentó esa opción exacta', async () => {
  const chatId = `${prefix}-conversational-confirmation`;
  const codLinea = `${prefix}-line`;
  const codParada = `${prefix}-stop`;
  await prisma.linea.create({ data: { codLinea, descripcion: '7A integración' } });
  await prisma.parada.create({
    data: { codLinea, codigoParada: codParada, descripcionParada: 'Parada integración', lat: -24.78, lng: -65.41, orden: 1 }
  });
  await prisma.userConfig.create({ data: { telegramChatId: chatId } });

  const withoutContext = await executor.executeToolCall({
    chatId,
    role: 'USER',
    turnId: 'line-no-context',
    call: { id: 'line-0', name: 'seleccionarLinea', args: { codLinea } },
    userText: 'sí'
  });
  assert.equal(withoutContext.result.error, 'LINE_SELECTION_NEEDS_CONFIRMATION');

  const selected = await executor.executeToolCall({
    chatId,
    role: 'USER',
    turnId: 'line-with-context',
    call: { id: 'line-1', name: 'seleccionarLinea', args: { codLinea } },
    userText: 'sí',
    turnContext: {
      priorMessages: [{ role: 'assistant', text: `Encontré la línea 7A integración (${codLinea}). ¿Querés que seleccione esa línea?` }]
    }
  });
  assert.equal(selected.result.success, true);

  const selectedStop = await executor.executeToolCall({
    chatId,
    role: 'USER',
    turnId: 'stop-with-context',
    call: { id: 'stop-1', name: 'setParada', args: { codLinea, codParada } },
    userText: 'confirmo',
    turnContext: {
      priorMessages: [{ role: 'assistant', text: `Encontré la parada Parada integración (${codParada}). ¿Querés configurar esa parada?` }]
    }
  });
  assert.equal(selectedStop.result.success, true);
});

test('el ledger tampoco duplica propuestas destructivas', async () => {
  const chatId = `${prefix}-destructive-ledger`;
  await prisma.userConfig.create({ data: { telegramChatId: chatId } });
  const call = { id: 'delete-1', name: 'eliminarMisDatos', args: {} };
  const first = await executor.executeToolCall({ chatId, role: 'USER', turnId: 'delete-turn', call, userText: 'Quiero eliminar todos mis datos' });
  const second = await executor.executeToolCall({ chatId, role: 'USER', turnId: 'delete-turn', call, userText: 'Quiero eliminar todos mis datos' });
  assert.equal(first.result.confirmationRequired, true);
  assert.deepEqual(second, first);
  assert.equal(await prisma.pendingAction.count({ where: { telegramChatId: chatId } }), 1);
});

test('la herramienta de ubicación exige metadatos verificados por Telegram', async () => {
  const chatId = `${prefix}-location-policy`;
  await prisma.userConfig.create({ data: { telegramChatId: chatId } });
  const call = { id: 'location-1', name: 'aplicarUbicacionActual', args: { lat: -24.78, lng: -65.41 } };
  const rejected = await executor.executeToolCall({
    chatId,
    role: 'USER',
    turnId: 'location-turn',
    call,
    userText: 'Mis coordenadas son -24.78, -65.41'
  });
  assert.equal(rejected.result.error, 'LOCATION_NOT_VERIFIED');
  assert.equal(await prisma.toolExecution.count({ where: { telegramChatId: chatId } }), 0);
});

test('/ready exige todas las dependencias y una base accesible', async () => {
  const state: import('../../main.js').ApplicationRuntimeState = {
    startedAt: new Date().toISOString(),
    configValid: true,
    configErrors: [],
    catalog: {
      enabled: true,
      attempted: false,
      syncedLineas: false,
      syncedParadas: false,
      lineasCount: 1,
      paradasCount: 1,
      nodosCount: 2
    },
    routeCache: { lineas: 1, nodos: 2 },
    botReady: true,
    schedulerReady: true,
    startupError: null
  };
  const server = mainModule.createApplicationServer(state);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/ready`)).status, 200);
    state.schedulerReady = false;
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/ready`)).status, 503);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('Telegram cubre solicitud, aprobación, revocación, bloqueo y rechazo', async () => {
  class FakeBot {
    handlers = new Map<string, Array<(payload: any) => Promise<void> | void>>();
    sent: Array<{ chatId: string; text: string; options?: any }> = [];
    answered: any[] = [];
    on(event: string, handler: (payload: any) => Promise<void> | void) {
      const list = this.handlers.get(event) ?? [];
      list.push(handler);
      this.handlers.set(event, list);
      return this;
    }
    async emit(event: string, payload: any) {
      for (const handler of this.handlers.get(event) ?? []) await handler(payload);
    }
    async sendMessage(chatId: string | number, text: string, options?: any) {
      this.sent.push({ chatId: String(chatId), text, options });
      return { message_id: this.sent.length } as any;
    }
    async answerCallbackQuery(id: string, options?: any) { this.answered.push({ id, options }); }
    async sendChatAction() {}
    async stopPolling() {}
  }

  process.env.TELEGRAM_BOT_TOKEN = 'fake-transport-token';
  process.env.GEMINI_API_KEY = 'fake-gemini-key';
  process.env.NVIDIA_API_KEY = 'fake-nvidia-key';
  process.env.AI_PRIMARY_PROVIDER = 'gemini';
  process.env.AI_FALLBACK_PROVIDER = 'nvidia';
  const fake = new FakeBot();
  await botModule.startBot({ createBot: () => fake as any });

  const target = `${prefix}-transport`;
  await fake.emit('message', {
    chat: { id: target },
    from: { id: target, first_name: 'Usuario', username: 'transport_user' },
    text: 'Hola',
    message_id: 1
  });
  const ownerNotice = fake.sent.find(message => message.chatId === '9999990001' && message.options?.reply_markup);
  assert.ok(ownerNotice);
  assert.equal(ownerNotice.options.parse_mode, 'HTML');
  assert.match(ownerNotice.options.reply_markup.inline_keyboard[0][0].callback_data, /^ACCESS_APPROVE:/);
  const pendingNotice = fake.sent.find(message => message.chatId === target && message.text.includes('Acceso pendiente'));
  assert.equal(pendingNotice?.options?.parse_mode, 'HTML');

  await fake.emit('callback_query', {
    id: 'callback-1',
    from: { id: '9999990001' },
    data: `ACCESS_APPROVE:${target}`
  });
  assert.equal((await access.getAccessUser(target))?.status, 'ACTIVE');
  assert.ok(fake.sent.some(message => message.chatId === target && message.text.includes('autorizado')));
  assert.ok(fake.sent.some(message => message.chatId === target && message.text.includes('autorizado') && message.options?.parse_mode === 'HTML'));

  const revokeProposal = await executor.executeToolCall({
    chatId: '9999990001',
    role: 'OWNER',
    turnId: `${prefix}-transport-revoke`,
    call: { id: 'revoke-1', name: 'revocarUsuario', args: { usuario: target } },
    userText: `Revocá el acceso de ${target}`
  });
  assert.equal(revokeProposal.result.confirmationRequired, true);
  assert.match(revokeProposal.richResponse?.[0]?.buttons?.[0]?.[0]?.callback_data ?? '', /^AI_CONFIRM:/);
  const pendingActionId = String(revokeProposal.result.pendingActionId);

  await fake.emit('callback_query', {
    id: 'callback-revoke',
    from: { id: '9999990001' },
    data: `AI_CONFIRM:${pendingActionId}`
  });
  assert.equal((await access.getAccessUser(target))?.status, 'SCHEDULED_FOR_DELETION');

  await prisma.authorizedUser.update({
    where: { telegramChatId: target },
    data: { lastRequestNotifiedAt: new Date(0) }
  });
  await fake.emit('message', {
    chat: { id: target },
    from: { id: target, first_name: 'Usuario', username: 'transport_user' },
    text: 'Hola después de revocación',
    message_id: 2
  });
  assert.equal((await access.getAccessUser(target))?.status, 'PENDING');
  assert.ok(fake.sent.some(message => message.chatId === target && message.text.includes('pendiente')));

  await fake.emit('callback_query', {
    id: 'callback-reject',
    from: { id: '9999990001' },
    data: `ACCESS_REJECT:${target}`
  });
  assert.equal((await access.getAccessUser(target))?.status, 'REVOKED');
  assert.ok(fake.sent.some(message => message.chatId === target && message.text.includes('rechazada')));
});
