import { formatProgressiveMessage, getPublicLineLabel, recurringAlertHint } from '../presentation/presenter.js';
import type { TelegramRichResponse } from '../responseTypes.js';

export function formatLiveMapReady(input: { codLinea: string; lineName: string; url: string }): TelegramRichResponse[] {
  const lineLabel = getPublicLineLabel({ code: input.codLinea, description: input.lineName });
  return [formatProgressiveMessage({
    icon: '🗺️',
    title: 'Mapa en vivo listo',
    subtitle: lineLabel,
    facts: ['🚌 Muestra todos los internos activos', '🔄 Se actualiza cada 20 segundos'],
    note: `El acceso es temporal. ${recurringAlertHint(lineLabel)}`,
    buttons: [[{ text: 'Abrir mapa en vivo', web_app: { url: input.url } }]]
  })];
}

export function formatLiveMapError(error: string, options?: Array<{ descripcion: string }>): TelegramRichResponse[] {
  if (error === 'AMBIGUOUS_LINE' && options?.length) {
    return [formatProgressiveMessage({
      icon: '🚌',
      title: 'Encontré varias líneas',
      facts: options.slice(0, 3).map((option, index) => `${index + 1}. ${option.descripcion}`),
      note: 'Decime cuál querés ver en el mapa.'
    })];
  }
  return [formatProgressiveMessage({
    icon: '⚠️',
    title: error === 'LINE_NOT_FOUND' ? 'No encontré esa línea' : 'El mapa en vivo no está disponible',
    facts: [error === 'LINE_NOT_FOUND' ? 'Probá con su nombre habitual.' : 'Falta configurar la dirección pública segura del mapa.']
  })];
}
