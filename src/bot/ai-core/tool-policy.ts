import * as storage from '../../storage/index.js';
import { normalizeText } from '../../utils/normalizer.js';
import type { ConversationTurnContext, NormalizedToolCall } from './types.js';
import { detectAlertPreferenceIntent, detectRecurringAlertActivationIntent } from '../intent-rules.js';

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsDifferentOrigin(text: string): boolean {
  const normalized = normalizeText(text);
  return [
    /\bno estoy\b/, /\botro barrio\b/, /\botro lugar\b/, /\botra zona\b/,
    /\bdesde donde estoy\b/, /\bdesde aca\b/, /\bestoy cerca\b/, /\bestoy por\b/
  ].some(pattern => pattern.test(normalized));
}

function explicitlyAvoidsChoosing(text: string): boolean {
  const normalized = normalizeText(text);
  return [
    /\bno se\b/, /\bcualquiera\b/, /\belegi vos\b/, /\belegi por mi\b/,
    /\bno me preguntes\b/, /\bel que sea\b/
  ].some(pattern => pattern.test(normalized));
}

function explicitlySelectsPresentedOption(text: string): boolean {
  const normalized = normalizeText(text);
  return /\b(primera|primer|segunda|segundo|tercera|tercero|cuarta|cuarto|opcion\s*[1-9]|esa|ese)\b/.test(normalized);
}

function explicitlyAffirms(text: string): boolean {
  const normalized = normalizeText(text).replace(/[.!?]+$/g, '').trim();
  return /^(si|confirm|confirmo|dale|correcto|de acuerdo|esta bien|ok|okay)$/.test(normalized);
}

function previousAssistantRequestedConfirmation(
  turnContext: ConversationTurnContext | undefined,
  targetValues: Array<string | null | undefined>,
  subject: 'linea' | 'parada'
): boolean {
  const previousText = [...(turnContext?.priorMessages ?? [])]
    .reverse()
    .find(message => message.role === 'assistant' && message.text?.trim())
    ?.text;
  if (!previousText) return false;
  const normalized = normalizeText(previousText);
  const mentionsTarget = targetValues
    .map(value => normalizeText(value ?? ''))
    .filter(Boolean)
    .some(value => normalized.includes(value));
  const asksForDecision = /\b(confirm|queres|seleccion|eleg|configur|registr|usar)\w*/.test(normalized);
  return mentionsTarget && asksForDecision && normalized.includes(subject);
}

function descriptionMatchesUserText(description: string, userText: string): boolean {
  const normalizedDescription = normalizeText(description);
  const normalizedText = normalizeText(userText);
  if (normalizedDescription && normalizedText.includes(normalizedDescription)) return true;
  const tokens = normalizedDescription.split(/\s+/).filter(token => token.length >= 4);
  const matches = tokens.filter(token => normalizedText.includes(token));
  return matches.length >= Math.min(2, tokens.length) && matches.length > 0;
}

