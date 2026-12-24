import TelegramBot from 'node-telegram-bot-api';
import { getAllLineas, searchLineas, getOrCreateUserConfig, updateUserConfig } from '../../storage/index.js';
import { parseJson } from '../../utils/json.js';
export function registerLineasHandlers(bot: TelegramBot) {
  bot.onText(/^\/lineas\b/i, async (msg) => { const lineas = await getAllLineas(); if (!lineas.length) return bot.sendMessage(msg.chat.id, 'No hay líneas'); const text = lineas.slice(0, 50).map(l => `${l.codLinea} - ${l.descripcion}`).join('\n'); bot.sendMessage(msg.chat.id, text + (lineas.length > 50 ? '\n...y más' : '')); });
  bot.onText(/^\/buscarlinea\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /buscarlinea texto\nEjemplo: /buscarlinea catolica'); });
  bot.onText(/^\/buscarlinea (.+)/i, async (msg, match) => { const res = await searchLineas(match![1]); if (!res.length) return bot.sendMessage(msg.chat.id, 'Sin resultados'); bot.sendMessage(msg.chat.id, res.map(l => `${l.codLinea} - ${l.descripcion}`).join('\n')); });
  bot.onText(/^\/seleccionar\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /seleccionar codigo_o_nombre\nEjemplo: /seleccionar 500'); });
  bot.onText(/^\/seleccionar (.+)/i, async (msg, match) => {
    const query = match![1].trim();
    const matches = await searchLineas(query);
    if (matches.length === 0) return bot.sendMessage(msg.chat.id, 'No encontré esa línea.');
    if (matches.length > 1 && !matches.some(l => l.codLinea === query)) {
      return bot.sendMessage(msg.chat.id, `Encontré varias opciones:\n${matches.map(l => `${l.codLinea} - ${l.descripcion}`).join('\n')}\n\nUsá /seleccionar con el código interno exacto.`);
    }
    const selected = matches.find(l => l.codLinea === query) || matches[0];
    const conf = await getOrCreateUserConfig(msg.chat.id.toString());
    const lines = parseJson<string[]>(conf.selectedLineCodesJson, []);
    if (!lines.includes(selected.codLinea)) lines.push(selected.codLinea);
    await updateUserConfig(msg.chat.id.toString(), { selectedLineCodesJson: JSON.stringify(lines), monitorAllLines: false });
    bot.sendMessage(msg.chat.id, `Línea ${selected.codLinea} - ${selected.descripcion} agregada`);
  });
  bot.onText(/^\/todas\b/i, async (msg) => { await updateUserConfig(msg.chat.id.toString(), { monitorAllLines: true }); bot.sendMessage(msg.chat.id, 'Modo TODAS las líneas activado'); });
  bot.onText(/^\/mislineas\b/i, async (msg) => { const conf = await getOrCreateUserConfig(msg.chat.id.toString()); bot.sendMessage(msg.chat.id, conf.monitorAllLines ? 'Monitoreando TODAS' : `Monitoreando: ${conf.selectedLineCodesJson}`); });
}
