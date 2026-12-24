import { DestinationRecommendation } from '../../services/destinationRecommendationService.js';
import { TelegramRichResponse, TelegramInlineButton } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel } from '../presentation/presenter.js';

export function formatDestinationResponse(rec: DestinationRecommendation): TelegramRichResponse[] {
  // Manejo de casos de error o casos donde no hay botones extra
  if (rec.status === 'missing_user_config' || rec.status === 'destination_not_found' || rec.status === 'no_route_found' || rec.status === 'no_reliable_data') {
    return [formatProgressiveMessage({
      icon: rec.status === 'missing_user_config' ? '📍' : '⚠️',
      title: rec.status === 'missing_user_config' ? 'Falta configurar el origen' : 'No pude recomendar un viaje seguro',
      facts: [rec.message]
    })];
  }

  // Manejo de ambigüedad
  if (rec.status === 'ambiguous_destination' && rec.options) {
    return [formatProgressiveMessage({
      icon: '📍',
      title: 'Encontré varios destinos',
      facts: rec.options.slice(0, 3).map((opt, idx) => `${idx + 1}. ${opt.descripcionParada}`),
      note: 'Decime cuál querés usar.'
    })];
  }

  // Caso feliz: recommended
  if (rec.status === 'recommended') {
    const buttons: TelegramInlineButton[][] = [];
    const firstRow: TelegramInlineButton[] = [];

    // Botones de mapa
    if (rec.mapLinks?.bus) {
      firstRow.push({ text: '🚌 Ver colectivo', url: rec.mapLinks.bus });
    }
    if (rec.mapLinks?.stop) {
      firstRow.push({ text: '🚏 Ver parada', url: rec.mapLinks.stop });
    }
    if (rec.recommendedStop?.lat && rec.recommendedStop?.lng) {
      // Usar Google Maps genérico para la parada de destino si la tenemos
      firstRow.push({ 
        text: '📍 Ver destino', 
        url: `https://www.google.com/maps?q=${rec.recommendedStop.lat},${rec.recommendedStop.lng}` 
      });
    }

    if (firstRow.length > 0) {
      // Chunk it if too many in one row? Max usually 3-4.
      // We have max 3 here, should be fine.
      buttons.push(firstRow);
    }

    // Si hay riesgo alto o medio (o too_late desde noWait), sugerimos Plan B si lo amerita.
    // Aunque el prompt dice: "🅱️ Buscar Plan B, si la recomendación es riesgosa y el callback ya existe"
    // Sabemos que existe el callback AI_ACTION:PLANB.
    if (rec.riskLevel === 'high' || rec.riskLevel === 'medium') {
      buttons.push([{ text: '🅱️ Buscar Plan B', callback_data: 'AI_ACTION:PLANB' }]);
    }

    const lineLabel = getPublicLineLabel({
      code: rec.recommendedLine?.codLinea,
      description: rec.recommendedLine?.descripcionLinea
    });
    const facts: string[] = [];
    if (rec.etaMinutes !== undefined) facts.push(`🚌 Llega en ~${rec.etaMinutes} min`);
    if (rec.walkingTimeMinutes !== undefined) facts.push(`🚶 Caminás ${rec.walkingTimeMinutes} min`);
    if (rec.recommendedStop?.descripcionParada) facts.push(`📍 ${rec.recommendedStop.descripcionParada}`);
    const leaveNote = rec.recommendedLeaveInMinutes !== undefined
      ? `Salí en ~${Math.max(1, rec.recommendedLeaveInMinutes)} min`
      : 'Salí ahora';
    const originNote = rec.originType === 'current_location' ? 'desde tu ubicación actual' : 'desde tu parada configurada';
    return [formatProgressiveMessage({
      icon: '🧭',
      title: `Cómo llegar a ${rec.destinationQuery}`,
      subtitle: lineLabel,
      facts,
      warning: rec.warning,
      note: `${leaveNote} · ${originNote}`,
      buttons: buttons.length > 0 ? buttons : undefined
    })];
  }

  // Fallback
  return [formatProgressiveMessage({ icon: '💬', title: 'Resultado del viaje', facts: [rec.message] })];
}
