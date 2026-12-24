import { AhoraInfo } from '../../services/nowService.js';
import { TelegramRichResponse, TelegramInlineButton } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel, recurringAlertHint } from '../presentation/presenter.js';

export function formatMapResponse(infos: AhoraInfo[]): TelegramRichResponse[] {
  const responses: TelegramRichResponse[] = [];

  for (const info of infos) {
    const lineLabel = getPublicLineLabel({ code: info.codLinea, description: info.descripcionLinea });
    if (info.error) {
      responses.push(formatProgressiveMessage({ icon: '⚠️', title: 'No pude abrir el mapa', subtitle: lineLabel, facts: [info.error] }));
      continue;
    }

    if (info.noBuses) {
      responses.push(formatProgressiveMessage({ icon: '🗺️', title: 'No hay colectivos para mostrar', subtitle: lineLabel, note: 'Probá de nuevo en unos minutos.' }));
      continue;
    }

    let buttons: TelegramInlineButton[][] = [];
    let row: TelegramInlineButton[] = [];

    if (info.busLat && info.busLng) {
      row.push({ text: '🚌 Ver colectivo', url: `https://www.google.com/maps?q=${info.busLat},${info.busLng}` });
    }
    if (info.paradaLat && info.paradaLng) {
      row.push({ text: '🚏 Ver parada', url: `https://www.google.com/maps?q=${info.paradaLat},${info.paradaLng}` });
    }
    if (row.length > 0) buttons.push(row);

    responses.push(formatProgressiveMessage({
      icon: '🗺️',
      title: 'Mapa disponible',
      subtitle: lineLabel,
      facts: info.interno ? [`🆔 Interno ${info.interno}`] : undefined,
      note: `Abrí una opción para verla en Google Maps. ${recurringAlertHint(lineLabel)}`,
      buttons: buttons.length > 0 ? buttons : undefined
    }));
  }

  return responses;
}
