import * as storage from '../storage/index.js';
import { getAhoraInfo } from '../services/nowService.js';
import { getMapInfo } from '../services/mapService.js';
import { getFrequencyInfo } from '../services/frequencyService.js';
import { getUserManualBalances, saveUserManualBalance } from '../services/saldoManualService.js';
import { getUserCards, saveUserCard } from '../services/cardsService.js';
import { getNoWaitDecision } from '../services/noWaitService.js';
import { getPlanB } from '../services/planBService.js';
import { recommendForDestination } from '../services/destinationRecommendationService.js';
import { maskCardNumber } from '../utils/masking.js';
import { formatNowResponse } from './formatters/nowFormatter.js';
import { formatMapResponse } from './formatters/mapFormatter.js';
import { formatNoWaitResponse } from './formatters/noWaitFormatter.js';
import { formatPlanBResponse } from './formatters/planBFormatter.js';
import { formatDestinationResponse } from './formatters/destinationFormatter.js';
import { applySharedLocation } from '../services/locationAssignmentService.js';
import { findInternalByNumber, resumePendingBusWatch } from '../services/internalTrackingService.js';
import { formatBusWatchResult, formatInternalTrackingLookup } from './formatters/internalTrackingFormatter.js';
import { createLiveMapGrant } from '../security/live-map-grant.js';
import { loadConfig } from '../config/index.js';
import { formatLiveMapError, formatLiveMapReady } from './formatters/liveMapFormatter.js';
import { activateRecurringAlerts, pauseRecurringAlerts, resumePendingRecurringAlerts } from '../services/recurringAlertService.js';
import { formatRecurringAlertResult } from './formatters/recurringAlertFormatter.js';
import { TelegramRichResponse } from './responseTypes.js';
import {
  deleteAllUserData,
  listAuthorizedUsers,
  resolveUserReference,
  revokeUser
} from '../security/access-service.js';

import { normalizeText } from '../utils/normalizer.js';