export async function validateToolPolicy(
  chatId: string,
  userText: string,
  call: NormalizedToolCall,
  turnContext?: ConversationTurnContext
) {
  const state = await storage.getOrCreateUserConfig(chatId);
  const currentLocationFresh = Boolean(
    state.currentLocationUpdatedAt && Date.now() - state.currentLocationUpdatedAt.getTime() <= 2 * 60 * 60 * 1000
  );
  if (call.name === 'aplicarUbicacionActual') {
    const lat = Number(call.args.lat);
    const lng = Number(call.args.lng);
    const verified = turnContext?.verifiedLocation;
    if (!verified || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat - verified.lat) > 0.000001 || Math.abs(lng - verified.lng) > 0.000001) {
      return {
        allowed: false,
        result: { success: false, error: 'LOCATION_NOT_VERIFIED', message: 'La ubicación debe compartirse con el botón de Telegram.' }
      };
    }
  }
  const recurringActivationIntent = detectRecurringAlertActivationIntent(userText);
  if (['activarAlertasRecurrentes', 'monitorearAhora', 'reanudarAlertas'].includes(call.name) &&
    !recurringActivationIntent) {
    return {
      allowed: false,
      result: { success: false, error: 'EXPLICIT_RECURRING_ALERT_INTENT_REQUIRED' }
    };
  }
  if (call.name === 'activarAlertasRecurrentes' && recurringActivationIntent?.lineQuery && call.args.linea) {
    const requested = normalizeText(String(call.args.linea));
    const matches = await storage.searchLineas(recurringActivationIntent.lineQuery);
    const matchesRequest = requested === recurringActivationIntent.lineQuery || matches.some(line =>
      normalizeText(line.codLinea) === requested || normalizeText(line.descripcion) === requested
    );
    if (!matchesRequest) {
      return { allowed: false, result: { success: false, error: 'ALERT_LINE_NOT_EXPLICIT' } };
    }
  }
  if (call.name === 'pausarAlertas' && detectAlertPreferenceIntent(userText) !== 'pause_alerts') {
    return { allowed: false, result: { success: false, error: 'EXPLICIT_PAUSE_ALERTS_INTENT_REQUIRED' } };
  }
  const normalizedUserText = normalizeText(userText);
  if (call.name === 'setCaminata' && !(/\b(camin|caminar|caminata)\w*\b/.test(normalizedUserText) && /\b\d+(?:[.,]\d+)?\b/.test(normalizedUserText))) {
    return { allowed: false, result: { success: false, error: 'EXPLICIT_WALKING_TIME_REQUIRED' } };
  }
  if (call.name === 'setHorario' && !(/\b(hora|horario)\w*\b/.test(normalizedUserText) && /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(userText))) {
    return { allowed: false, result: { success: false, error: 'EXPLICIT_SCHEDULE_REQUIRED' } };
  }
  if (call.name === 'guardarSaldoManual' && !(/\bsaldo\b/.test(normalizedUserText) && /\b\d+(?:[.,]\d+)?\b/.test(normalizedUserText))) {
    return { allowed: false, result: { success: false, error: 'EXPLICIT_BALANCE_REQUIRED' } };
  }
  if (mentionsDifferentOrigin(userText) && !currentLocationFresh && [
    'consultarAhoraRico', 'mostrarMapa', 'modoNoEsperar', 'planBAutomatico', 'recomendarDestino'
  ].includes(call.name)) {
    return { allowed: false, result: { success: false, error: 'CURRENT_LOCATION_REQUIRED', message: 'Pedile al usuario su ubicación GPS actual.' } };
  }

  if (call.name === 'seleccionarLinea') {
    if (explicitlyAvoidsChoosing(userText)) {
      return { allowed: false, result: { success: false, error: 'LINE_SELECTION_NEEDS_CONFIRMATION' } };
    }
    const code = String(call.args.codLinea ?? '').trim();
    const line = code ? await storage.getLineaExacta(code) : null;
    if (!line) return { allowed: false, result: { success: false, error: 'LINE_NOT_FOUND' } };
    const normalizedText = normalizeText(userText);
    const exactCode = normalizeText(line.codLinea);
    const description = normalizeText(line.descripcion);
    const confirmedPreviousChoice = explicitlyAffirms(userText) && previousAssistantRequestedConfirmation(
      turnContext,
      [line.codLinea, line.descripcion],
      'linea'
    );
    const explicitlyNamed = new RegExp(`(^|\\s)${escapeRegExp(exactCode)}(\\s|$)`).test(normalizedText) ||
      (description && normalizedText.includes(description)) || explicitlySelectsPresentedOption(userText) || confirmedPreviousChoice;
    if (!explicitlyNamed) {
      return { allowed: false, result: { success: false, error: 'LINE_SELECTION_NEEDS_CONFIRMATION' } };
    }
  }

  if (call.name === 'setParada') {
    const selected = parseJson<string[]>(state.selectedLineCodesJson, []);
    const requestedLine = call.args.codLinea ? String(call.args.codLinea) : undefined;
    if (requestedLine && !selected.includes(requestedLine)) {
      return { allowed: false, result: { success: false, error: 'LINE_SELECTION_REQUIRED_BEFORE_STOP' } };
    }
    const stopCode = String(call.args.codParada ?? '').trim();
    const candidateLines = requestedLine ? [requestedLine] : selected;
    const stops = (await Promise.all(candidateLines.map(line => storage.getParada(line, stopCode)))).filter(Boolean);
    if (stops.length === 0) return { allowed: false, result: { success: false, error: 'STOP_NOT_FOUND' } };
    const confirmedPreviousChoice = explicitlyAffirms(userText) && stops.some(stop => previousAssistantRequestedConfirmation(
      turnContext,
      [stopCode, stop!.descripcionParada],
      'parada'
    ));
    const explicitlyNamed = normalizeText(userText).includes(normalizeText(stopCode)) ||
      stops.some(stop => descriptionMatchesUserText(stop!.descripcionParada, userText)) ||
      explicitlySelectsPresentedOption(userText) || confirmedPreviousChoice;
    if (!explicitlyNamed) {
      return { allowed: false, result: { success: false, error: 'STOP_SELECTION_NEEDS_CONFIRMATION' } };
    }
  }

  if (call.name === 'guardarTarjetaNatural') {
    const cardDigits = String(call.args.numero ?? '').replace(/\D/g, '');
    const userDigits = userText.replace(/\D/g, '');
    if (cardDigits.length < 8 || !userDigits.includes(cardDigits)) {
      return { allowed: false, result: { success: false, error: 'CARD_NUMBER_NOT_EXPLICIT' } };
    }
  }
  return { allowed: true as const };
}
