import { getAhoraInfo } from '../services/nowService.js';
import { getFrequencyInfo } from '../services/frequencyService.js';
import { getNoWaitDecision } from '../services/noWaitService.js';
import { getPlanB } from '../services/planBService.js';
import { TelegramRichResponse } from './responseTypes.js';
import { formatNowResponse } from './formatters/nowFormatter.js';
import { formatNoWaitResponse } from './formatters/noWaitFormatter.js';
import { formatPlanBResponse } from './formatters/planBFormatter.js';
import { formatMapResponse } from './formatters/mapFormatter.js';
import { recommendForDestination } from '../services/destinationRecommendationService.js';
import { formatDestinationResponse } from './formatters/destinationFormatter.js';

export async function handleAhoraCommand(chatId: string): Promise<TelegramRichResponse[]> {
  const infos = await getAhoraInfo(chatId);
  return formatNowResponse(infos);
}

export async function handleMapaCommand(chatId: string): Promise<TelegramRichResponse[]> {
  const infos = await getAhoraInfo(chatId);
  return formatMapResponse(infos);
}

export async function handleFrecuenciaCommand(chatId: string, onlyToday: boolean): Promise<string[]> {
  const infos = await getFrequencyInfo(chatId, onlyToday);
  let msgs = [];

  for (const info of infos) {
    if (info.error) {
      msgs.push(`Línea ${info.codLinea || 'N/A'}: ${info.error}`);
      continue;
    }

    const lastPassages = info.lastPassages?.map(p => `- Int ${p.interno} a las ${p.time}`).join('\n') || '';

    msgs.push(`📊 Frecuencia ${info.isOnlyToday ? 'de Hoy' : 'Histórica'}
Línea: ${info.codLinea} | Parada: ${info.codParada}
Muestras válidas: ${info.validSamples}

Frecuencia Promedio: ${info.averageMins?.toFixed(1)} min
Frecuencia Mediana: ${info.medianMins?.toFixed(1)} min
Mínima: ${info.minMins?.toFixed(1)} min
Máxima: ${info.maxMins?.toFixed(1)} min

Últimas 5 pasadas:
${lastPassages}`);
  }

  return msgs;
}

export async function handleNoEsperarCommand(chatId: string): Promise<TelegramRichResponse[]> {
  const decisions = await getNoWaitDecision(chatId);
  return formatNoWaitResponse(decisions);
}

export async function handlePlanBCommand(chatId: string, testAhoraInfos?: any[]): Promise<TelegramRichResponse[]> {
  const result = await getPlanB(chatId, testAhoraInfos);
  return formatPlanBResponse(result);
}

export async function handleIrCommand(chatId: string, destinationQuery: string): Promise<TelegramRichResponse[]> {
  if (!destinationQuery) {
    return [{ text: 'Decime a dónde querés ir.\nEjemplo: /ir UCASal' }];
  }
  const rec = await recommendForDestination({ telegramChatId: chatId, destinationQuery });
  return formatDestinationResponse(rec);
}
