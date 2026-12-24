import TelegramBot from 'node-telegram-bot-api';
import { getOrCreateUserConfig } from '../../storage/index.js';
export function registerStartHandler(bot: TelegramBot) {
  bot.onText(/^\/start\b/i, async (msg) => {
    await getOrCreateUserConfig(msg.chat.id.toString());
    bot.sendMessage(msg.chat.id, `Hola, soy tu asistente de SAETA.

Decime en lenguaje normal qué colectivo querés tomar, por ejemplo:
"quiero tomar el 5A a la Católica"
"cuánto falta para mi cole?"
"salgo ahora o espero?"

También podés mandarme tu ubicación por Telegram y configuro la parada más cercana para tus líneas.

Comandos útiles:
/estado - Ver tu configuración
/ahora - Ver el próximo colectivo
/mapa - Abrir ubicaciones en mapa
/noesperar - Saber cuándo salir
/planb - Buscar alternativa`);
  });
}
