import assert from 'node:assert/strict';
import test from 'node:test';
import { renderLiveMapPage } from '../../web/live-map-page.js';
import { requiredToolsForRequest } from '../../bot/ai-core/orchestrator.js';
import { formatLiveMapReady } from '../../bot/formatters/liveMapFormatter.js';
import { getLivePositions, orientationLabel, resetLiveMapCacheForTests } from '../../services/liveMapService.js';

test('el HTML del mapa es una carcasa sin posiciones ni identidad embebida', () => {
  const html = renderLiveMapPage();
  assert.match(html, /X-Telegram-Init-Data/);
  assert.match(html, /setTimeout\(\(\)=>load\(false\),data\.refreshSeconds\*1000\)/);
  assert.match(html, /fresh=1/);
  assert.match(html, /SAETA todavía no reportó movimientos nuevos/);
  assert.doesNotMatch(html, /1000000001|Interno 217/);
});

test('la actualización manual omite la caché de posiciones', async () => {
  resetLiveMapCacheForTests();
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return [{ interno: String(calls), latitud: -24.78, longitud: -65.42, orientacion: 0, proximaParada: '', vehiculoRampa: false, vehiculoNoVisibles: false }];
  };
  const first = await getLivePositions('500-test', { fetcher });
  const cached = await getLivePositions('500-test', { fetcher });
  const fresh = await getLivePositions('500-test', { fetcher, forceRefresh: true });
  assert.equal(calls, 2);
  assert.equal(first.source, 'live');
  assert.equal(cached.source, 'cache');
  assert.equal(fresh.source, 'live');
  assert.equal(fresh.positions[0].interno, '2');
});

test('pedir todos los colectivos en un mapa exige la herramienta específica', () => {
  assert.deepEqual(requiredToolsForRequest('Mostrame en un mapa todos los colectivos de la línea 5A'), ['mostrarMapaLinea']);
});

test('el botón del mapa usa Telegram Web App y oculta el código técnico', () => {
  const response = formatLiveMapReady({ codLinea: '500', lineName: '5A Católica', url: 'https://example.test/mapa?grant=x' })[0];
  assert.equal(response.buttons?.[0]?.[0]?.web_app?.url, 'https://example.test/mapa?grant=x');
  assert.doesNotMatch(response.text, /500/);
});

test('convierte la orientación técnica en una dirección legible', () => {
  assert.equal(orientationLabel(0), 'Norte');
  assert.equal(orientationLabel(90), 'Este');
  assert.equal(orientationLabel(225), 'Suroeste');
});
