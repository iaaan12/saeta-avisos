import {
  getLineaExacta,
  getOrCreateUserConfig,
  getParada,
  searchLineas,
  updateUserConfig
} from '../storage/index.js';
import { getEffectiveStopForLine } from './nowService.js';
import { normalizeText } from '../utils/normalizer.js';

const PENDING_TTL_MS = 30 * 60 * 1000;

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function lineOption(line: { codLinea: string; descripcion: string }) {
  return { codLinea: line.codLinea, descripcion: line.descripcion };
}

async function resolveLine(chatId: string, lineQuery?: string) {
  if (lineQuery?.trim()) {
    const exact = await getLineaExacta(lineQuery.trim());
    if (exact) return { status: 'ok' as const, line: exact };
    const matches = await searchLineas(lineQuery.trim());
    const normalizedQuery = normalizeText(lineQuery);
    const exactHumanMatches = matches.filter(line =>
      normalizeText(line.codLinea) === normalizedQuery || normalizeText(line.descripcion) === normalizedQuery
    );
    if (exactHumanMatches.length === 1) return { status: 'ok' as const, line: exactHumanMatches[0] };
    if (matches.length === 1) return { status: 'ok' as const, line: matches[0] };
    if (matches.length > 1) return { status: 'ambiguous' as const, options: matches.map(lineOption) };
    return { status: 'not_found' as const };
  }

  const state = await getOrCreateUserConfig(chatId);
  const selected = parseJson<string[]>(state.selectedLineCodesJson, []);
  if (selected.length === 0) return { status: 'missing' as const };
  if (selected.length > 1) {
    const lines = (await Promise.all(selected.map(code => getLineaExacta(code)))).filter(Boolean);
    return { status: 'ambiguous' as const, options: lines.map(line => lineOption(line!)) };
  }
  const line = await getLineaExacta(selected[0]);
  return line ? { status: 'ok' as const, line } : { status: 'not_found' as const };
}

export async function activateRecurringAlerts(chatId: string, lineQuery?: string) {
  const resolved = await resolveLine(chatId, lineQuery);
  if (resolved.status !== 'ok') {
    return {
      success: false as const,
      error: resolved.status === 'ambiguous' ? 'AMBIGUOUS_LINE' : resolved.status === 'missing' ? 'MISSING_LINE' : 'LINE_NOT_FOUND',
      options: 'options' in resolved ? resolved.options : undefined
    };
  }

  let state = await getOrCreateUserConfig(chatId);
  const selected = parseJson<string[]>(state.selectedLineCodesJson, []);
  if (!selected.includes(resolved.line.codLinea)) {
    selected.push(resolved.line.codLinea);
    state = await updateUserConfig(chatId, { selectedLineCodesJson: JSON.stringify(selected), monitorAllLines: false });
  }
  const effectiveStop = getEffectiveStopForLine(state, resolved.line.codLinea);
  if (!effectiveStop.codParada) {
    await updateUserConfig(chatId, {
      recurringAlertsEnabled: false,
      alertsPaused: true,
      pendingRecurringAlertLine: resolved.line.codLinea,
      pendingRecurringAlertUpdatedAt: new Date()
    });
    return {
      success: false as const,
      error: 'STOP_REQUIRED',
      pending: true,
      codLinea: resolved.line.codLinea,
      lineName: resolved.line.descripcion
    };
  }

  const stop = await getParada(resolved.line.codLinea, effectiveStop.codParada);
  if (!stop) {
    return { success: false as const, error: 'STOP_NOT_FOUND' };
  }
  await updateUserConfig(chatId, {
    recurringAlertsEnabled: true,
    alertsPaused: false,
    pendingRecurringAlertLine: null,
    pendingRecurringAlertUpdatedAt: null
  });
  return {
    success: true as const,
    alertsPaused: false,
    recurringAlertsEnabled: true,
    codLinea: resolved.line.codLinea,
    lineName: resolved.line.descripcion,
    codParada: stop.codigoParada,
    stopName: stop.descripcionParada,
    originType: effectiveStop.originType
  };
}

export async function resumePendingRecurringAlerts(chatId: string) {
  const state = await getOrCreateUserConfig(chatId);
  if (!state.pendingRecurringAlertLine || !state.pendingRecurringAlertUpdatedAt) return null;
  if (Date.now() - state.pendingRecurringAlertUpdatedAt.getTime() > PENDING_TTL_MS) {
    await updateUserConfig(chatId, { pendingRecurringAlertLine: null, pendingRecurringAlertUpdatedAt: null });
    return null;
  }
  return activateRecurringAlerts(chatId, state.pendingRecurringAlertLine);
}

export async function pauseRecurringAlerts(chatId: string) {
  await updateUserConfig(chatId, {
    recurringAlertsEnabled: false,
    alertsPaused: true,
    pendingRecurringAlertLine: null,
    pendingRecurringAlertUpdatedAt: null
  });
  return { success: true as const, alertsPaused: true, recurringAlertsEnabled: false };
}
