import assert from 'node:assert/strict';
import test from 'node:test';
import { detectRecurringAlertActivationIntent } from '../../bot/intent-rules.js';
import { requiredToolsForRequest } from '../../bot/ai-core/orchestrator.js';
import { recurringAlertHint } from '../../bot/presentation/presenter.js';

test('la frase sugerida por el bot activa el ruteo recurrente exacto', () => {
  assert.deepEqual(
    detectRecurringAlertActivationIntent('Avisame cuando se acerque la 6A'),
    { active: true, lineQuery: '6a' }
  );
  assert.deepEqual(
    requiredToolsForRequest('Avisame cuando se acerque la 6A'),
    ['activarAlertasRecurrentes']
  );
});

test('consultar, rastrear o abrir el mapa no activa alertas recurrentes', () => {
  for (const text of [
    '¿Cuándo llega la 6A?',
    'Rastreá el interno 613',
    'Mostrame en un mapa todos los colectivos de la 6A'
  ]) {
    assert.equal(detectRecurringAlertActivationIntent(text), null);
    assert.doesNotMatch(requiredToolsForRequest(text).join(','), /activarAlertasRecurrentes/);
  }
});

test('un aviso de interno sigue siendo puntual y no recurrente', () => {
  assert.equal(detectRecurringAlertActivationIntent('Avisame cuando esté cerca el interno 613'), null);
});

test('detener avisos también fuerza una acción determinista', () => {
  assert.deepEqual(requiredToolsForRequest('No me avises más'), ['pausarAlertas']);
});

test('el recordatorio muestra una frase que el detector reconoce tal cual', () => {
  const hint = recurringAlertHint('6A');
  assert.match(hint, /Avisame cuando se acerque la 6A/);
  const suggested = 'Avisame cuando se acerque la 6A';
  assert.equal(detectRecurringAlertActivationIntent(suggested)?.active, true);
});
