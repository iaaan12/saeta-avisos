import './require-safe-test-database.js';
import * as storage from '../storage/index.js';
import { getPlanB } from '../services/planBService.js';
import { handlePlanBCommand } from '../bot/commands.js';

const TEST_CHAT_ID = "TEST_PLANB_9999";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

async function setBaseConfig(lines = ["5A", "5B", "5C"]) {
  await storage.getOrCreateUserConfig(TEST_CHAT_ID);
  await storage.updateUserConfig(TEST_CHAT_ID, {
    selectedLineCodesJson: JSON.stringify(lines),
    selectedStopsJson: JSON.stringify({ "5A": "P1", "5B": "P2", "5C": "P3" }),
    walkingTimeMinutes: 5,
    safetyMarginMinutes: 2
  });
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

async function runTests() {
  console.log('--- Iniciando pruebas de Plan B ---');

  await runCase('principal tarde + alternativa para esperar en casa', async () => {
    await setBaseConfig(["5A", "5B"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', noBuses: true },
      { codLinea: '5B', codParada: 'P2', etaMinutes: 15, interno: '102' }
    ] as any);

    assert(result.hasPlanB, 'Esperaba Plan B cuando la principal no tiene coches.');
    assert(result.recommended?.codLinea === '5B', `Esperaba recomendar 5B, recibí ${result.recommended?.codLinea}.`);
    assert(result.recommended?.reason === 'wait_home', `Esperaba wait_home, recibí ${result.recommended?.reason}.`);
  });

  await runCase('principal urgente + alternativa salir ahora', async () => {
    await setBaseConfig(["5A", "5B"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', etaMinutes: 4, interno: '101' },
      { codLinea: '5B', codParada: 'P2', etaMinutes: 8, interno: '102' }
    ] as any);

    assert(result.hasPlanB, 'Esperaba Plan B cuando la principal viene muy justa.');
    assert(result.recommended?.codLinea === '5B', `Esperaba recomendar 5B, recibí ${result.recommended?.codLinea}.`);
    assert(result.recommended?.reason === 'leave_now', `Esperaba leave_now, recibí ${result.recommended?.reason}.`);
  });

  await runCase('sin alternativas fiables', async () => {
    await setBaseConfig(["5A", "5B"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', noBuses: true },
      { codLinea: '5B', codParada: 'P2', freshness: 'very_stale' }
    ] as any);

    assert(!result.hasPlanB, 'No esperaba Plan B con todas las opciones malas.');
  });

  await runCase('una sola linea sin alternativa', async () => {
    await setBaseConfig(["5A"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', noBuses: true }
    ] as any);

    assert(!result.hasPlanB, 'No esperaba Plan B con una sola línea sin siguientes internos.');
    assert(result.message.includes('agregar más líneas'), 'Esperaba sugerencia para agregar más líneas.');
  });

  await runCase('falta configuracion', async () => {
    await setBaseConfig([]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '', error: 'No tienes ninguna línea seleccionada.' }
    ] as any);

    assert(!result.hasPlanB, 'No esperaba Plan B sin configuración.');
    assert(result.message.includes('línea y parada'), 'Esperaba mensaje de configuración faltante.');
  });

  await runCase('principal buena no necesita plan b', async () => {
    await setBaseConfig(["5A", "5B"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', etaMinutes: 15, interno: '101' },
      { codLinea: '5B', codParada: 'P2', etaMinutes: 8, interno: '102' }
    ] as any);

    assert(!result.hasPlanB, 'No esperaba Plan B cuando la opción actual ya es buena.');
    assert(result.message.includes('ya es buena'), 'Esperaba mensaje de opción actual buena.');
  });

  await runCase('ordena varias alternativas por conveniencia', async () => {
    await setBaseConfig(["5A", "5B", "5C"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', etaMinutes: 3, interno: '101' },
      { codLinea: '5B', codParada: 'P2', etaMinutes: 15, interno: '102' },
      { codLinea: '5C', codParada: 'P3', etaMinutes: 8, interno: '103' }
    ] as any);

    assert(result.hasPlanB, 'Esperaba Plan B con alternativas válidas.');
    assert(result.recommended?.codLinea === '5C', `Esperaba recomendar 5C por leave_now, recibí ${result.recommended?.codLinea}.`);
    assert(result.alternatives.some(alt => alt.codLinea === '5B'), 'Esperaba conservar 5B como alternativa secundaria.');
  });

  await runCase('siguiente interno de la misma linea', async () => {
    await setBaseConfig(["5A"]);
    const result = await getPlanB(TEST_CHAT_ID, [
      {
        codLinea: '5A',
        codParada: 'P1',
        etaMinutes: 4,
        interno: '101',
        followingBuses: [
          { interno: '102', etaMinutes: 14 }
        ]
      }
    ] as any);

    assert(result.hasPlanB, 'Esperaba Plan B con siguiente interno de la misma línea.');
    assert(result.recommended?.codLinea === '5A', `Esperaba recomendar misma línea, recibí ${result.recommended?.codLinea}.`);
    assert(result.recommended?.reason === 'wait_home', `Esperaba wait_home, recibí ${result.recommended?.reason}.`);
  });

  await runCase('formato enriquecido mantiene respuesta util', async () => {
    await setBaseConfig(["5A", "5B"]);
    const messages = await handlePlanBCommand(TEST_CHAT_ID, [
      { codLinea: '5A', codParada: 'P1', etaMinutes: 4, interno: '101' },
      { codLinea: '5B', codParada: 'P2', etaMinutes: 8, interno: '102' }
    ]);

    assert(messages[0].text.includes('Plan B recomendado'), 'Esperaba respuesta formateada de Plan B.');
  });

  console.log('--- Pruebas de Plan B finalizadas ---');
}

runTests().catch(error => {
  console.error(error);
  process.exit(1);
});
