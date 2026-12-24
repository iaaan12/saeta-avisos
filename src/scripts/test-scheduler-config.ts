import { getSchedulerLineCodes, getSchedulerStopForLine } from '../scheduler/scheduler.js';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function runTests() {
  console.log('--- Iniciando pruebas de configuración del scheduler ---');

  const lineCodes = getSchedulerLineCodes({ selectedLineCodesJson: '["500", "", "803"]' });
  assert(lineCodes.length === 2 && lineCodes[0] === '500' && lineCodes[1] === '803', 'Debe leer líneas configuradas válidas.');

  const malformedLineCodes = getSchedulerLineCodes({ selectedLineCodesJson: '{malformed' });
  assert(malformedLineCodes.length === 0, 'Debe tolerar JSON inválido en líneas sin romper el loop.');
  console.log('OK - lectura robusta de líneas');

  const freshTemporary = getSchedulerStopForLine({
    selectedStopsJson: JSON.stringify({ "500": "habitual" }),
    temporaryStopsJson: JSON.stringify({ "500": "temporal" }),
    currentLocationUpdatedAt: new Date()
  }, '500');
  assert(freshTemporary.codParada === 'temporal', 'Debe priorizar parada temporal fresca.');
  assert(freshTemporary.originType === 'current_location', 'Debe marcar origen de ubicación actual.');
  console.log('OK - origen temporal fresco');

  const expiredTemporary = getSchedulerStopForLine({
    selectedStopsJson: JSON.stringify({ "500": "habitual" }),
    temporaryStopsJson: JSON.stringify({ "500": "temporal" }),
    currentLocationUpdatedAt: new Date(Date.now() - 3 * 60 * 60 * 1000)
  }, '500');
  assert(expiredTemporary.codParada === 'habitual', 'Debe volver a parada habitual cuando vence la ubicación temporal.');
  assert(expiredTemporary.originType === 'configured_stop', 'Debe marcar origen configurado cuando vence la ubicación temporal.');
  console.log('OK - regreso a parada habitual');

  const freshLocationWithoutNearbyStop = getSchedulerStopForLine({
    selectedStopsJson: JSON.stringify({ "500": "habitual" }),
    temporaryStopsJson: '{}',
    currentLocationUpdatedAt: new Date()
  }, '500');
  assert(!freshLocationWithoutNearbyStop.codParada, 'No debe usar la parada habitual cuando hay ubicación fresca pero ninguna parada temporal válida.');
  assert(freshLocationWithoutNearbyStop.originType === 'current_location', 'Debe conservar el origen de ubicación actual aunque no haya parada temporal válida.');
  console.log('OK - no cae a habitual con ubicación fresca sin parada cercana');

  const missingStop = getSchedulerStopForLine({
    selectedStopsJson: '{malformed',
    temporaryStopsJson: '{malformed',
    currentLocationUpdatedAt: new Date()
  }, '500');
  assert(!missingStop.codParada, 'Debe tolerar JSON inválido en paradas sin devolver datos inventados.');
  console.log('OK - lectura robusta de paradas');

  console.log('--- Pruebas de configuración del scheduler finalizadas ---');
}

runTests().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
