import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  decryptSensitive,
  encryptSensitive,
  isEncryptedValue,
  sensitiveLookupHash
} from '../../security/crypto.js';
import { sanitizeMessages } from '../../bot/ai-core/conversation-store.js';
import { requiredToolsForRequest } from '../../bot/ai-core/orchestrator.js';
import { redactSecretsForOutput } from '../../security/redaction.js';
import { getToolsForRole } from '../../bot/ai-core/tool-registry.js';
import { isDestinationAheadOnRoute } from '../../services/destinationRecommendationService.js';
import { consumeRateLimit, enqueueChatTurn } from '../../bot/ai-core/queue.js';
import { createApplicationServer, type ApplicationRuntimeState } from '../../main.js';
import { GeminiProvider, toGeminiContents, toNvidiaMessages } from '../../bot/ai-core/providers.js';
import { loadConfig, validateRuntimeConfig } from '../../config/index.js';

const originalEnv = { ...process.env };

before(() => {
  process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.AI_USER_RATE_LIMIT_PER_MINUTE = '2';
  process.env.AI_GLOBAL_CONCURRENCY = '2';
  process.env.AI_CHAT_QUEUE_LIMIT = '5';
});

after(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

test('AES-GCM cifra, autentica y produce envelopes no deterministas', () => {
  const plaintext = '1234567890123456';
  const first = encryptSensitive(plaintext);
  const second = encryptSensitive(plaintext);
  assert.equal(isEncryptedValue(first), true);
  assert.notEqual(first, second);
  assert.equal(decryptSensitive(first), plaintext);
  assert.equal(sensitiveLookupHash(plaintext), sensitiveLookupHash(plaintext));
  const envelope = first.split('.');
  envelope[3] = `${envelope[3][0] === 'a' ? 'b' : 'a'}${envelope[3].slice(1)}`;
  const tampered = envelope.join('.');
  assert.throws(() => decryptSensitive(tampered));
});

test('la validación de arranque rechaza rangos y claves inválidas', () => {
  process.env.DATABASE_URL = 'postgresql://local/test';
  process.env.TELEGRAM_BOT_TOKEN = 'test-token';
  process.env.TELEGRAM_OWNER_CHAT_ID = '123456789';
  process.env.GEMINI_API_KEY = 'test-gemini';
  process.env.NVIDIA_API_KEY = 'test-nvidia';
  process.env.AI_PRIMARY_PROVIDER = 'gemini';
  process.env.AI_FALLBACK_PROVIDER = 'nvidia';
  process.env.AI_TIMEOUT_MS = '10';
  process.env.APP_DATA_ENCRYPTION_KEY = 'invalida';
  const invalid = validateRuntimeConfig(loadConfig());
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some(error => error.includes('AI_TIMEOUT_MS')));
  assert.ok(invalid.errors.some(error => error.includes('32 bytes')));

  process.env.AI_TIMEOUT_MS = '45000';
  process.env.APP_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  assert.equal(validateRuntimeConfig(loadConfig()).valid, true);
});

