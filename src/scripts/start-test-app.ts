import fs from 'node:fs';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import TelegramBot from 'node-telegram-bot-api';
import { assertSafeTestDatabaseUrl } from '../security/test-database.js';

const LOCAL_PROFILE = '.env.test.local';
const LOCAL_ENCRYPTION_KEY = '.saeta-test-encryption-key';

function loadLocalProfile() {
  dotenv.config({ path: '.env' });
  const baseNvidiaKey = process.env.NVIDIA_API_KEY?.trim() ?? '';
  const local = dotenv.parse(fs.readFileSync(LOCAL_PROFILE));
  for (const [key, value] of Object.entries(local)) process.env[key] = value;
  process.env.NVIDIA_API_KEY = local.NVIDIA_API_KEY?.trim() || baseNvidiaKey;
  return local;
}

function resolveEncryptionKey(configuredKey?: string) {
  const explicit = configuredKey?.trim();
  if (explicit) return explicit;
  if (fs.existsSync(LOCAL_ENCRYPTION_KEY)) {
    const saved = fs.readFileSync(LOCAL_ENCRYPTION_KEY, 'utf8').trim();
    if (saved) return saved;
  }
  const generated = crypto.randomBytes(32).toString('base64');
  fs.writeFileSync(LOCAL_ENCRYPTION_KEY, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  console.log('Clave de cifrado local generada y guardada en un archivo ignorado por Git.');
  return generated;
}

async function inferOwnerChatId(token: string) {
  const bot = new TelegramBot(token, { polling: false });
  const updates = await bot.getUpdates({ limit: 100, timeout: 0 });
  const privateChatIds = new Set<string>();
  for (const update of updates) {
    const message = update.message ?? update.edited_message ?? update.callback_query?.message;
    if (message?.chat.type === 'private') privateChatIds.add(String(message.chat.id));
  }
  if (privateChatIds.size === 0) {
    throw new Error('No encontré ningún chat privado. Mandale /start al bot de pruebas y volvé a ejecutar este comando.');
  }
  if (privateChatIds.size > 1) {
    throw new Error('Hay más de un chat privado reciente. Definí TELEGRAM_OWNER_CHAT_ID en .env.test.local para elegir el propietario.');
  }
  console.log('Propietario de Telegram inferido desde el único chat privado reciente.');
  return [...privateChatIds][0];
}

async function main() {
  if (!fs.existsSync(LOCAL_PROFILE)) {
    throw new Error('Falta .env.test.local. Copiá .env.test.local.example y completalo.');
  }
  const local = loadLocalProfile();
  const testToken = local.TELEGRAM_TEST_BOT_TOKEN?.trim();
  if (!testToken) throw new Error('Falta TELEGRAM_TEST_BOT_TOKEN en .env.test.local.');
  if (!process.env.NVIDIA_API_KEY) throw new Error('Falta NVIDIA_API_KEY en .env o .env.test.local.');

  process.env.DATABASE_URL = assertSafeTestDatabaseUrl();
  process.env.TELEGRAM_BOT_TOKEN = '';
  process.env.TELEGRAM_TEST_BOT_TOKEN = testToken;
  process.env.TELEGRAM_OWNER_CHAT_ID = local.TELEGRAM_OWNER_CHAT_ID?.trim()
    || await inferOwnerChatId(testToken);
  process.env.APP_DATA_ENCRYPTION_KEY = resolveEncryptionKey(local.APP_DATA_ENCRYPTION_KEY);
  process.env.USE_TELEGRAM_TEST_BOT = 'true';
  process.env.AI_TEST_MODE = 'true';
  process.env.AI_TEST_PROVIDER = 'nvidia';
  process.env.AI_PRIMARY_PROVIDER = 'gemini';
  process.env.AI_FALLBACK_PROVIDER = 'nvidia';
  process.env.GEMINI_API_KEY = '';
  const { runApplication } = await import('../main.js');
  await runApplication();
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
