import TelegramBot from 'node-telegram-bot-api';
export function registerTestHandler(bot: TelegramBot) {
  bot.onText(/^\/test/, (msg) => { bot.sendMessage(msg.chat.id, '✅ Test exitoso'); });
}
