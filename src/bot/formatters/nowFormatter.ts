import { AhoraInfo } from '../../services/nowService.js';
import { TelegramRichResponse, TelegramInlineButton } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel, recurringAlertHint } from '../presentation/presenter.js';

export function formatNowResponse(infos: AhoraInfo[]): TelegramRichResponse[] {
  const responses: TelegramRichResponse[] = [];

  for (const info of infos) {
    const lineLabel = getPublicLineLabel({ code: info.codLinea, description: info.descripcionLinea });
    if (info.error) {
      if (!info.codLinea) {
        responses.push(formatProgressiveMessage({ icon: '🚌', title: 'Necesito saber qué línea usás', facts: ['Decime qué colectivo querés tomar.'] }));
      } else if (info.error.toLowerCase().includes('falta configurar')) {
        responses.push(formatProgressiveMessage({ icon: '📍', title: 'Necesito tu ubicación', subtitle: lineLabel, facts: ['Mandámela por Telegram para elegir la parada más cercana.'] }));
      } else {
        responses.push(formatProgressiveMessage({ icon: '⚠️', title: 'No pude calcular la llegada', subtitle: lineLabel, facts: [info.error] }));
      }
      continue;
    }

    if (info.noBuses) {
      responses.push(formatProgressiveMessage({ icon: '🚌', title: 'No hay colectivos transmitiendo', subtitle: lineLabel, note: 'Probá de nuevo en unos minutos.' }));
      continue;
    }

    const facts: string[] = [];
    if (Number.isFinite(info.etaMinutes)) facts.push(`🚌 Llega en ~${info.etaMinutes} min${info.isPredicted ? ' (estimado)' : ''}`);
    if (info.paradaName) facts.push(`🚏 ${info.paradaName}`);
    if (info.interno) facts.push(`🆔 Interno ${info.interno}`);
    const noteParts = [
      info.originType === 'current_location' ? 'Desde tu ubicación actual' : null,
      Number.isFinite(info.secondsSinceChanged) ? `actualizado hace ${Math.max(0, Math.round(info.secondsSinceChanged!))} s` : null
    ].filter(Boolean);
    const warning = info.freshness === 'stale' || info.freshness === 'very_stale'
      ? 'La posición no se actualiza en tiempo real; la llegada es estimada.'
      : undefined;
    
    let buttons: TelegramInlineButton[][] = [];
    let row: TelegramInlineButton[] = [];

    if (info.busLat && info.busLng) {
      row.push({ text: '🚌 Ver colectivo', url: `https://www.google.com/maps?q=${info.busLat},${info.busLng}` });
    }
    if (info.paradaLat && info.paradaLng) {
      row.push({ text: '🚏 Ver parada', url: `https://www.google.com/maps?q=${info.paradaLat},${info.paradaLng}` });
    }
    if (row.length > 0) buttons.push(row);

    // Botón de Plan B si el estado es malo (ETA alto o confianza baja) - Opcional según lógica
    if (info.etaMinutes !== undefined && info.etaMinutes <= 3) {
      buttons.push([{ text: '🅱️ Buscar Plan B', callback_data: 'AI_ACTION:PLANB' }]);
    } else if (info.confidence === 'unreliable' || info.freshness === 'very_stale') {
       buttons.push([{ text: '🅱️ Buscar Plan B', callback_data: 'AI_ACTION:PLANB' }]);
    }

    responses.push(formatProgressiveMessage({
      icon: '🚌',
      title: 'Próximo colectivo',
      subtitle: lineLabel,
      facts,
      warning,
      note: `${noteParts.length ? noteParts.join(' · ') : 'Datos en vivo'}. ${recurringAlertHint(lineLabel)}`,
      buttons: buttons.length > 0 ? buttons : undefined
    }));
  }

  return responses;
}
