import type { TelegramRichResponse } from '../responseTypes.js';
import { formatProgressiveMessage, getPublicLineLabel } from '../presentation/presenter.js';

export function formatRecurringAlertResult(result: any): TelegramRichResponse[] {
  if (result?.success) {
    return [formatProgressiveMessage({
      icon: '🔔',
      title: 'Avisos recurrentes activados',
      subtitle: getPublicLineLabel({ code: result.codLinea, description: result.lineName }),
      facts: [`🚏 ${result.stopName}`, '🔁 Seguirán activos hasta que los detengas'],
      note: 'Para detenerlos: “No me avises más”.'
    })];
  }
  if (result?.error === 'STOP_REQUIRED') {
    return [formatProgressiveMessage({
      icon: '📍',
      title: 'Necesito una parada para activar los avisos',
      subtitle: getPublicLineLabel({ code: result.codLinea, description: result.lineName }),
      facts: ['Compartí tu ubicación desde Telegram o elegí una parada.'],
      note: 'Retomaré la activación automáticamente.'
    })];
  }
  if (result?.error === 'AMBIGUOUS_LINE') {
    return [formatProgressiveMessage({
      icon: '🚌',
      title: '¿Para cuál línea querés los avisos?',
      facts: (result.options ?? []).slice(0, 3).map((option: any, index: number) =>
        `${index + 1}. ${getPublicLineLabel({ code: option.codLinea, description: option.descripcion })}`
      ),
      note: 'Decime el nombre exacto y volveré a activarlos.'
    })];
  }
  const titles: Record<string, string> = {
    MISSING_LINE: 'Necesito saber qué línea querés monitorear',
    LINE_NOT_FOUND: 'No encontré esa línea',
    STOP_NOT_FOUND: 'No encontré la parada configurada'
  };
  return [formatProgressiveMessage({
    icon: '⚠️',
    title: titles[result?.error] ?? 'No pude activar los avisos',
    note: 'No quedó ninguna alerta recurrente activa.'
  })];
}
