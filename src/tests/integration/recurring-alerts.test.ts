import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { assertSafeTestDatabaseUrl } from '../../security/test-database.js';

process.env.DATABASE_URL = assertSafeTestDatabaseUrl();
process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 44).toString('base64');

const suffix = Date.now().toString(36);
const chatId = `recurring-alert-${suffix}`;
const codLinea = `recurring-line-${suffix}`;
const codParada = `recurring-stop-${suffix}`;
const cod6A = `recurring-6a-${suffix}`;
const cod6B = `recurring-6b-${suffix}`;
const stop6A = `recurring-6a-stop-${suffix}`;
const stop6B = `recurring-6b-stop-${suffix}`;

let prisma: (typeof import('../../storage/prisma.js'))['prisma'];
let tools: typeof import('../../bot/assistant-tools.js');
let recurring: typeof import('../../services/recurringAlertService.js');
let storage: typeof import('../../storage/index.js');
let policy: typeof import('../../bot/ai-core/tool-policy.js');

before(async () => {
  ({ prisma } = await import('../../storage/prisma.js'));
  tools = await import('../../bot/assistant-tools.js');
  recurring = await import('../../services/recurringAlertService.js');
  storage = await import('../../storage/index.js');
  policy = await import('../../bot/ai-core/tool-policy.js');
  await prisma.authorizedUser.create({ data: { telegramChatId: chatId, status: 'ACTIVE', approvedAt: new Date() } });
  await prisma.linea.createMany({
    data: [
      { codLinea, descripcion: 'Línea recurrente QA' },
      { codLinea: cod6A, descripcion: '6A' },
      { codLinea: cod6B, descripcion: '6A Troncal' }
    ]
  });
  await prisma.parada.createMany({
    data: [
      { codLinea, codigoParada: codParada, descripcionParada: 'Parada recurrente QA', lat: -24.78, lng: -65.42, orden: 1 },
      { codLinea: cod6A, codigoParada: stop6A, descripcionParada: 'Parada 6A QA', lat: -24.78, lng: -65.42, orden: 1 },
      { codLinea: cod6B, codigoParada: stop6B, descripcionParada: 'Parada 6B QA', lat: -24.78, lng: -65.42, orden: 1 }
    ]
  });
  await prisma.userConfig.create({ data: {
    telegramChatId: chatId,
    selectedLineCodesJson: JSON.stringify([codLinea]),
    selectedStopsJson: JSON.stringify({ [codLinea]: codParada }),
    recurringAlertsEnabled: false,
    alertsPaused: false
  } });
});

after(async () => {
  await prisma.userConfig.deleteMany({ where: { telegramChatId: chatId } });
  await prisma.authorizedUser.deleteMany({ where: { telegramChatId: chatId } });
  await prisma.parada.deleteMany({ where: { codLinea: { in: [codLinea, cod6A, cod6B] } } });
  await prisma.linea.deleteMany({ where: { codLinea: { in: [codLinea, cod6A, cod6B] } } });
  await prisma.$disconnect();
});

test('guardar contexto no incorpora al usuario al scheduler recurrente', async () => {
  assert.equal((await storage.getAllActiveUserConfigs()).some(user => user.telegramChatId === chatId), false);
  await tools.executeAssistantTool(chatId, 'setHorario', { horario: '08:15' });
  const state = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: chatId } });
  assert.equal(state.targetTime, '08:15');
  assert.equal(state.recurringAlertsEnabled, false);
});

test('la activación explícita habilita el gate y pausar lo vuelve a cerrar', async () => {
  const result = await recurring.activateRecurringAlerts(chatId, codLinea);
  assert.equal(result.success, true);
  let state = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: chatId } });
  assert.equal(state.recurringAlertsEnabled, true);
  assert.equal(state.alertsPaused, false);
  assert.equal((await storage.getAllActiveUserConfigs()).some(user => user.telegramChatId === chatId), true);

  await recurring.pauseRecurringAlerts(chatId);
  state = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: chatId } });
  assert.equal(state.recurringAlertsEnabled, false);
  assert.equal(state.alertsPaused, true);
  assert.equal((await storage.getAllActiveUserConfigs()).some(user => user.telegramChatId === chatId), false);
});

test('la política impide que la IA active alertas sin palabras explícitas', async () => {
  const blocked = await policy.validateToolPolicy(chatId, '¿Cuándo llega mi colectivo?', {
    id: 'blocked-alert', name: 'activarAlertasRecurrentes', args: { linea: codLinea }
  });
  assert.equal(blocked.allowed, false);

  const allowed = await policy.validateToolPolicy(chatId, 'Avisame cuando se acerque la 6A', {
    id: 'allowed-alert', name: 'activarAlertasRecurrentes', args: { linea: '6a' }
  });
  assert.equal(allowed.allowed, true);
});

test('el nombre humano exacto 6A gana sobre coincidencias parciales', async () => {
  await prisma.userConfig.update({
    where: { telegramChatId: chatId },
    data: {
      selectedLineCodesJson: JSON.stringify([codLinea, cod6A, cod6B]),
      selectedStopsJson: JSON.stringify({ [codLinea]: codParada, [cod6A]: stop6A, [cod6B]: stop6B }),
      temporaryStopsJson: '{}', currentLocationUpdatedAt: null,
      recurringAlertsEnabled: false, alertsPaused: true
    }
  });
  const result = await recurring.activateRecurringAlerts(chatId, '6a');
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.codLinea, cod6A);
  await recurring.pauseRecurringAlerts(chatId);
});

test('una activación sin parada queda pendiente y se completa al recibir ubicación', async () => {
  await prisma.userConfig.update({
    where: { telegramChatId: chatId },
    data: {
      selectedStopsJson: '{}', temporaryStopsJson: '{}', currentLocationUpdatedAt: null,
      recurringAlertsEnabled: false, alertsPaused: true
    }
  });
  const pending = await recurring.activateRecurringAlerts(chatId, codLinea);
  assert.equal(pending.success, false);
  assert.equal(pending.error, 'STOP_REQUIRED');
  let state = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: chatId } });
  assert.equal(state.pendingRecurringAlertLine, codLinea);
  assert.equal(state.recurringAlertsEnabled, false);

  await prisma.userConfig.update({
    where: { telegramChatId: chatId },
    data: {
      temporaryStopsJson: JSON.stringify({ [codLinea]: codParada }),
      currentLocationUpdatedAt: new Date()
    }
  });
  const resumed = await recurring.resumePendingRecurringAlerts(chatId);
  assert.equal(resumed?.success, true);
  state = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: chatId } });
  assert.equal(state.recurringAlertsEnabled, true);
  assert.equal(state.pendingRecurringAlertLine, null);
  await recurring.pauseRecurringAlerts(chatId);
});

test('otras preferencias persistentes también exigen texto explícito', async () => {
  const blocked = await policy.validateToolPolicy(chatId, '¿Cuándo llega el próximo?', {
    id: 'blocked-schedule', name: 'setHorario', args: { horario: '08:15' }
  });
  assert.equal(blocked.allowed, false);
  const allowed = await policy.validateToolPolicy(chatId, 'Configurá mi horario a las 08:15', {
    id: 'allowed-schedule', name: 'setHorario', args: { horario: '08:15' }
  });
  assert.equal(allowed.allowed, true);
});
