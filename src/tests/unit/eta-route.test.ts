import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateETAForBus } from '../../eta/index.js';
import * as turf from '@turf/turf';

test('calcula ETA a lo largo del trazado de la ruta y no por distancia euclídea en línea recta', () => {
  // Ruta en U:
  // Node 0: (-24.780, -65.410)
  // Node 1: (-24.780, -65.430)
  // Node 2: (-24.790, -65.430)
  // Node 3: (-24.790, -65.410)
  const routeNodes = [
    { lat: -24.780, lng: -65.410 },
    { lat: -24.780, lng: -65.430 },
    { lat: -24.790, lng: -65.430 },
    { lat: -24.790, lng: -65.410 }
  ];

  const busPosition = [{ lat: -24.780, lng: -65.410, timestamp: new Date() }];
  const stopPosition = { lat: -24.790, lng: -65.410 };

  // Distancia en línea recta euclídea entre bus y parada
  const euclideanDistKm = turf.distance(
    turf.point([busPosition[0].lng, busPosition[0].lat]),
    turf.point([stopPosition.lng, stopPosition.lat]),
    { units: 'kilometers' }
  );

  // Distancia calculada por la función
  const eta = calculateETAForBus('500', '101', busPosition, stopPosition, routeNodes);

  assert.ok(eta, 'Debe devolver un resultado de ETA');
  assert.equal(eta.method, 'route', 'El método debe ser route');
  assert.ok(eta.distanceKm > euclideanDistKm * 2, `La distancia por ruta (${eta.distanceKm} km) debe ser notablemente mayor que la distancia euclídea (${euclideanDistKm.toFixed(2)} km)`);
  assert.ok(eta.etaMinutes > 0, 'El ETA en minutos debe ser mayor a 0');
});

test('ignora colectivos que ya pasaron la parada en el recorrido', () => {
  const routeNodes = [
    { lat: -24.780, lng: -65.410 },
    { lat: -24.780, lng: -65.430 },
    { lat: -24.790, lng: -65.430 },
    { lat: -24.790, lng: -65.410 }
  ];

  // Colectivo ya en el final del recorrido
  const busPosition = [{ lat: -24.790, lng: -65.410, timestamp: new Date() }];
  // Parada cerca del inicio
  const stopPosition = { lat: -24.780, lng: -65.415 };

  const eta = calculateETAForBus('500', '101', busPosition, stopPosition, routeNodes);
  assert.equal(eta, null, 'No debe devolver ETA para un coche que ya superó la parada');
});

test('resolveLineaFromInput prioriza coincidencia exacta y no marca ambigüedad innecesaria', async () => {
  const { upsertLinea, searchLineas } = await import('../../storage/index.js');
  await upsertLinea({ codLinea: '500', descripcion: '5A Catolica', grupo: '5', pathGrupo: [] });
  await upsertLinea({ codLinea: '506', descripcion: '5A Profesionales', grupo: '5', pathGrupo: [] });
  await upsertLinea({ codLinea: '504', descripcion: '5A Samson', grupo: '5', pathGrupo: [] });

  const lineas = await searchLineas('5A Catolica');
  assert.ok(lineas.length > 0, 'Debe encontrar al menos una línea');
  assert.equal(lineas[0].codLinea, '500', 'La línea principal debe ser 500');
  assert.equal(lineas[0].descripcion, '5A Catolica', 'La descripción debe ser exacta');
});
