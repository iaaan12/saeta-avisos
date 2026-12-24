import './require-safe-test-database.js';
import { executeAssistantTool } from '../bot/assistant-tools.js';
import { detectAlertPreferenceIntent } from '../bot/intent-rules.js';
import { startsWithCommand } from '../bot/command-routing.js';
import { getEffectiveStopForLine } from '../services/nowService.js';
import { recommendForDestination } from '../services/destinationRecommendationService.js';
import { normalizeText, scoreSearchMatch } from '../utils/normalizer.js';
import prisma from '../storage/prisma.js';

const TEST_CHAT_ID = 'TEST_ADVERSARIAL_FLOWS_1001';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

async function cleanup() {
  await prisma.pendingSaldoQuery.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
  await prisma.saldoQueryLog.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
  await prisma.saetaCard.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
  await prisma.alertState.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
  await prisma.userConfig.deleteMany({ where: { telegramChatId: TEST_CHAT_ID } });
}

async function runTests() {
  console.log('--- Iniciando pruebas adversariales de flujo ---');
  await cleanup();

  assert(detectAlertPreferenceIntent('ya no quiero recibir mas notidicaciones') === 'pause_alerts', 'Debe pausar aunque haya typo en notificaciones.');
  assert(detectAlertPreferenceIntent('no quiero esperar') === null, 'No debe confundir No Esperar con pausar avisos.');
  assert(detectAlertPreferenceIntent('avisame de nuevo') === 'resume_alerts', 'Debe reanudar avisos en lenguaje natural.');
  console.log('OK - intenciones naturales de avisos');

  assert(startsWithCommand('/GuardarTarjeta 90000001 facu', '/guardartarjeta'), 'Comando debe ignorar mayúsculas/minúsculas.');
  assert(!startsWithCommand('/saldohelp', '/saldo'), 'Comando no debe matchear prefijos parecidos.');
  console.log('OK - ruteo de comandos');

  assert(normalizeText('Av.Figueroa y B° Huaico') === 'av figueroa y b huaico', 'Normalizador debe separar puntuación.');
  assert(scoreSearchMatch('Avenida Figueroa', 'av figeroa') > 0, 'Búsqueda debe tolerar abreviaturas y typo leve.');
  console.log('OK - normalización y scoring');

  const lineSearch = await executeAssistantTool(TEST_CHAT_ID, 'buscarLineas', { query: 'catolica' });
  assert(lineSearch.result.results?.length > 0, 'Debe encontrar línea por nombre humano.');

  const selected = await executeAssistantTool(TEST_CHAT_ID, 'seleccionarLinea', { codLinea: 'catolica' });
  assert(selected.result.success === true, `Debe seleccionar una línea clara. Respuesta: ${JSON.stringify(selected.result)}`);
  const codLinea = selected.result.codLinea as string;
  console.log(`OK - selección tolerante de línea (${codLinea})`);

  const firstStop = await prisma.parada.findFirst({ where: { codLinea }, orderBy: { orden: 'asc' } });
  assert(firstStop, `La línea ${codLinea} debe tener paradas.`);

  const stopQuery = firstStop!.descripcionParada.split(/\s+/).slice(0, 2).join('.');
  const stopSearch = await executeAssistantTool(TEST_CHAT_ID, 'buscarParadas', { query: stopQuery });
  assert(
    stopSearch.result.results?.some((stop: any) => stop.codParada === firstStop!.codigoParada),
    `Debe encontrar parada con query imperfecta. Query=${stopQuery} Respuesta=${JSON.stringify(stopSearch.result)}`
  );

  const setStop = await executeAssistantTool(TEST_CHAT_ID, 'setParada', { codParada: firstStop!.codigoParada });
  assert(setStop.result.success === true, `Debe configurar parada sin codLinea explícito. Respuesta: ${JSON.stringify(setStop.result)}`);

  const paused = await executeAssistantTool(TEST_CHAT_ID, 'pausarAlertas', {});
  assert(paused.result.alertsPaused === true, 'Debe pausar alertas.');
  await executeAssistantTool(TEST_CHAT_ID, 'setParada', { codParada: firstStop!.codigoParada });
  const stateAfterSetStop = await prisma.userConfig.findUniqueOrThrow({ where: { telegramChatId: TEST_CHAT_ID } });
  assert(stateAfterSetStop.alertsPaused === true, 'Configurar parada no debe reactivar alertas pausadas.');
  console.log('OK - parada sin línea explícita y pausa persistente');

  const effectiveFreshMissing = getEffectiveStopForLine({
    selectedStopsJson: JSON.stringify({ [codLinea]: firstStop!.codigoParada }),
    temporaryStopsJson: '{}',
    currentLocationUpdatedAt: new Date()
  }, codLinea);
  assert(!effectiveFreshMissing.codParada && effectiveFreshMissing.originType === 'current_location', 'Con ubicación fresca sin parada temporal no debe caer a parada habitual.');
  console.log('OK - origen temporal no cae a habitual incorrecta');

  const saveCard = await executeAssistantTool(TEST_CHAT_ID, 'guardarTarjetaNatural', { numero: '90000001', alias: 'facu' });
  assert(saveCard.result.success === true, 'Debe guardar tarjeta de prueba.');
  assert(!JSON.stringify(saveCard.result).includes('90000001'), 'No debe devolver número completo de tarjeta.');
  console.log('OK - tarjeta enmascarada');

  const impossibleDestination = await recommendForDestination({
    telegramChatId: TEST_CHAT_ID,
    destinationQuery: 'zzzz destino inexistente qqqq'
  });
  assert(impossibleDestination.status === 'destination_not_found', 'No debe inventar destinos inexistentes.');
  console.log('OK - no inventa destino inexistente');

  await cleanup();
  console.log('--- Pruebas adversariales finalizadas ---');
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
