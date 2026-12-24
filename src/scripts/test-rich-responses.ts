import { formatMapResponse } from '../bot/formatters/mapFormatter.js';
import { formatNowResponse } from '../bot/formatters/nowFormatter.js';
import { formatNoWaitResponse } from '../bot/formatters/noWaitFormatter.js';
import { formatPlanBResponse } from '../bot/formatters/planBFormatter.js';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function report(name: string, condition: boolean) {
  assert(condition, name);
  console.log(`${name}: OK`);
}

async function runTests() {
  console.log('--- Iniciando pruebas de formatters ---');

  // Test 1: mapFormatter
  const mapInput: any[] = [{
    codLinea: '5A', interno: '100', error: false, noBuses: false,
    busLat: -24.782, busLng: -65.423, paradaLat: -24.790, paradaLng: -65.410
  }];
  const mapRes = formatMapResponse(mapInput);
  report('Test 1 - mapFormatter (botón cole y parada)', mapRes[0].buttons?.length === 1 && mapRes[0].buttons[0].length === 2);

  // Test 2: nowFormatter
  const nowRes = formatNowResponse(mapInput);
  report('Test 2 - nowFormatter (botón cole y parada)', nowRes[0].buttons?.length === 1 && nowRes[0].buttons[0].length === 2);
  report('Test 2a - nowFormatter no muestra undefined', !nowRes[0].text.includes('undefined'));

  // Test 2b: nowFormatter usa nombre humano si existe
  const nowHumanInput: any[] = [{
    codLinea: '500',
    descripcionLinea: '5A Catolica',
    originType: 'current_location',
    interno: '100',
    error: false,
    noBuses: false,
    etaMinutes: 10,
    secondsSinceChanged: 20,
    confidence: 'high'
  }];
  const nowHumanRes = formatNowResponse(nowHumanInput);
  report('Test 2b - nowFormatter nombre humano sin código técnico', nowHumanRes[0].text.includes('5A Catolica') && !nowHumanRes[0].text.includes('500'));
  report('Test 2b2 - nowFormatter origen temporal', nowHumanRes[0].text.includes('ubicación actual'));

  const nowMissingConfigRes = formatNowResponse([{ codLinea: '500', descripcionLinea: '5A Catolica', error: 'Falta configurar la parada.' } as any]);
  report('Test 2c - nowFormatter guía configuración', nowMissingConfigRes[0].text.includes('Mandámela por Telegram'));

  // Test 3: nowFormatter Plan B
  const nowInputLate: any[] = [{
    codLinea: '5A', interno: '100', error: false, noBuses: false,
    busLat: -24.782, busLng: -65.423, etaMinutes: 2
  }];
  const nowResLate = formatNowResponse(nowInputLate);
  report('Test 3 - nowFormatter Plan B (si <= 3 min)', nowResLate[0].buttons?.length === 2 && nowResLate[0].buttons[1][0].callback_data === 'AI_ACTION:PLANB');

  // Test 4: noWaitFormatter leave_now
  const noWaitInput: any[] = [{ status: 'leave_now', codLinea: '5A', mapLinks: { bus: 'http://bus', stop: 'http://stop' } }];
  const noWaitRes = formatNoWaitResponse(noWaitInput);
  report('Test 4 - noWaitFormatter leave_now (mapa)', noWaitRes[0].buttons?.length === 1 && noWaitRes[0].buttons[0].length === 2);

  // Test 5: noWaitFormatter too_late
  const noWaitInputLate: any[] = [{ status: 'too_late', codLinea: '5A' }];
  const noWaitResLate = formatNoWaitResponse(noWaitInputLate);
  report('Test 5 - noWaitFormatter too_late (plan B)', noWaitResLate[0].buttons?.length === 1 && noWaitResLate[0].buttons[0][0].callback_data === 'AI_ACTION:PLANB');

  // Test 6: planBFormatter
  const planBInput: any = {
    hasPlanB: true,
    recommended: { codLinea: '506', descripcionLinea: '5A Profesionales', riskLevel: 'low', mapLinks: { bus: 'http://bus', stop: 'http://stop' } },
    alternatives: [{ codLinea: '5C' }]
  };
  const planBRes = formatPlanBResponse(planBInput);
  report('Test 6 - planBFormatter (mapa y alternativas)', planBRes[0].buttons?.length === 2 && planBRes[0].buttons[1][0].callback_data === 'AI_ACTION:PLANB_ALTERNATIVES');
  report('Test 7 - planBFormatter nombre humano sin código técnico', planBRes[0].text.includes('5A Profesionales') && !planBRes[0].text.includes('506'));

  console.log('--- Pruebas finalizadas ---');
}

runTests().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
