import fs from 'node:fs';
import dotenv from 'dotenv';
import TelegramBot from 'node-telegram-bot-api';

async function main() {
  if (!fs.existsSync('.env.test.local')) {
    throw new Error('Falta .env.test.local. Copiá .env.test.local.example y agregá el token del bot de pruebas.');
  }
  const local = dotenv.parse(fs.readFileSync('.env.test.local'));
  const token = local.TELEGRAM_TEST_BOT_TOKEN?.trim();
  if (!token) throw new Error('Falta TELEGRAM_TEST_BOT_TOKEN en .env.test.local.');
  const bot = new TelegramBot(token, { polling: false });
  const [identity, updates] = await Promise.all([
    bot.getMe(),
    bot.getUpdates({ limit: 20, timeout: 0 })
  ]);
  const chats = new Map<string, { chatId: string; username: string | null; name: string | null }>();
  for (const update of updates) {
    const message = update.message ?? update.edited_message ?? update.callback_query?.message;
    if (!message || message.chat.type !== 'private') continue;
    const from = update.message?.from ?? update.edited_message?.from ?? update.callback_query?.from;
    const chatId = String(message.chat.id);
    chats.set(chatId, {
      chatId,
      username: from?.username ?? null,
      name: [from?.first_name, from?.last_name].filter(Boolean).join(' ') || null
    });
  }
  console.log(JSON.stringify({
    ok: true,
    botUsername: identity.username ?? null,
    recentPrivateChats: [...chats.values()]
  }));
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
