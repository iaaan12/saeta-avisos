import type { InternalTrackingLookup } from '../../services/internalTrackingService.js';
import { formatProgressiveMessage, getPublicLineLabel, recurringAlertHint } from '../presentation/presenter.js';
import type { TelegramRichResponse } from '../responseTypes.js';

function ageSeconds(date: Date) {
  return Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
}

export function formatInternalTrackingLookup(lookup: InternalTrackingLookup): TelegramRichResponse[] {
  if (lookup.status === 'not_found') {
    return [formatProgressiveMessage({
      icon: '🔎',
      title: `No encontré el interno ${lookup.interno || 'indicado'}`,
      facts: ['No está transmitiendo una posición reciente.'],
      note: 'Revisá el número o probá nuevamente en unos minutos.'
    })];
  }
  if (lookup.status === 'ambiguous') {
    return [formatProgressiveMessage({
      icon: '🚌',
      title: `El interno ${lookup.interno} aparece en varias líneas`,
      facts: lookup.options.slice(0, 3).map((option, index) =>
        `${index + 1}. ${getPublicLineLabel({ code: option.codLinea, description: option.lineName })}`
      ),
      note: 'Decime cuál querés rastrear.'
    })];
  }

  const option = lookup.option;
  const lineLabel = getPublicLineLabel({ code: option.codLinea, description: option.lineName });
  const buttons = [[
    { text: '🗺️ Ver en el mapa', url: `https://www.google.com/maps?q=${option.lat},${option.lng}` },
    { text: '🔔 Avisarme cuando esté cerca', callback_data: `BUS_WATCH_START:${option.codLinea}:${option.interno}` }
  ]];
  return [formatProgressiveMessage({
    icon: '🚌',
    title: `Interno ${option.interno}`,
    subtitle: lineLabel,
    facts: ['📍 En recorrido', option.nextStop ? `🧭 Próxima parada: ${option.nextStop}` : '🧭 Próxima parada sin informar'],
    note: `En vivo · actualizado hace ${ageSeconds(option.updatedAt)} s. ${recurringAlertHint(lineLabel)}`,
    buttons
  })];
}

export function formatBusWatchResult(result: any): TelegramRichResponse[] {
  if (result?.success) {
    return [formatProgressiveMessage({
      icon: '🔔',
      title: `Seguimiento activado para el interno ${result.watch.interno}`,
      subtitle: getPublicLineLabel({ code: result.watch.codLinea, description: result.lineName }),
      facts: [`🚏 Te avisaré cerca de ${result.stopName}`, '⏱️ Aviso cuando falten ~5 min'],
      note: 'El seguimiento vence automáticamente.',
      buttons: [[{ text: 'Cancelar seguimiento', callback_data: `BUS_WATCH_CANCEL:${result.watch.id}` }]]
    })];
  }
  const messages: Record<string, { title: string; fact: string; note?: string }> = {
    CURRENT_LOCATION_REQUIRED: {
      title: 'Necesito tu ubicación actual',
      fact: 'Compartila desde Telegram para calcular dónde avisarte.',
      note: 'Retomaré este seguimiento cuando la reciba.'
    },
    BUS_NOT_LIVE: { title: 'El interno dejó de transmitir', fact: 'No puedo activar un aviso sin una posición reciente.' },
    NO_APPROACHING_STOP_NEAR_LOCATION: { title: 'No encontré una parada útil cerca', fact: 'Ese interno ya pasó o la línea no se acerca a tu ubicación actual.' },
    ACCESS_DENIED: { title: 'Acceso no autorizado', fact: 'No puedo activar seguimientos para este usuario.' }
  };
  const message = messages[result?.error] ?? { title: 'No pude activar el seguimiento', fact: 'Probá nuevamente en un momento.' };
  return [formatProgressiveMessage({ icon: '⚠️', title: message.title, facts: [message.fact], note: message.note })];
}
