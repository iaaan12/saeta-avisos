import 'dotenv/config';
import type { AiProviderName, AppConfig } from './types.js';

function parseEnvNumber(key: string, fallback: number, min: number): number {
  const value = process.env[key];
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function parseProvider(key: string, fallback: AiProviderName): AiProviderName {
  const value = process.env[key]?.trim().toLowerCase();
  return value === 'gemini' || value === 'nvidia' || value === 'cerebras' ? value : fallback;
}

function nullableEnv(key: string): string | null {
  const value = process.env[key]?.trim();
  return value ? value : null;
}

export function loadConfig(): AppConfig {
  const renderHostname = nullableEnv('RENDER_EXTERNAL_HOSTNAME');
  return {
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    telegramTestBotToken: nullableEnv('TELEGRAM_TEST_BOT_TOKEN'),
    useTelegramTestBot: process.env.USE_TELEGRAM_TEST_BOT === 'true',
    telegramOwnerChatId: nullableEnv('TELEGRAM_OWNER_CHAT_ID'),
    dataEncryptionKey: nullableEnv('APP_DATA_ENCRYPTION_KEY'),
    geminiApiKey: process.env.GEMINI_API_KEY ?? null,
    nvidiaApiKey: process.env.NVIDIA_API_KEY ?? null,
    cerebrasApiKey: process.env.CEREBRAS_API_KEY ?? null,
    aiPrimaryProvider: parseProvider('AI_PRIMARY_PROVIDER', 'nvidia'),
    aiFallbackProvider: parseProvider('AI_FALLBACK_PROVIDER', 'gemini'),
    aiTestProvider: parseProvider('AI_TEST_PROVIDER', 'nvidia'),
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    nvidiaModel: process.env.NVIDIA_MODEL?.trim() || 'nvidia/nemotron-3.5-lightning-30b-a3b',
    cerebrasModel: process.env.CEREBRAS_MODEL?.trim() || 'gpt-oss-120b',
    aiTimeoutMs: parseEnvNumber('AI_TIMEOUT_MS', 45_000, 1_000),
    aiMaxToolIterations: parseEnvNumber('AI_MAX_TOOL_ITERATIONS', 8, 1),
    aiGlobalConcurrency: parseEnvNumber('AI_GLOBAL_CONCURRENCY', 3, 1),
    aiPerUserRateLimit: parseEnvNumber('AI_USER_RATE_LIMIT_PER_MINUTE', 10, 1),
    aiOwnerRateLimit: parseEnvNumber('AI_OWNER_RATE_LIMIT_PER_MINUTE', 30, 1),
    aiChatQueueLimit: parseEnvNumber('AI_CHAT_QUEUE_LIMIT', 5, 1),
    saetaBaseUrl: process.env.SAETA_BASE_URL ?? 'https://salta.miredbus.com.ar',
    maxConcurrentRequests: parseEnvNumber('MAX_CONCURRENT_REQUESTS', 3, 1),
    defaultPollIntervalSeconds: parseEnvNumber('DEFAULT_POLL_INTERVAL_SECONDS', 30, 5),
    allLinesPollIntervalSeconds: parseEnvNumber('ALL_LINES_POLL_INTERVAL_SECONDS', 60, 5),
    cleanupIntervalMinutes: parseEnvNumber('CLEANUP_INTERVAL_MINUTES', 60, 5),
    catalogSyncIntervalHours: parseEnvNumber('CATALOG_SYNC_INTERVAL_HOURS', 24, 1),
    defaultWalkingTimeMinutes: parseEnvNumber('DEFAULT_WALKING_TIME_MINUTES', 5, 1),
    defaultSafetyMarginMinutes: parseEnvNumber('DEFAULT_SAFETY_MARGIN_MINUTES', 1.5, 0),
    enableSaldoAutomatico: process.env.ENABLE_SALDO_AUTOMATICO === 'true',
    autoSyncCatalogOnStartup: process.env.AUTO_SYNC_CATALOG_ON_STARTUP !== 'false',
    publicBaseUrl: nullableEnv('PUBLIC_BASE_URL') ?? (renderHostname ? `https://${renderHostname}` : null),
  };
}

export interface RuntimeConfigValidation {
  valid: boolean;
  errors: string[];
}

function valid32ByteKey(value: string): boolean {
  if (/^[0-9a-f]{64}$/i.test(value.trim())) return true;
  try { return Buffer.from(value.trim(), 'base64').length === 32; } catch { return false; }
}

function validateNumberEnv(errors: string[], key: string, min: number, max: number) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    errors.push(`${key} debe ser un número entre ${min} y ${max}.`);
  }
}

function validateBooleanEnv(errors: string[], key: string) {
  const raw = process.env[key];
  if (raw !== undefined && !['true', 'false'].includes(raw.toLowerCase())) {
    errors.push(`${key} debe ser true o false.`);
  }
}

