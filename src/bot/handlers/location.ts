import TelegramBot from 'node-telegram-bot-api';
import * as turf from '@turf/turf';
import { getOrCreateUserConfig, updateUserConfig, getParadasLinea, getLineaExacta } from '../../storage/index.js';
import { isUsableAutoStopDistance, MAX_AUTO_STOP_DISTANCE_METERS } from '../location-utils.js';
import { parseJson } from '../../utils/json.js';
import { getFreshPendingDestination, recommendForDestination } from '../../services/destinationRecommendationService.js';
import { formatDestinationResponse } from '../formatters/destinationFormatter.js';
import { sendBotResponse } from '../sendBotResponse.js';

export function registerLocationHandler(bot: TelegramBot) {
  bot.on('location', async (msg) => {
    if (!msg.location) return;
    const chatId = msg.chat.id.toString();
    const lat = msg.location.latitude;
    const lng = msg.location.longitude;

    try {
      const conf = await getOrCreateUserConfig(chatId);
      const lines = parseJson<string[]>(conf.selectedLineCodesJson, []);

      if (lines.length === 0) {
        bot.sendMessage(msg.chat.id, 'No estás monitoreando ninguna línea. Decime qué colectivo querés tomar primero, y después mandame tu ubicación.');
        return;
      }

      bot.sendChatAction(msg.chat.id, 'typing');
      const stops = parseJson<Record<string, string>>(conf.selectedStopsJson, {});
      const temporaryStops: Record<string, string> = {};
      let responseText = 'Recibí tu ubicación.\n\n';
      const assignedPermanent: string[] = [];
      const assignedTemporary: string[] = [];
      const skippedFarStops: string[] = [];

      for (const codLinea of lines) {
        const paradas = await getParadasLinea(codLinea);
        if (paradas.length === 0) continue;
        const linea = await getLineaExacta(codLinea);
        const lineLabel = linea ? `${linea.descripcion} (${linea.codLinea})` : codLinea;

        let closestStop = paradas[0];
        let minDistance = Infinity;

        const userPt = turf.point([lng, lat]);

        for (const p of paradas) {
          const stopPt = turf.point([p.lng, p.lat]);
          const dist = turf.distance(userPt, stopPt, { units: 'kilometers' });
          if (dist < minDistance) {
            minDistance = dist;
            closestStop = p;
          }
        }

        const distMeters = Math.round(minDistance * 1000);
        const stopText = `${lineLabel}: "${closestStop.descripcionParada}" (a ${distMeters} metros)`;

        if (!isUsableAutoStopDistance(distMeters)) {
          skippedFarStops.push(`${lineLabel}: la parada más cercana queda a ${distMeters} metros`);
          continue;
        }

        temporaryStops[codLinea] = closestStop.codigoParada;
        if (!stops[codLinea]) {
          stops[codLinea] = closestStop.codigoParada;
          assignedPermanent.push(stopText);
        } else {
          assignedTemporary.push(stopText);
        }
      }

      await updateUserConfig(chatId, {
        selectedStopsJson: JSON.stringify(stops),
        temporaryStopsJson: JSON.stringify(temporaryStops),
        currentLocationLat: lat,
        currentLocationLng: lng,
        currentLocationUpdatedAt: new Date()
      });

      if (assignedPermanent.length > 0) {
        responseText += 'Configuré estas paradas como habituales:\n';
        responseText += assignedPermanent.map(line => `- ${line}`).join('\n') + '\n\n';
      }
      if (assignedTemporary.length > 0) {
        responseText += 'Voy a usar esta ubicación como origen temporal para tus próximas consultas:\n';
        responseText += assignedTemporary.map(line => `- ${line}`).join('\n') + '\n\n';
        responseText += 'Tus paradas habituales no se modificaron.\n';
      }
      if (skippedFarStops.length > 0) {
        responseText += `No usé estas líneas porque no encontré una parada cercana a menos de ${MAX_AUTO_STOP_DISTANCE_METERS} metros:\n`;
        responseText += skippedFarStops.map(line => `- ${line}`).join('\n') + '\n\n';
        responseText += 'Si estás en otra zona, agregá una línea que pase cerca o decime tu destino para buscar alternativas.\n';
      }

      await bot.sendMessage(msg.chat.id, responseText);

      const pendingDestination = await getFreshPendingDestination(chatId);
      if (pendingDestination && Object.keys(temporaryStops).length > 0) {
        const recommendation = await recommendForDestination({
          telegramChatId: chatId,
          destinationQuery: pendingDestination
        });
        await sendBotResponse({
          bot,
          chatId,
          response: formatDestinationResponse(recommendation)
        });
      }

    } catch (e) {
      console.error('Error handling location:', e);
      bot.sendMessage(msg.chat.id, 'Ocurrió un error al procesar tu ubicación.');
    }
  });
}
