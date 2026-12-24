import { PlanBResult } from '../../services/planBService.js';
import { TelegramRichResponse, TelegramInlineButton } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel } from '../presentation/presenter.js';

function getLineLabel(line?: { codLinea?: string; descripcionLinea?: string }): string {
  return getPublicLineLabel({ code: line?.codLinea, description: line?.descripcionLinea });
}

export function formatPlanBResponse(result: PlanBResult): TelegramRichResponse[] {
  let responses: TelegramRichResponse[] = [];

  if (!result.hasPlanB) {
    responses.push(formatProgressiveMessage({
      icon: '🅱️',
      title: 'No encontré una alternativa mejor',
      facts: [result.message],
      note: 'Podés volver a consultar cuando cambien las posiciones.'
    }));
    return responses;
  }

  const rec = result.recommended!;
  
  let riskStr = 'desconocido';
  if (rec.riskLevel === 'low') riskStr = '🟢 bajo';
  if (rec.riskLevel === 'medium') riskStr = '🟡 medio';
  if (rec.riskLevel === 'high') riskStr = '🔴 alto';

  const facts: string[] = [];
  if (rec.etaMinutes !== undefined) facts.push(`🚌 Llega en ~${rec.etaMinutes} min`);
  if (rec.walkingTimeMinutes !== undefined) facts.push(`🚶 Caminás ${rec.walkingTimeMinutes} min`);
  if (rec.descripcionParada) facts.push(`🚏 ${rec.descripcionParada}`);
  const leaveNote = rec.recommendedLeaveInMinutes !== undefined
    ? `Te conviene salir en ~${rec.recommendedLeaveInMinutes} min · riesgo ${riskStr}`
    : `Riesgo ${riskStr}`;

  let buttons: TelegramInlineButton[][] = [];
  let mapRow: TelegramInlineButton[] = [];
  
  if (rec.mapLinks?.bus) {
    mapRow.push({ text: '🚌 Ver colectivo recomendado', url: rec.mapLinks.bus });
  }
  if (rec.mapLinks?.stop) {
    mapRow.push({ text: '🚏 Ver parada', url: rec.mapLinks.stop });
  }
  if (mapRow.length > 0) buttons.push(mapRow);

  if (result.alternatives && result.alternatives.length > 0) {
    buttons.push([{ text: '🔄 Ver alternativas', callback_data: 'AI_ACTION:PLANB_ALTERNATIVES' }]);
  }

  responses.push(formatProgressiveMessage({
    icon: '🅱️',
    title: 'Plan B recomendado',
    subtitle: getLineLabel(rec),
    facts,
    warning: rec.warning,
    note: leaveNote,
    buttons: buttons.length > 0 ? buttons : undefined
  }));

  return responses;
}

export function formatPlanBAlternativesResponse(result: PlanBResult): TelegramRichResponse[] {
  if (!result.hasPlanB || !result.alternatives || result.alternatives.length === 0) {
    return [{ text: 'No hay alternativas mejores para mostrar ahora.' }];
  }

  const facts: string[] = [];
  result.alternatives.slice(0, 3).forEach((alt, index) => {
    const eta = alt.etaMinutes !== undefined ? `~${alt.etaMinutes} min` : 'sin ETA fiable';
    const leave = alt.recommendedLeaveInMinutes !== undefined
      ? `salir en ~${alt.recommendedLeaveInMinutes} min`
      : alt.reason;
    facts.push(`${index + 1}. ${getLineLabel(alt)} · ${eta} · ${leave}`);
  });

  return [formatProgressiveMessage({ icon: '🔄', title: 'Alternativas disponibles', facts })];
}
