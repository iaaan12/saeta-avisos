import { normalizeText } from '../utils/normalizer.js';

export type AlertPreferenceIntent = 'pause_alerts' | 'resume_alerts';
export interface RecurringAlertActivationIntent {
  active: true;
  lineQuery?: string;
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some(pattern => pattern.test(text));
}

export function detectAlertPreferenceIntent(text: string): AlertPreferenceIntent | null {
  const normalized = normalizeText(text);
  if (!normalized) return null;

  const hasNotificationTopic = hasAny(normalized, [
    /\balertas?\b/,
    /\bavis\w*\b/,
    /\bavisos?\b/,
    /\bnotidicaciones?\b/,
    /\bnotificaciones?\b/,
    /\bmensajes?\b/,
    /\brecordatorios?\b/
  ]);

  const pauseRequest = hasAny(normalized, [
    /\bno me avis(es|en)?\b/,
    /\bno quiero (recibir )?(mas )?(avisos?|alertas?|notificaciones?|notidicaciones?|mensajes?)\b/,
    /\bdeja(me)? de (avisar|mandar|enviar)\b/,
    /\bpara(r)? (los |las )?(avisos?|alertas?|notificaciones?|notidicaciones?|mensajes?)\b/,
    /\bpausa(r)? (los |las )?(avisos?|alertas?|notificaciones?|notidicaciones?|mensajes?)\b/,
    /\bcancela(r)? (los |las )?(avisos?|alertas?|notificaciones?|notidicaciones?|mensajes?)\b/,
    /\bsuspende(r)? (los |las )?(avisos?|alertas?|notificaciones?|notidicaciones?|mensajes?)\b/
  ]);

  if (pauseRequest && hasNotificationTopic) return 'pause_alerts';

  const resumeRequest = hasAny(normalized, [
    /\b(reanuda(r)?|activa(r)?|habilita(r)?) (los |las )?(avisos?|alertas?|notificaciones?|mensajes?)\b/,
    /\bquiero (volver a )?recibir (avisos?|alertas?|notificaciones?|mensajes?)\b/,
    /\bavisame\b/,
    /\bvolv(e|er) a avisarme\b/
  ]);

  if (resumeRequest && hasNotificationTopic) return 'resume_alerts';

  return null;
}

export function detectRecurringAlertActivationIntent(text: string): RecurringAlertActivationIntent | null {
  const normalized = normalizeText(text);
  if (!normalized || detectAlertPreferenceIntent(text) === 'pause_alerts') return null;
  if (/\b(interno|coche|colectivo)\s*(nro|numero)?\s*[a-z0-9-]{1,24}\b/.test(normalized)) return null;

  const explicitActivation = [
    /\bavisame\b/,
    /\b(recordame|recuerdame)\b/,
    /\b(monitorea|monitorear|monitoreame)\b/,
    /\b(activa|activar|habilita|habilitar|reanuda|reanudar)\b.*\b(alertas?|avisos?|notificaciones?)\b/,
    /\bquiero\b.*\brecibir\b.*\b(alertas?|avisos?|notificaciones?)\b/
  ].some(pattern => pattern.test(normalized));
  if (!explicitActivation) return null;

  const lineMatch = normalized.match(/\b(?:linea\s+|de\s+la\s+|la\s+)(\d{1,3}[a-z]?)\b/);
  return { active: true, ...(lineMatch?.[1] ? { lineQuery: lineMatch[1] } : {}) };
}
