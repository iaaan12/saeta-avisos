import TelegramBot from 'node-telegram-bot-api';
import { getOrCreateUserConfig, updateUserConfig, getLineaExacta, getParada } from '../../storage/index.js';

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function registerConfigHandlers(bot: TelegramBot) {
  bot.onText(/^\/caminar\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /caminar minutos\nEjemplo: /caminar 7'); });
  bot.onText(/^\/caminar (\d+)/i, async (msg, match) => { await updateUserConfig(msg.chat.id.toString(), { walkingTimeMinutes: parseFloat(match![1]) }); bot.sendMessage(msg.chat.id, 'Caminata actualizada'); });
  bot.onText(/^\/margen\s*$/i, async (msg) => { bot.sendMessage(msg.chat.id, 'Uso: /margen minutos\nEjemplo: /margen 2'); });
  bot.onText(/^\/margen ([\d.]+)/i, async (msg, match) => { await updateUserConfig(msg.chat.id.toString(), { safetyMarginMinutes: parseFloat(match![1]) }); bot.sendMessage(msg.chat.id, 'Margen actualizado'); });
  bot.onText(/^\/pausar\b/i, async (msg) => { await updateUserConfig(msg.chat.id.toString(), { alertsPaused: true }); bot.sendMessage(msg.chat.id, 'Alertas pausadas'); });
  bot.onText(/^\/reanudar\b/i, async (msg) => { await updateUserConfig(msg.chat.id.toString(), { alertsPaused: false }); bot.sendMessage(msg.chat.id, 'Alertas reanudadas'); });
  bot.onText(/^\/estado\b/i, async (msg) => {
    const c = await getOrCreateUserConfig(msg.chat.id.toString());
    const lineCodes = parseJson<string[]>(c.selectedLineCodesJson, []);
    const stops = parseJson<Record<string, string>>(c.selectedStopsJson, {});

    const lines = [];
    for (const codLinea of lineCodes) {
      const linea = await getLineaExacta(codLinea);
      const codParada = stops[codLinea];
      const parada = codParada ? await getParada(codLinea, codParada) : null;
      const lineLabel = linea ? `${linea.descripcion} (${linea.codLinea})` : codLinea;
      const stopLabel = parada ? parada.descripcionParada : (codParada ? `Parada ${codParada}` : 'sin parada configurada');
      lines.push(`- ${lineLabel}: ${stopLabel}`);
    }

    const linesText = c.monitorAllLines
      ? 'Todas las líneas'
      : (lines.length > 0 ? lines.join('\n') : 'Todavía no elegiste líneas.');

    const status = c.alertsPaused ? 'pausadas' : 'activas';
    const targetTime = c.targetTime ? `\nHorario objetivo: ${c.targetTime}` : '';
    const currentLocationText = (c as any).currentLocationUpdatedAt
      ? `\nOrigen temporal: ubicación enviada el ${(c as any).currentLocationUpdatedAt.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`
      : '';

    bot.sendMessage(msg.chat.id, `Estado de tus avisos

Alertas: ${status}
Caminata: ${c.walkingTimeMinutes} min
Margen de seguridad: ${c.safetyMarginMinutes} min${targetTime}${currentLocationText}

Líneas y paradas:
${linesText}`);
  });
}
