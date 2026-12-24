import './require-safe-test-database.js';
import { executeAssistantTool } from '../bot/assistant-tools.js';
import prisma from '../storage/prisma.js';
import { getEffectiveStopForLine } from '../services/nowService.js';
import { getSearchTokens, normalizeText } from '../utils/normalizer.js';
import { detectAlertPreferenceIntent } from '../bot/intent-rules.js';
import { startsWithCommand } from '../bot/command-routing.js';
import { isUsableAutoStopDistance, MAX_AUTO_STOP_DISTANCE_METERS } from '../bot/location-utils.js';
import { loadConfig } from '../config/index.js';

const TEST_CHAT_ID = 'TEST_ASSISTANT_TOOLS_1001';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

async function cleanup() {
  await prisma.userConfig.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
}

async function runTests() {
  console.log('--- Iniciando pruebas de herramientas del asistente ---');
  await cleanup();

  const lineSearch = await executeAssistantTool(TEST_CHAT_ID, 'buscarLineas', { query: 'católica' });
  const lineResults = lineSearch.result.results ?? [];
  assert(lineResults.length > 0, 'buscarLineas debería encontrar resultados con acento/minúscula.');
  console.log('Test 1 - buscarLineas tolerante:', 'OK');

  const selectLine = await executeAssistantTool(TEST_CHAT_ID, 'seleccionarLinea', { codLinea: 'catolica' });
  assert(selectLine.result.success === true, `seleccionarLinea debería seleccionar una línea clara. Respuesta: ${JSON.stringify(selectLine.result)}`);
  const codLinea = selectLine.result.codLinea as string;
  console.log('Test 2 - seleccionarLinea por nombre humano:', 'OK');

  const stop = await prisma.parada.findFirst({ where: { codLinea }, orderBy: { orden: 'asc' } });
  assert(stop, `La línea ${codLinea} debería tener paradas cargadas.`);

  const normalizedStop = normalizeText(stop!.descripcionParada);
  const stopTokens = getSearchTokens(normalizedStop);
  const queryToken = stopTokens.slice(0, 2).join(' y ') || stop!.codigoParada;
  const stopSearch = await executeAssistantTool(TEST_CHAT_ID, 'buscarParadas', { query: queryToken });
  const stopResults = stopSearch.result.results ?? [];
  assert(
    stopResults.some((result: any) => result.codLinea === codLinea && result.codParada === stop!.codigoParada),
    `buscarParadas debería buscar dentro de la línea configurada. Respuesta: ${JSON.stringify(stopSearch.result)}`
  );
  console.log('Test 3 - buscarParadas sin codLinea explícito:', 'OK');

  const setStop = await executeAssistantTool(TEST_CHAT_ID, 'setParada', { codParada: stop!.codigoParada });
  assert(setStop.result.success === true, `setParada debería configurar la parada. Respuesta: ${JSON.stringify(setStop.result)}`);

  const stateAfterStop = await prisma.userConfig.findUnique({ where: { telegramChatId: TEST_CHAT_ID } });
  const selectedStops = JSON.parse(stateAfterStop!.selectedStopsJson);
  assert(!Object.prototype.hasOwnProperty.call(selectedStops, 'undefined'), 'selectedStopsJson no debe guardar clave undefined.');
  assert(selectedStops[codLinea] === stop!.codigoParada, 'selectedStopsJson debería guardar la parada bajo el codLinea correcto.');
  console.log('Test 4 - setParada no escribe claves inválidas:', 'OK');

  const estado = await executeAssistantTool(TEST_CHAT_ID, 'getEstado', {});
  assert(
    estado.result.configuredLines?.some((line: any) => line.codLinea === codLinea && line.descripcionParada),
    `getEstado debería devolver líneas configuradas legibles. Respuesta: ${JSON.stringify(estado.result)}`
  );
  console.log('Test 4b - getEstado devuelve resumen legible:', 'OK');

  const invalidTime = await executeAssistantTool(TEST_CHAT_ID, 'setHorario', { horario: '25:99' });
  assert(invalidTime.result.error === 'INVALID_TIME_FORMAT', 'setHorario debería rechazar horarios inválidos.');
  console.log('Test 5 - setHorario rechaza inválidos:', 'OK');

  const validTime = await executeAssistantTool(TEST_CHAT_ID, 'setHorario', { horario: '07:30' });
  assert(validTime.result.success === true, 'setHorario debería aceptar HH:mm válido.');
  console.log('Test 6 - setHorario acepta válido:', 'OK');

  const pause = await executeAssistantTool(TEST_CHAT_ID, 'pausarAlertas', {});
  assert(pause.result.alertsPaused === true, 'pausarAlertas debería dejar alertsPaused en true.');
  await executeAssistantTool(TEST_CHAT_ID, 'setParada', { codParada: stop!.codigoParada });
  const pausedState = await prisma.userConfig.findUnique({ where: { telegramChatId: TEST_CHAT_ID } });
  assert(pausedState!.alertsPaused === true, 'Configurar parada no debe reactivar alertas pausadas.');
  console.log('Test 7 - pausa no se revierte al configurar:', 'OK');

  const resume = await executeAssistantTool(TEST_CHAT_ID, 'reanudarAlertas', {});
  assert(resume.result.alertsPaused === false, 'reanudarAlertas debería dejar alertsPaused en false.');
  console.log('Test 8 - reanudarAlertas:', 'OK');

  const effectiveTemporary = getEffectiveStopForLine({
    selectedStopsJson: JSON.stringify({ [codLinea]: 'habitual' }),
    temporaryStopsJson: JSON.stringify({ [codLinea]: 'temporal' }),
    currentLocationUpdatedAt: new Date()
  }, codLinea);
  assert(effectiveTemporary.codParada === 'temporal' && effectiveTemporary.originType === 'current_location', 'Debe priorizar origen temporal fresco.');
  const effectiveConfigured = getEffectiveStopForLine({
    selectedStopsJson: JSON.stringify({ [codLinea]: 'habitual' }),
    temporaryStopsJson: JSON.stringify({ [codLinea]: 'temporal' }),
    currentLocationUpdatedAt: new Date(Date.now() - 3 * 60 * 60 * 1000)
  }, codLinea);
  assert(effectiveConfigured.codParada === 'habitual' && effectiveConfigured.originType === 'configured_stop', 'Debe volver a parada habitual cuando vence la ubicación temporal.');

  const effectiveFreshMissing = getEffectiveStopForLine({
    selectedStopsJson: JSON.stringify({ [codLinea]: 'habitual' }),
    temporaryStopsJson: JSON.stringify({}),
    currentLocationUpdatedAt: new Date()
  }, codLinea);
  assert(!effectiveFreshMissing.codParada && effectiveFreshMissing.originType === 'current_location', 'Con ubicación fresca no debe caer a la parada habitual si no hay parada cercana válida.');
  console.log('Test 9 - origen temporal con vencimiento:', 'OK');

  assert(normalizeText('Av.Figueroa') === 'av figueroa', 'El normalizador debe separar abreviaturas pegadas por puntuación.');
  assert(
    detectAlertPreferenceIntent('ya no quiero recibir más notidicaciones') === 'pause_alerts',
    'Debe detectar pausa aunque el usuario escriba notidicaciones.'
  );
  assert(
    detectAlertPreferenceIntent('no quiero esperar') === null,
    'No debe confundir "no quiero esperar" con pausar notificaciones.'
  );
  assert(
    detectAlertPreferenceIntent('avisame de nuevo') === 'resume_alerts',
    'Debe detectar reanudación de avisos.'
  );
  console.log('Test 10 - reglas determinísticas de avisos:', 'OK');

  assert(startsWithCommand('/mistarjetas', '/misTarjetas'), 'Debe detectar comandos aunque cambie mayúsculas/minúsculas.');
  assert(startsWithCommand('/guardarTarjeta 12345678 Casa', '/guardartarjeta'), 'Debe preservar compatibilidad con comando escrito en minúsculas.');
  assert(!startsWithCommand('/saldohelp', '/saldo'), 'No debe confundir comandos con prefijo parecido.');
  console.log('Test 11 - ruteo robusto de comandos:', 'OK');

  assert(isUsableAutoStopDistance(0), 'Debe aceptar una parada en la misma ubicación.');
  assert(isUsableAutoStopDistance(MAX_AUTO_STOP_DISTANCE_METERS), 'Debe aceptar una parada justo en el límite.');
  assert(!isUsableAutoStopDistance(MAX_AUTO_STOP_DISTANCE_METERS + 1), 'Debe rechazar paradas demasiado lejanas.');
  console.log('Test 12 - umbral de ubicación cercana:', 'OK');

  const previousPoll = process.env.DEFAULT_POLL_INTERVAL_SECONDS;
  const previousConcurrent = process.env.MAX_CONCURRENT_REQUESTS;
  process.env.DEFAULT_POLL_INTERVAL_SECONDS = '0';
  process.env.MAX_CONCURRENT_REQUESTS = 'no-numero';
  const safeConfig = loadConfig();
  assert(safeConfig.defaultPollIntervalSeconds === 30, 'Debe usar default seguro si DEFAULT_POLL_INTERVAL_SECONDS es inválido.');
  assert(safeConfig.maxConcurrentRequests === 3, 'Debe usar default seguro si MAX_CONCURRENT_REQUESTS es inválido.');
  if (previousPoll === undefined) delete process.env.DEFAULT_POLL_INTERVAL_SECONDS;
  else process.env.DEFAULT_POLL_INTERVAL_SECONDS = previousPoll;
  if (previousConcurrent === undefined) delete process.env.MAX_CONCURRENT_REQUESTS;
  else process.env.MAX_CONCURRENT_REQUESTS = previousConcurrent;
  console.log('Test 13 - configuración con defaults seguros:', 'OK');

  await cleanup();
  console.log('--- Pruebas de herramientas finalizadas ---');
}

runTests()
  .catch(async error => {
    console.error(error);
    await cleanup();
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