export interface AssistantToolExecution {
  result: any;
  richResponse?: TelegramRichResponse[];
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function formatLineOption(linea: { codLinea: string; descripcion: string }) {
  return {
    codLinea: linea.codLinea,
    descripcion: linea.descripcion
  };
}

async function resolveLineaFromInput(input: string) {
  const exact = await storage.getLineaExacta(input);
  if (exact) return { status: 'ok' as const, codLinea: exact.codLinea, linea: exact };

  const matches = await storage.searchLineas(input);
  if (matches.length === 0) return { status: 'not_found' as const };
  if (matches.length === 1) {
    return { status: 'ok' as const, codLinea: matches[0].codLinea, linea: matches[0] };
  }

  const normalizedInput = normalizeText(input);
  const exactHumanMatches = matches.filter(m => {
    return normalizeText(m.descripcion) === normalizedInput || normalizeText(m.codLinea) === normalizedInput;
  });

  if (exactHumanMatches.length === 1) {
    return { status: 'ok' as const, codLinea: exactHumanMatches[0].codLinea, linea: exactHumanMatches[0] };
  }

  return {
    status: 'ambiguous' as const,
    options: matches.map(formatLineOption)
  };
}

async function getSelectedLineCodes(chatId: string): Promise<string[]> {
  const conf = await storage.getOrCreateUserConfig(chatId);
  return parseJson<string[]>(conf.selectedLineCodesJson, []);
}

async function appendSelectedLine(chatId: string, codLinea: string) {
  const conf = await storage.getOrCreateUserConfig(chatId);
  const lines = parseJson<string[]>(conf.selectedLineCodesJson, []);
  if (!lines.includes(codLinea)) lines.push(codLinea);
  await storage.updateUserConfig(chatId, {
    selectedLineCodesJson: JSON.stringify(lines),
    monitorAllLines: false
  });
}

async function resolveLineCodesForStopSearch(chatId: string, codLinea?: string): Promise<{ codLineas?: string[]; error?: any }> {
  if (codLinea) {
    const resolved = await resolveLineaFromInput(codLinea);
    if (resolved.status === 'ok') return { codLineas: [resolved.codLinea] };
    if (resolved.status === 'ambiguous') return { error: { error: 'AMBIGUOUS_LINE', opciones: resolved.options } };
    return { error: { error: 'LINE_NOT_FOUND' } };
  }

  const selected = await getSelectedLineCodes(chatId);
  if (selected.length === 0) {
    return { error: { error: 'MISSING_LINE', message: 'Primero necesito saber qué línea querés usar.' } };
  }
  return { codLineas: selected };
}

async function resolveLineForStopSet(chatId: string, codParada: string, codLinea?: string): Promise<{ codLinea?: string; error?: any }> {
  if (codLinea) {
    const resolved = await resolveLineaFromInput(codLinea);
    if (resolved.status === 'ok') return { codLinea: resolved.codLinea };
    if (resolved.status === 'ambiguous') return { error: { error: 'AMBIGUOUS_LINE', opciones: resolved.options } };
    return { error: { error: 'LINE_NOT_FOUND' } };
  }

  const selected = await getSelectedLineCodes(chatId);
  if (selected.length === 0) {
    return { error: { error: 'MISSING_LINE', message: 'Primero necesito saber qué línea querés usar.' } };
  }
  if (selected.length === 1) return { codLinea: selected[0] };

  const matchingLines = [];
  for (const selectedCodLinea of selected) {
    const parada = await storage.getParada(selectedCodLinea, codParada);
    if (parada) matchingLines.push(selectedCodLinea);
  }

  if (matchingLines.length === 1) return { codLinea: matchingLines[0] };
  if (matchingLines.length > 1) {
    return {
      error: {
        error: 'AMBIGUOUS_STOP_LINE',
        message: 'Esa parada existe en varias líneas configuradas. Necesito saber para qué línea es.',
        opciones: matchingLines
      }
    };
  }

  return {
    error: {
      error: 'STOP_NOT_FOUND',
      message: 'No encontré esa parada en tus líneas configuradas.'
    }
  };
}

function validateTime(horario: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(horario)) return false;
  const [h, m] = horario.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function maskCards(cards: any[]) {
  return cards.map(card => ({
    numeroTarjeta: maskCardNumber(card.numeroTarjeta),
    alias: card.alias ?? null,
    ...('saldoManual' in card ? { saldoManual: card.saldoManual } : {}),
    ...('fechaSaldoManual' in card ? { fechaSaldoManual: card.fechaSaldoManual } : {})
  }));
}

function toolError(name: string, error: any) {
  const message = error?.message || String(error);
  if (name === 'guardarSaldoManual') {
    if (message === 'NO_CARDS') {
      return {
        success: false,
        error: 'NO_CARDS',
        message: 'No pude guardar el saldo porque todavía no hay ninguna tarjeta guardada. Primero hay que guardar una tarjeta SAETA.'
      };
    }
    if (message === 'MULTIPLE_CARDS_SPECIFY_ONE') {
      return {
        success: false,
        error: 'MULTIPLE_CARDS_SPECIFY_ONE',
        message: 'No pude guardar el saldo porque hay varias tarjetas. Necesito que indiques alias o últimos dígitos.'
      };
    }
    if (message === 'CARD_NOT_FOUND') {
      return {
        success: false,
        error: 'CARD_NOT_FOUND',
        message: 'No encontré una tarjeta con ese alias o número.'
      };
    }
  }

  return { success: false, error: message };
}

export async function executeAssistantTool(chatId: string, name: string, args: any = {}): Promise<AssistantToolExecution> {
  try {
    if (name === 'reportarBloqueoDeSeguridad') {
      return { result: { success: true, message: 'Bloqueo reportado correctamente.' } };
    }

    if (name === 'buscarLineas') {
      const res = await storage.searchLineas(args.query ?? '');
      return { result: { results: res.map(formatLineOption) } };
    }

    if (name === 'seleccionarLinea') {
      const query = String(args.codLinea ?? args.query ?? '').trim();
      if (!query) return { result: { error: 'MISSING_LINE_QUERY' } };

      const resolved = await resolveLineaFromInput(query);
      if (resolved.status === 'ambiguous') {
        return { result: { error: 'AMBIGUOUS_LINE', opciones: resolved.options } };
      }
      if (resolved.status === 'not_found') {
        return { result: { error: 'LINE_NOT_FOUND' } };
      }

      await appendSelectedLine(chatId, resolved.codLinea);
      return {
        result: {
          success: true,
          codLinea: resolved.codLinea,
          descripcion: resolved.linea.descripcion
        }
      };
    }

    if (name === 'buscarParadas') {
      const lineResolution = await resolveLineCodesForStopSearch(chatId, args.codLinea);
      if (lineResolution.error) return { result: lineResolution.error };

      const results = [];
      for (const codLinea of lineResolution.codLineas ?? []) {
        const paradas = await storage.searchParadas(codLinea, args.query ?? '');
        results.push(...paradas.map(p => ({
          codLinea,
          codParada: p.codigoParada,
          descripcion: p.descripcionParada
        })));
      }

      return { result: { results: results.slice(0, 15) } };
    }

    if (name === 'setParada') {
      const codParada = String(args.codParada ?? '').trim();
      if (!codParada) return { result: { error: 'MISSING_STOP_CODE' } };

      const lineResolution = await resolveLineForStopSet(chatId, codParada, args.codLinea);
      if (lineResolution.error) return { result: lineResolution.error };

      const parada = await storage.getParada(lineResolution.codLinea!, codParada);
      if (!parada) return { result: { error: 'STOP_NOT_FOUND' } };

      const conf = await storage.getOrCreateUserConfig(chatId);
      const stops = parseJson<Record<string, string>>(conf.selectedStopsJson, {});
      stops[lineResolution.codLinea!] = codParada;
      await storage.updateUserConfig(chatId, {
        selectedStopsJson: JSON.stringify(stops)
      });

      return {
        result: {
          success: true,
          codLinea: lineResolution.codLinea,
          codParada,
          descripcion: parada.descripcionParada
        }
      };
    }

    if (name === 'setCaminata') {
      const minutos = Number(args.minutos);
      if (!Number.isFinite(minutos) || minutos <= 0 || minutos > 90) {
        return { result: { error: 'INVALID_WALKING_TIME' } };
      }
      await storage.updateUserConfig(chatId, { walkingTimeMinutes: minutos });
      return { result: { success: true, minutos } };
    }

    if (name === 'setHorario') {
      const horario = String(args.horario ?? args.hora ?? '').trim();
      if (!validateTime(horario)) return { result: { error: 'INVALID_TIME_FORMAT', expected: 'HH:mm' } };
      await storage.updateUserConfig(chatId, { targetTime: horario });
      return { result: { success: true, horario } };
    }

    if (name === 'getEstado') {
      const state = await storage.getOrCreateUserConfig(chatId);
      const selectedLineCodes = parseJson<string[]>(state.selectedLineCodesJson, []);
      const selectedStops = parseJson<Record<string, string>>(state.selectedStopsJson, {});
      const configuredLines = [];
      for (const codLinea of selectedLineCodes) {
        const linea = await storage.getLineaExacta(codLinea);
        const codParada = selectedStops[codLinea];
        const parada = codParada ? await storage.getParada(codLinea, codParada) : null;
        configuredLines.push({
          codLinea,
          descripcionLinea: linea?.descripcion,
          codParada,
          descripcionParada: parada?.descripcionParada
        });
      }
      return {
        result: {
          alertsPaused: state.alertsPaused,
          recurringAlertsEnabled: state.recurringAlertsEnabled,
          targetTime: state.targetTime,
          walkingTimeMinutes: state.walkingTimeMinutes,
          safetyMarginMinutes: state.safetyMarginMinutes,
          monitorAllLines: state.monitorAllLines,
          selectedLineCodes,
          selectedStops,
          configuredLines,
          hasCurrentLocation: Boolean((state as any).currentLocationUpdatedAt),
          temporaryStops: parseJson<Record<string, string>>((state as any).temporaryStopsJson, {})
        }
      };
    }

    if (name === 'activarAlertasRecurrentes') {
      const result = await activateRecurringAlerts(chatId, args.linea ? String(args.linea) : undefined);
      return { result, richResponse: formatRecurringAlertResult(result) };
    }

    if (name === 'monitorearAhora') {
      const result = await activateRecurringAlerts(chatId);
      if (result.success) await storage.updateUserConfig(chatId, { targetTime: null });
      return { result, richResponse: formatRecurringAlertResult(result) };
    }

    if (name === 'pausarAlertas') {
      const result = await pauseRecurringAlerts(chatId);
      return { result: { ...result, message: 'Alertas pausadas.' } };
    }

    if (name === 'reanudarAlertas') {
      const result = await activateRecurringAlerts(chatId);
      return { result, richResponse: formatRecurringAlertResult(result) };
    }

    if (name === 'consultarETA' || name === 'consultarAhoraRico') {
      let targetLineCode: string | undefined;
      if (args.linea) {
        const resolved = await resolveLineaFromInput(String(args.linea));
        if (resolved.status === 'ok') {
          targetLineCode = resolved.codLinea;
        } else if (resolved.status === 'ambiguous') {
          return { result: { error: 'AMBIGUOUS_LINE', opciones: resolved.options } };
        } else {
          return { result: { error: 'LINE_NOT_FOUND' } };
        }
      }
      const data = await getAhoraInfo(chatId, targetLineCode);
      return { result: { results: data }, richResponse: formatNowResponse(data) };
    }

    if (name === 'rastrearInterno') {
      let candidateLines = await getSelectedLineCodes(chatId);
      if (args.linea) {
        const requestedLine = await resolveLineaFromInput(String(args.linea));
        if (requestedLine.status === 'ok') candidateLines = [requestedLine.codLinea];
      }
      let lookup = await findInternalByNumber(args.interno, candidateLines);
      if (lookup.status === 'ambiguous' && args.linea) {
        const resolved = await resolveLineaFromInput(String(args.linea));
        if (resolved.status === 'ok') {
          const option = lookup.options.find(item => item.codLinea === resolved.codLinea);
          if (option) lookup = { status: 'found', interno: lookup.interno, option };
        }
      }
      return { result: lookup, richResponse: formatInternalTrackingLookup(lookup) };
    }

    if (name === 'mostrarMapa') {
      const data = await getMapInfo(chatId);
      return { result: { results: data }, richResponse: formatMapResponse(data) };
    }

    if (name === 'mostrarMapaLinea') {
      const resolved = await resolveLineaFromInput(String(args.linea ?? ''));
      if (resolved.status === 'ambiguous') {
        return { result: { success: false, error: 'AMBIGUOUS_LINE', options: resolved.options }, richResponse: formatLiveMapError('AMBIGUOUS_LINE', resolved.options) };
      }
      if (resolved.status === 'not_found') {
        return { result: { success: false, error: 'LINE_NOT_FOUND' }, richResponse: formatLiveMapError('LINE_NOT_FOUND') };
      }
      const baseUrl = loadConfig().publicBaseUrl;
      if (!baseUrl) {
        return { result: { success: false, error: 'LIVE_MAP_URL_NOT_CONFIGURED' }, richResponse: formatLiveMapError('LIVE_MAP_URL_NOT_CONFIGURED') };
      }
      const grant = createLiveMapGrant({ chatId, codLinea: resolved.codLinea });
      const url = `${baseUrl.replace(/\/$/, '')}/mapa?grant=${encodeURIComponent(grant)}`;
      return {
        result: { success: true, lineName: resolved.linea.descripcion, expiresInMinutes: 30 },
        richResponse: formatLiveMapReady({ codLinea: resolved.codLinea, lineName: resolved.linea.descripcion, url })
      };
    }

    if (name === 'consultarFrecuencia') {
      return { result: { results: await getFrequencyInfo(chatId, false) } };
    }

    if (name === 'consultarFrecuenciaHoy') {
      return { result: { results: await getFrequencyInfo(chatId, true) } };
    }

    if (name === 'consultarSaldoManual') {
      const data = await getUserManualBalances(chatId);
      return { result: { balances: maskCards(data) } };
    }

    if (name === 'guardarSaldoManual') {
      const data = await saveUserManualBalance(chatId, args.monto, args.tarjeta);
      return { result: { success: true, tarjeta: maskCardNumber(data.numeroTarjeta), amount: data.amount } };
    }

    if (name === 'listarTarjetas') {
      return { result: { tarjetas: maskCards(await getUserCards(chatId)) } };
    }

    if (name === 'guardarTarjetaNatural') {
      const normalized = await saveUserCard(chatId, args.numero, args.alias);
      return { result: { success: true, numero: maskCardNumber(normalized) } };
    }

    if (name === 'aplicarUbicacionActual') {
      const location = await applySharedLocation(chatId, Number(args.lat), Number(args.lng));
      const resumedWatch = location.success ? await resumePendingBusWatch(chatId) : null;
      const resumedRecurringAlerts = location.success ? await resumePendingRecurringAlerts(chatId) : null;
      const richResponse = [
        ...(resumedWatch ? formatBusWatchResult(resumedWatch) : []),
        ...(resumedRecurringAlerts ? formatRecurringAlertResult(resumedRecurringAlerts) : [])
      ];
      return {
        result: { ...location, resumedWatch, resumedRecurringAlerts },
        richResponse: richResponse.length ? richResponse : undefined
      };
    }

    if (name === 'borrarTarjetaNatural') {
      const reference = String(args.tarjeta ?? '').trim().toLowerCase();
      const cards = await getUserCards(chatId);
      const matches = cards.filter(card =>
        card.numeroTarjeta === reference.replace(/\D/g, '') ||
        card.numeroTarjeta.endsWith(reference.replace(/\D/g, '')) ||
        card.alias?.toLowerCase() === reference
      );
      if (matches.length !== 1) {
        return { result: { success: false, error: matches.length > 1 ? 'AMBIGUOUS_CARD' : 'CARD_NOT_FOUND' } };
      }
      const { deleteUserCard } = await import('../services/cardsService.js');
      await deleteUserCard(chatId, matches[0].numeroTarjeta);
      return { result: { success: true, tarjeta: maskCardNumber(matches[0].numeroTarjeta) } };
    }

    if (name === 'modoNoEsperar') {
      const decisions = await getNoWaitDecision(chatId);
      return { result: { decisions }, richResponse: formatNoWaitResponse(decisions) };
    }

    if (name === 'planBAutomatico') {
      const data = await getPlanB(chatId);
      return { result: data, richResponse: formatPlanBResponse(data) };
    }

    if (name === 'recomendarDestino') {
      const data = await recommendForDestination({ telegramChatId: chatId, destinationQuery: args.destinationQuery });
      return { result: data, richResponse: formatDestinationResponse(data) };
    }

    if (name === 'listarUsuariosAutorizados') {
      return { result: { success: true, users: await listAuthorizedUsers() } };
    }

    if (name === 'revocarUsuario' || name === 'eliminarDatosUsuario') {
      const resolved = await resolveUserReference(String(args.usuario ?? ''));
      if (resolved.status !== 'ok') return { result: { success: false, error: resolved.status.toUpperCase(), ...resolved } };
      if (name === 'revocarUsuario') {
        const user = await revokeUser(chatId, resolved.user.telegramChatId);
        return { result: { success: true, user: { username: user.telegramUsername, displayName: user.telegramDisplayName }, deleteAfter: user.deleteAfter } };
      }
      await deleteAllUserData(chatId, resolved.user.telegramChatId);
      return { result: { success: true } };
    }

    if (name === 'eliminarMisDatos') {
      await deleteAllUserData(chatId, chatId);
      return { result: { success: true } };
    }

    return { result: { error: 'UNKNOWN_TOOL', tool: name } };
  } catch (e: any) {
    return { result: toolError(name, e) };
  }
}