test('el historial oculta tarjetas, tokens y coordenadas exactas', () => {
  const syntheticToken = ['1234567890', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ_123456'].join(':');
  const sanitized = sanitizeMessages([{
    role: 'user',
    text: `Tarjeta 123456789012 y token ${syntheticToken}, coordenadas -24.78901, -65.43210`,
    toolCalls: [{ id: '1', name: 'aplicarUbicacionActual', args: { lat: -24.78901, lng: -65.43210 } }],
    toolResults: [{ id: '1', name: 'getEstado', result: { numeroTarjeta: '123456789012', currentLocationLat: -24.7 } }]
  }]);
  const serialized = JSON.stringify(sanitized);
  assert.equal(serialized.includes('123456789012'), false);
  assert.equal(serialized.includes('-24.78901'), false);
  assert.equal(serialized.includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ_123456'), false);
  assert.match(serialized, /dato sensible ocultado|ubicación precisa ocultada/);
});

test('la salida nunca expone tarjetas o tokens aunque la IA los repita', () => {
  const syntheticToken = ['1234567890', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ_123456'].join(':');
  const output = redactSecretsForOutput(`Tarjeta 1111 2222 3333, token ${syntheticToken} y colectivo 770.`);
  assert.equal(output.includes('1111 2222 3333'), false);
  assert.equal(output.includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ_123456'), false);
  assert.match(output, /\*\*\*\*3333/);
  assert.match(output, /colectivo 770/);
});

test('destino, espera mínima y Plan B exigen sus herramientas específicas', () => {
  assert.deepEqual(
    requiredToolsForRequest('Quiero llegar al centro esperando lo menos posible. Dame un plan principal y un Plan B.'),
    ['recomendarDestino', 'modoNoEsperar', 'planBAutomatico']
  );
  assert.deepEqual(requiredToolsForRequest('Hola, ¿cómo estás?'), []);
});

test('las herramientas administrativas no se exponen a usuarios comunes', () => {
  const userNames = getToolsForRole('USER').map(tool => tool.name);
  const ownerNames = getToolsForRole('OWNER').map(tool => tool.name);
  assert.equal(userNames.includes('revocarUsuario'), false);
  assert.equal(ownerNames.includes('revocarUsuario'), true);
  assert.equal(getToolsForRole('USER').find(tool => tool.name === 'eliminarMisDatos')?.destructive, true);
});

test('los adaptadores conservan la identidad de cada tool call', () => {
  const messages = [
    { role: 'assistant' as const, toolCalls: [{ id: 'call-fixed', name: 'getEstado', args: {} }] },
    { role: 'user' as const, toolResults: [{ id: 'call-fixed', name: 'getEstado', result: { success: true } }] }
  ];
  const nvidia = toNvidiaMessages('sistema', messages);
  assert.equal(nvidia[1].tool_calls[0].id, 'call-fixed');
  assert.equal(nvidia[2].tool_call_id, 'call-fixed');
  const gemini = toGeminiContents(messages);
  assert.equal(gemini[0].parts[0].functionCall.name, 'getEstado');
  assert.equal(gemini[1].parts[0].functionResponse.name, 'getEstado');
});

test('Gemini queda bloqueado en modo de pruebas antes de hacer red', async () => {
  const previous = process.env.AI_TEST_MODE;
  process.env.AI_TEST_MODE = 'true';
  try {
    const provider = new GeminiProvider('clave-ficticia', 'modelo-ficticio', 1_000);
    await assert.rejects(() => provider.generateTurn({
      systemInstruction: 'test',
      messages: [{ role: 'user', text: 'hola' }],
      tools: []
    }), /GEMINI_DISABLED_IN_TEST_MODE/);
  } finally {
    if (previous === undefined) delete process.env.AI_TEST_MODE;
    else process.env.AI_TEST_MODE = previous;
  }
});

test('un destino solo es válido si queda adelante en el recorrido', () => {
  const route = [
    { lat: -24.80, lng: -65.42 },
    { lat: -24.79, lng: -65.42 },
    { lat: -24.78, lng: -65.42 }
  ];
  assert.equal(isDestinationAheadOnRoute(route, route[0], route[2]), true);
  assert.equal(isDestinationAheadOnRoute(route, route[2], route[0]), false);
  assert.equal(isDestinationAheadOnRoute([], route[0], route[2]), false);
});

test('el rate limit corta el exceso por chat', () => {
  const chat = `rate-${Date.now()}`;
  assert.equal(consumeRateLimit(chat, false), true);
  assert.equal(consumeRateLimit(chat, false), true);
  assert.equal(consumeRateLimit(chat, false), false);
});

test('la cola conserva el orden por chat', async () => {
  const events: string[] = [];
  const first = enqueueChatTurn('ordered-chat', async () => {
    events.push('first-start');
    await new Promise(resolve => setTimeout(resolve, 15));
    events.push('first-end');
  });
  const second = enqueueChatTurn('ordered-chat', async () => {
    events.push('second-start');
    events.push('second-end');
  });
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first-start', 'first-end', 'second-start', 'second-end']);
});

test('/live responde y una ruta desconocida devuelve 404', async () => {
  const state: ApplicationRuntimeState = {
    startedAt: new Date().toISOString(),
    configValid: false,
    configErrors: ['test'],
    catalog: null,
    routeCache: null,
    botReady: false,
    schedulerReady: false,
    startupError: 'test'
  };
  const server = createApplicationServer(state);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const live = await fetch(`http://127.0.0.1:${address.port}/live`);
    const missing = await fetch(`http://127.0.0.1:${address.port}/missing`);
    assert.equal(live.status, 200);
    assert.equal((await live.json() as any).ok, true);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