export function getEffectiveTelegramToken(config = loadConfig()): string {
  if (config.useTelegramTestBot) return config.telegramTestBotToken ?? '';
  return config.telegramBotToken;
}

export function validateRuntimeConfig(
  config = loadConfig(),
  options: { requireAi?: boolean; requireSecurity?: boolean } = {}
): RuntimeConfigValidation {
  const errors: string[] = [];
  if (!process.env.DATABASE_URL?.trim()) errors.push('Falta DATABASE_URL.');
  if (!getEffectiveTelegramToken(config)) {
    errors.push(config.useTelegramTestBot ? 'Falta TELEGRAM_TEST_BOT_TOKEN.' : 'Falta TELEGRAM_BOT_TOKEN.');
  }
  if (options.requireSecurity !== false) {
    if (!config.telegramOwnerChatId) errors.push('Falta TELEGRAM_OWNER_CHAT_ID.');
    else if (!/^-?\d+$/.test(config.telegramOwnerChatId)) errors.push('TELEGRAM_OWNER_CHAT_ID debe ser numérico.');
    if (!config.dataEncryptionKey) errors.push('Falta APP_DATA_ENCRYPTION_KEY.');
    else if (!valid32ByteKey(config.dataEncryptionKey)) errors.push('APP_DATA_ENCRYPTION_KEY debe representar exactamente 32 bytes.');
  }
  if (options.requireAi !== false) {
    const hasGemini = Boolean(config.geminiApiKey);
    const hasNvidia = Boolean(config.nvidiaApiKey);
    const hasCerebras = Boolean(config.cerebrasApiKey);
    if (!hasGemini && !hasNvidia && !hasCerebras) errors.push('Falta al menos una clave de proveedor de IA.');
    if (config.aiPrimaryProvider === config.aiFallbackProvider) {
      errors.push('AI_PRIMARY_PROVIDER y AI_FALLBACK_PROVIDER deben ser diferentes.');
    }
    if (process.env.AI_TEST_MODE === 'true') {
      const testKeyPresent = config.aiTestProvider === 'nvidia' ? hasNvidia : (config.aiTestProvider === 'cerebras' ? hasCerebras : hasGemini);
      if (!testKeyPresent) errors.push(`Falta la clave del proveedor de pruebas ${config.aiTestProvider}.`);
    }
  }
  if (config.useTelegramTestBot && config.telegramTestBotToken === config.telegramBotToken) {
    errors.push('El bot de pruebas debe usar un token diferente al bot de producción.');
  }
  if (config.publicBaseUrl) {
    try {
      const url = new URL(config.publicBaseUrl);
      if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
        errors.push('PUBLIC_BASE_URL debe usar HTTPS fuera de localhost.');
      }
    } catch {
      errors.push('PUBLIC_BASE_URL debe ser una URL absoluta válida.');
    }
  }
  for (const key of ['AI_PRIMARY_PROVIDER', 'AI_FALLBACK_PROVIDER', 'AI_TEST_PROVIDER']) {
    const raw = process.env[key]?.trim().toLowerCase();
    if (raw && !['gemini', 'nvidia', 'cerebras'].includes(raw)) errors.push(`${key} debe ser gemini, nvidia o cerebras.`);
  }
  for (const key of ['USE_TELEGRAM_TEST_BOT', 'AI_TEST_MODE', 'ENABLE_SALDO_AUTOMATICO', 'AUTO_SYNC_CATALOG_ON_STARTUP']) {
    validateBooleanEnv(errors, key);
  }
  const numericRules: Array<[string, number, number]> = [
    ['AI_TIMEOUT_MS', 1_000, 120_000],
    ['AI_MAX_TOOL_ITERATIONS', 1, 20],
    ['AI_GLOBAL_CONCURRENCY', 1, 20],
    ['AI_USER_RATE_LIMIT_PER_MINUTE', 1, 1_000],
    ['AI_OWNER_RATE_LIMIT_PER_MINUTE', 1, 1_000],
    ['AI_CHAT_QUEUE_LIMIT', 1, 50],
    ['MAX_CONCURRENT_REQUESTS', 1, 20],
    ['DEFAULT_POLL_INTERVAL_SECONDS', 5, 3_600],
    ['ALL_LINES_POLL_INTERVAL_SECONDS', 5, 3_600],
    ['CLEANUP_INTERVAL_MINUTES', 5, 1_440],
    ['CATALOG_SYNC_INTERVAL_HOURS', 1, 168],
    ['DEFAULT_WALKING_TIME_MINUTES', 1, 180],
    ['DEFAULT_SAFETY_MARGIN_MINUTES', 0, 30]
  ];
  for (const [key, min, max] of numericRules) validateNumberEnv(errors, key, min, max);
  return { valid: errors.length === 0, errors };
}
