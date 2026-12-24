import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeInternalNumber, selectTrackingStop } from '../../services/internalTrackingService.js';
import { requiredToolsForRequest } from '../../bot/ai-core/orchestrator.js';

test('normaliza el número de interno sin aceptar texto ilimitado', () => {
  assert.equal(normalizeInternalNumber(' 2 1 7 '), '217');
  assert.equal(normalizeInternalNumber('A'.repeat(50)).length, 24);
});

test('elige una parada cercana a la ubicación y todavía adelante del colectivo', () => {
  const selected = selectTrackingStop({
    busPosition: { lat: -24.79, lng: -65.42 },
    userLocation: { lat: -24.76, lng: -65.42 },
    routeNodes: [
      { lat: -24.80, lng: -65.42 },
      { lat: -24.78, lng: -65.42 },
      { lat: -24.76, lng: -65.42 },
      { lat: -24.74, lng: -65.42 }
    ],
    stops: [
      { codigoParada: 'ATRAS', descripcionParada: 'Ya pasó', lat: -24.795, lng: -65.42 },
      { codigoParada: 'OBJETIVO', descripcionParada: 'Cerca del usuario', lat: -24.76, lng: -65.42 },
      { codigoParada: 'LEJOS', descripcionParada: 'Muy lejos', lat: -24.74, lng: -65.42 }
    ]
  } as any);

  assert.equal(selected?.stop.codigoParada, 'OBJETIVO');
  assert.ok((selected?.distanceMeters ?? Infinity) < 50);
});

test('no crea seguimiento si no hay una parada útil adelante', () => {
  const selected = selectTrackingStop({
    busPosition: { lat: -24.70, lng: -65.42 },
    userLocation: { lat: -24.79, lng: -65.42 },
    routeNodes: [
      { lat: -24.80, lng: -65.42 },
      { lat: -24.70, lng: -65.42 }
    ],
    stops: [{ codigoParada: 'ATRAS', descripcionParada: 'Ya pasó', lat: -24.79, lng: -65.42 }]
  } as any);
  assert.equal(selected, null);
});

test('una pregunta por un interno exige la herramienta de rastreo', () => {
  assert.deepEqual(requiredToolsForRequest('¿Dónde está el interno 217?'), ['rastrearInterno']);
  assert.deepEqual(requiredToolsForRequest('Rastreá el colectivo número 217'), ['rastrearInterno']);
});
