import { NoWaitDecision } from '../../services/noWaitService.js';
import { TelegramRichResponse, TelegramInlineButton } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel } from '../presentation/presenter.js';

export function formatNoWaitResponse(decisions: NoWaitDecision[]): TelegramRichResponse[] {
  const responses: TelegramRichResponse[] = [];

  for (let i = 0; i < decisions.length; i++) {
    const dec = decisions[i];
    const lineLabel = getPublicLineLabel({ code: dec.codLinea, description: dec.descripcionLinea });
    const titles: Record<NoWaitDecision['status'], { icon: string; title: string }> = {
      wait_home: { icon: '⏳', title: 'Todavía podés esperar' },
      leave_now: { icon: '🚶', title: 'Salí ahora' },
      leave_urgent: { icon: '🏃', title: 'Salí ya' },
      too_late: { icon: '⚠️', title: 'Necesitás otra opción' },
      no_reliable_data: { icon: '⚠️', title: 'No hay datos fiables' },
      missing_config: { icon: '📍', title: 'Falta configurar el viaje' }
    };
    const heading = titles[dec.status];
    const facts: string[] = [];
    if (dec.etaMinutes !== undefined) facts.push(`🚌 Llega en ~${dec.etaMinutes} min`);
    if (dec.walkingTimeMinutes !== undefined) facts.push(`🚶 Caminás ${dec.walkingTimeMinutes} min`);
    if (dec.recommendedLeaveInMinutes !== undefined) facts.push(`⏱️ Salí en ~${dec.recommendedLeaveInMinutes} min`);
    if (facts.length === 0 && dec.message) facts.push(dec.message);

    let buttons: TelegramInlineButton[][] = [];
    let row: TelegramInlineButton[] = [];

    // Map buttons
    if (dec.status === 'wait_home' || dec.status === 'leave_now' || dec.status === 'leave_urgent') {
      if (dec.mapLinks?.bus) {
        row.push({ text: '🚌 Ver colectivo', url: dec.mapLinks.bus });
      }
      if (dec.mapLinks?.stop) {
        row.push({ text: '🚏 Ver parada', url: dec.mapLinks.stop });
      }
      if (row.length > 0) buttons.push(row);
      
      // Add Plan B button if leave_urgent
      if (dec.status === 'leave_urgent') {
        buttons.push([{ text: '🅱️ Buscar Plan B', callback_data: 'AI_ACTION:PLANB' }]);
      }
    } else if (dec.status === 'too_late' || dec.status === 'no_reliable_data') {
      // If too late or no reliable data, they might need a Plan B
      buttons.push([{ text: '🅱️ Buscar Plan B', callback_data: 'AI_ACTION:PLANB' }]);
    }

    responses.push(formatProgressiveMessage({
      icon: heading.icon,
      title: heading.title,
      subtitle: lineLabel,
      facts,
      warning: dec.warning,
      note: dec.originType === 'current_location' ? 'Calculado desde tu ubicación actual' : undefined,
      buttons: buttons.length > 0 ? buttons : undefined
    }));
  }

  return responses;
}
