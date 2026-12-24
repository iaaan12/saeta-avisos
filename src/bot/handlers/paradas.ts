import TelegramBot from 'node-telegram-bot-api';
import { getParadasLinea, searchParadas, getOrCreateUserConfig, updateUserConfig, getParada } from '../../storage/index.js';
import { parseJson } from '../../utils/json.js';
export function registerParadasHandlers(bot: TelegramBot) {
  bot.onText(/^\/paradas\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /paradas codigo_linea\nEjemplo: /paradas 500'); });
  bot.onText(/^\/paradas (.+)/i, async (msg, match) => { const p = await getParadasLinea(match![1]); if (!p.length) return bot.sendMessage(msg.chat.id, 'Sin paradas'); bot.sendMessage(msg.chat.id, p.slice(0,25).map(x => `${x.codigoParada} - ${x.descripcionParada}`).join('\n')); });
  bot.onText(/^\/buscarparada\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /buscarparada codigo_linea calle_o_referencia\nEjemplo: /buscarparada 500 belgrano'); });
  bot.onText(/^\/buscarparada (\S+) (.+)/i, async (msg, match) => { const p = await searchParadas(match![1], match![2]); if (!p.length) return bot.sendMessage(msg.chat.id, 'Sin resultados'); bot.sendMessage(msg.chat.id, p.map(x => `${x.codigoParada} - ${x.descripcionParada}`).join('\n')); });
  bot.onText(/^\/setparada\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /setparada codigo_linea codigo_parada\nEjemplo: /setparada 500 p001-5a'); });
  bot.onText(/^\/setparada (\S+) (\S+)/i, async (msg, match) => {
    const codLinea = match![1];
    const codParada = match![2];
    const parada = await getParada(codLinea, codParada);
    if (!parada) return bot.sendMessage(msg.chat.id, 'No encontré esa parada para esa línea.');
    const conf = await getOrCreateUserConfig(msg.chat.id.toString());
    const stops = parseJson<Record<string, string>>(conf.selectedStopsJson, {});
    stops[codLinea] = codParada;
    await updateUserConfig(msg.chat.id.toString(), { selectedStopsJson: JSON.stringify(stops) });
    bot.sendMessage(msg.chat.id, `Parada ${codParada} - ${parada.descripcionParada} seleccionada para línea ${codLinea}`);
  });
  bot.onText(/^\/misparadas\b/i, async (msg) => { const conf = await getOrCreateUserConfig(msg.chat.id.toString()); bot.sendMessage(msg.chat.id, `Paradas: ${conf.selectedStopsJson}`); });
}
