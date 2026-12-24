import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {
  escapeTelegramHtml,
  formatConversationalMessage,
  formatProgressiveMessage,
  getPublicLineLabel,
  normalizeConversationalMarkdown,
  telegramHtmlToPlainText
} from '../../bot/presentation/presenter.js';
import { composeFinalResponse } from '../../bot/ai-core/orchestrator.js';
import { sendBotResponse } from '../../bot/sendBotResponse.js';

test('escapa todo contenido dinámico antes de usar HTML de Telegram', () => {
  assert.equal(
    escapeTelegramHtml('<b>5A & Centro</b>'),
    '&lt;b&gt;5A &amp; Centro&lt;/b&gt;'
  );
});

test('la etiqueta pública oculta el código técnico largo', () => {
  assert.equal(getPublicLineLabel({ code: '500', description: '5A Católica' }), '5A Católica');
  assert.equal(getPublicLineLabel({ code: '500', description: '500 - 5A Católica' }), '5A Católica');
  assert.equal(getPublicLineLabel({ code: '500', description: '5A Católica (500)' }), '5A Católica');
  assert.equal(getPublicLineLabel({ code: '5A', description: '5A' }), '5A');
});

test('el estilo progresivo prioriza título, tres datos y un pie discreto', () => {
  const response = formatProgressiveMessage({
    icon: '🏃',
    title: 'Salí ahora',
    subtitle: '5A Católica',
    facts: ['Llega en 3 min', 'Caminás 2 min', 'Av. Belgrano 850', 'dato que no debe aparecer'],
    note: 'En vivo · actualizado hace 18 s'
  });

  assert.equal(response.parse_mode, 'HTML');
  assert.match(response.text, /^🏃 <b>Salí ahora<\/b>/);
  assert.match(response.text, /<b>5A Católica<\/b>/);
  assert.match(response.text, /Llega en 3 min/);
  assert.match(response.text, /En vivo · actualizado hace 18 s/);
  assert.doesNotMatch(response.text, /dato que no debe aparecer/);
});

test('un texto general también recibe jerarquía global sin interpretar markup', () => {
  const response = formatConversationalMessage('Podés viajar con la 5A\nConsulté los datos disponibles. <script>');
  assert.equal(response.parse_mode, 'HTML');
  assert.match(response.text, /^💬 <b>Podés viajar con la 5A<\/b>/);
  assert.match(response.text, /&lt;script&gt;/);
});

test('elimina énfasis y viñetas Markdown sin borrar operadores matemáticos', () => {
  assert.equal(
    normalizeConversationalMarkdown('**Conclusión**\n* dato uno\nProbá *ahora*\n2 * 3 = 6'),
    'Conclusión\n• dato uno\nProbá ahora\n2 * 3 = 6'
  );
  const response = formatConversationalMessage('**Conclusión**\nLa línea *correcta* es la 5A.');
  assert.doesNotMatch(response.text, /\*/);
  assert.match(response.text, /^💬 <b>Conclusión<\/b>/);
});

test('el fallback de HTML conserva texto legible sin mostrar etiquetas', () => {
  assert.equal(
    telegramHtmlToPlainText('🏃 <b>Salí ahora</b>\n\n<i>En vivo &amp; reciente</i>'),
    '🏃 Salí ahora\n\nEn vivo & reciente'
  );
});

test('una tarjeta enriquecida reemplaza la introducción redundante de la IA', () => {
  const rich = [formatProgressiveMessage({ icon: '🚌', title: 'Próximo colectivo' })];
  assert.deepEqual(composeFinalResponse('Acá tenés la información que pediste.', rich), rich);
  assert.equal(composeFinalResponse('Respuesta general', []), 'Respuesta general');
});

test('un texto simple atraviesa el presentador global antes de Telegram', async () => {
  const sent: any[] = [];
  const bot = { sendMessage: async (_chatId: string, text: string, options: any) => { sent.push({ text, options }); } };
  await sendBotResponse({ bot: bot as any, chatId: '1', response: 'Respuesta general\nDato útil' });
  assert.equal(sent[0].options.parse_mode, 'HTML');
  assert.match(sent[0].text, /^💬 <b>Respuesta general<\/b>/);
});

test('las superficies activas no envían mensajes fuera del presentador compartido', () => {
  const botSource = fs.readFileSync('src/bot/bot.ts', 'utf8');
  const schedulerSource = fs.readFileSync('src/scheduler/scheduler.ts', 'utf8');
  const directBotSends = botSource.match(/bot\.sendMessage\(/g) ?? [];
  assert.equal(directBotSends.length, 1);
  assert.match(botSource, /processingResponse\.text/);
  assert.doesNotMatch(schedulerSource, /bot\.sendMessage\(/);
});
