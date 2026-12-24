import './require-safe-test-database.js';
import { getFreshPendingDestination, recommendForDestination } from '../services/destinationRecommendationService.js';
import { resolveDestination, getSearchKeywords } from '../services/destinationResolver.js';
import { formatDestinationResponse } from '../bot/formatters/destinationFormatter.js';
import { getOrCreateUserConfig, loadRouteCache, updateUserConfig } from '../storage/index.js';
import prisma from '../storage/prisma.js';
import { getSearchTokens } from '../utils/normalizer.js';

const TEST_CHAT_ID = 'test_destination_chat_id';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

async function runCase(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`OK - ${name}`);
  } catch (error) {
    console.error(`FAIL - ${name}`);
    throw error;
  }
}

async function getRealStopFixture() {
  const stops = await prisma.parada.findMany({
    where: {
      descripcionParada: { not: '*' }
    },
    orderBy: [{ codLinea: 'asc' }, { orden: 'asc' }]
  });

  for (const target of stops) {
    const tokens = getSearchTokens(target.descripcionParada);
    const origin = stops.find(stop =>
      stop.codLinea === target.codLinea &&
      stop.orden < target.orden &&
      stop.codigoParada !== target.codigoParada &&
      stop.descripcionParada !== '*'
    );

    if (tokens.length >= 2 && origin) {
      const line = await prisma.linea.findUnique({ where: { codLinea: target.codLinea } });
      return { target, origin, line, tokens };
    }
  }

  throw new Error('No encontré una parada real útil para probar destinos.');
}

async function configureChatForFixture(fixture: Awaited<ReturnType<typeof getRealStopFixture>>) {
  await getOrCreateUserConfig(TEST_CHAT_ID);
  await updateUserConfig(TEST_CHAT_ID, {
    selectedLineCodesJson: JSON.stringify([fixture.target.codLinea]),
    selectedStopsJson: JSON.stringify({ [fixture.target.codLinea]: fixture.origin.codigoParada }),
    temporaryStopsJson: '{}',
    currentLocationLat: null,
    currentLocationLng: null,
    currentLocationUpdatedAt: null,
    pendingDestinationQuery: null,
    pendingDestinationUpdatedAt: null,
    walkingTimeMinutes: 5,
    safetyMarginMinutes: 2
  });
}

async function runTests() {
  console.log('--- Iniciando pruebas de Destino ---');
  await loadRouteCache();
  const fixture = await getRealStopFixture();
  await configureChatForFixture(fixture);

  const naturalQuery = `quiero ir cerca de ${fixture.tokens.slice(0, 2).join(' ')}`;
  const exactQuery = fixture.target.descripcionParada;

  await runCase('alias de destino conserva palabra clave útil', async () => {
    const keywords = getSearchKeywords('quiero ir a la terminal');
    assert(keywords.includes('terminal'), 'Esperaba que "terminal" quedara como palabra clave.');
  });

  await runCase('resolver acepta frase natural y parada real', async () => {
    const candidates = await resolveDestination(naturalQuery, [fixture.target.codLinea]);
    assert(candidates.length > 0, `Esperaba candidatos para "${naturalQuery}".`);
    assert(
      candidates.some(candidate => candidate.codigoParada === fixture.target.codigoParada),
      `Esperaba encontrar la parada real ${fixture.target.codigoParada}.`
    );
  });

  await runCase('recomienda destino claro con origen conocido', async () => {
    const result = await recommendForDestination({
      telegramChatId: TEST_CHAT_ID,
      destinationQuery: exactQuery,
      decisionsOverride: [{
        codLinea: fixture.target.codLinea,
        descripcionLinea: fixture.line?.descripcion,
        originType: 'current_location',
        status: 'wait_home',
        message: 'Todavía no salgas.',
        etaMinutes: 15,
        walkingTimeMinutes: 5,
        safetyMarginMinutes: 2,
        recommendedLeaveInMinutes: 8,
        estimatedWaitAtStopMinutes: 2,
        riskLevel: 'low'
      }]
    });

    assert(result.status === 'recommended', `Esperaba recommended, recibí ${result.status}.`);
    assert(result.recommendedLine?.codLinea === fixture.target.codLinea, 'Esperaba recomendar la línea configurada.');
    assert(result.recommendedStop?.codigoParada === fixture.target.codigoParada, 'Esperaba recomendar la parada destino real.');
    assert(result.originType === 'current_location', 'Esperaba conservar origen de ubicación actual.');

    const formatted = formatDestinationResponse(result);
    assert(formatted[0].text.includes('ubicación actual'), 'Esperaba que el texto indique ubicación actual.');
    assert(Boolean(formatted[0].buttons), 'Esperaba botones de mapa para destino recomendado.');
  });

  await runCase('si falta origen pide ubicación actual o parada', async () => {
    const result = await recommendForDestination({
      telegramChatId: TEST_CHAT_ID,
      destinationQuery: exactQuery,
      decisionsOverride: [{
        codLinea: fixture.target.codLinea,
        descripcionLinea: fixture.line?.descripcion,
        status: 'missing_config',
        message: 'Falta configurar la parada.'
      }]
    });

    assert(result.status === 'missing_user_config', `Esperaba missing_user_config, recibí ${result.status}.`);
    assert(result.message.toLowerCase().includes('ubicación actual'), 'Esperaba pedido explícito de ubicación actual.');
    const pending = await getFreshPendingDestination(TEST_CHAT_ID);
    assert(pending === exactQuery, `Esperaba guardar destino pendiente "${exactQuery}", recibí "${pending}".`);
  });

  await runCase('recomendación exitosa limpia destino pendiente', async () => {
    const result = await recommendForDestination({
      telegramChatId: TEST_CHAT_ID,
      destinationQuery: exactQuery,
      decisionsOverride: [{
        codLinea: fixture.target.codLinea,
        descripcionLinea: fixture.line?.descripcion,
        originType: 'current_location',
        status: 'wait_home',
        message: 'Todavía no salgas.',
        etaMinutes: 15,
        walkingTimeMinutes: 5,
        safetyMarginMinutes: 2,
        recommendedLeaveInMinutes: 8,
        estimatedWaitAtStopMinutes: 2,
        riskLevel: 'low'
      }]
    });

    assert(result.status === 'recommended', `Esperaba recommended, recibí ${result.status}.`);
    const pending = await getFreshPendingDestination(TEST_CHAT_ID);
    assert(pending === null, `Esperaba limpiar destino pendiente, recibí "${pending}".`);
  });

  await runCase('destino inexistente no se inventa', async () => {
    const result = await recommendForDestination({
      telegramChatId: TEST_CHAT_ID,
      destinationQuery: 'zzzxqwp destino imposible',
      decisionsOverride: []
    });
    assert(result.status === 'destination_not_found', `Esperaba destination_not_found, recibí ${result.status}.`);
  });

  await runCase('sin líneas configuradas pide configuración', async () => {
    const chatIdEmpty = 'empty_lines_chat';
    await getOrCreateUserConfig(chatIdEmpty);
    await updateUserConfig(chatIdEmpty, { selectedLineCodesJson: '[]' });
    const result = await recommendForDestination({
      telegramChatId: chatIdEmpty,
      destinationQuery: exactQuery,
      decisionsOverride: []
    });
    assert(result.status === 'missing_user_config', `Esperaba missing_user_config, recibí ${result.status}.`);
  });

  console.log('--- Pruebas de Destino finalizadas ---');
}

runTests()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
