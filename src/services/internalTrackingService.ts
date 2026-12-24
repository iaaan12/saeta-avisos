import * as turf from '@turf/turf';
import type { BusPosition, Parada } from '@prisma/client';
import {
  createOrRefreshBusWatch,
  getLineaExacta,
  getOrCreateUserConfig,
  getParadasLinea,
  getRecentPositionsByInternal,
  getRouteNodes,
  updateUserConfig
} from '../storage/index.js';
import { getRouteProgressKm } from '../eta/route-progress.js';
import { isUsableAutoStopDistance } from '../bot/location-utils.js';
import { isAuthorized } from '../security/access-service.js';
import { fetchPosicionesLinea } from '../saeta-client/index.js';

export const INTERNAL_POSITION_FRESH_MS = 2 * 60 * 1000;
export const CURRENT_LOCATION_FRESH_MS = 2 * 60 * 60 * 1000;
export const PENDING_BUS_WATCH_TTL_MS = 30 * 60 * 1000;
export const BUS_WATCH_DURATION_MS = 2 * 60 * 60 * 1000;

export interface InternalTrackingOption {
  codLinea: string;
  lineName: string;
  interno: string;
  lat: number;
  lng: number;
  orientation?: number | null;
  nextStop?: string | null;
  updatedAt: Date;
}

export type InternalTrackingLookup =
  | { status: 'not_found'; interno: string }
  | { status: 'found'; interno: string; option: InternalTrackingOption }
  | { status: 'ambiguous'; interno: string; options: InternalTrackingOption[] };

export function normalizeInternalNumber(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '').slice(0, 24);
}

export function selectTrackingStop(input: {
  busPosition: Pick<BusPosition, 'lat' | 'lng'>;
  userLocation: { lat: number; lng: number };
  routeNodes: Array<{ lat: number; lng: number }>;
  stops: Array<Pick<Parada, 'codigoParada' | 'descripcionParada' | 'lat' | 'lng'>>;
}) {
  if (input.routeNodes.length < 2) return null;
  const busProgress = getRouteProgressKm(input.routeNodes, input.busPosition);
  const userPoint = turf.point([input.userLocation.lng, input.userLocation.lat]);
  const candidates = input.stops
    .map(stop => ({
      stop,
      progress: getRouteProgressKm(input.routeNodes, stop),
      distanceMeters: Math.round(turf.distance(userPoint, turf.point([stop.lng, stop.lat]), { units: 'kilometers' }) * 1000)
    }))
    .filter(candidate => candidate.progress > busProgress + 0.03 && isUsableAutoStopDistance(candidate.distanceMeters))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  return candidates[0] ?? null;
}

export async function findInternalByNumber(rawInterno: unknown, candidateLineCodes: string[] = []): Promise<InternalTrackingLookup> {
  const interno = normalizeInternalNumber(rawInterno);
  if (!interno) return { status: 'not_found', interno };
  const positions = await getRecentPositionsByInternal(interno, new Date(Date.now() - INTERNAL_POSITION_FRESH_MS));
  const liveOptions = await Promise.all(candidateLineCodes.slice(0, 10).map(async codLinea => {
    const live = await fetchPosicionesLinea(codLinea).catch(() => []);
    const position = live.find(item => normalizeInternalNumber(item.interno) === interno);
    if (!position) return null;
    const line = await getLineaExacta(codLinea);
    return {
      codLinea,
      lineName: line?.descripcion ?? codLinea,
      interno: position.interno,
      lat: position.latitud,
      lng: position.longitud,
      orientation: position.orientacion,
      nextStop: position.proximaParada,
      updatedAt: new Date()
    } satisfies InternalTrackingOption;
  }));
  const storedOptions = await Promise.all(positions.map(async position => {
    const line = await getLineaExacta(position.codLinea);
    return {
      codLinea: position.codLinea,
      lineName: line?.descripcion ?? position.nombreLinea ?? position.codLinea,
      interno: position.interno,
      lat: position.lat,
      lng: position.lng,
      orientation: position.orientacion,
      nextStop: position.proximaParada,
      updatedAt: position.timestamp
    } satisfies InternalTrackingOption;
  }));
  const optionsByLine = new Map<string, InternalTrackingOption>();
  const resolvedLiveOptions = liveOptions.filter(Boolean) as InternalTrackingOption[];
  for (const option of [...resolvedLiveOptions, ...storedOptions]) {
    if (!optionsByLine.has(option.codLinea)) optionsByLine.set(option.codLinea, option);
  }
  const options = [...optionsByLine.values()];
  if (options.length === 0) return { status: 'not_found', interno };
  if (options.length === 1) return { status: 'found', interno, option: options[0] };
  return { status: 'ambiguous', interno, options };
}

async function savePendingBusWatch(chatId: string, codLinea: string, interno: string) {
  await updateUserConfig(chatId, { pendingBusWatchLine: codLinea, pendingBusWatchInternal: interno, pendingBusWatchUpdatedAt: new Date() });
}

async function clearPendingBusWatch(chatId: string) {
  await updateUserConfig(chatId, { pendingBusWatchLine: null, pendingBusWatchInternal: null, pendingBusWatchUpdatedAt: null });
}

export async function startBusWatch(chatId: string, codLinea: string, rawInterno: unknown) {
  if (!await isAuthorized(chatId)) return { success: false as const, error: 'ACCESS_DENIED' };
  const interno = normalizeInternalNumber(rawInterno);
  const state = await getOrCreateUserConfig(chatId);
  const locationFresh = state.currentLocationUpdatedAt &&
    Date.now() - state.currentLocationUpdatedAt.getTime() <= CURRENT_LOCATION_FRESH_MS &&
    Number.isFinite(state.currentLocationLat) && Number.isFinite(state.currentLocationLng);
  if (!locationFresh) {
    await savePendingBusWatch(chatId, codLinea, interno);
    return { success: false as const, error: 'CURRENT_LOCATION_REQUIRED', pending: true as const };
  }

  const positions = await getRecentPositionsByInternal(interno, new Date(Date.now() - INTERNAL_POSITION_FRESH_MS));
  let position: { lat: number; lng: number } | undefined = positions.find(row => row.codLinea === codLinea);
  if (!position) {
    const live = await fetchPosicionesLinea(codLinea).catch(() => []);
    const current = live.find(item => normalizeInternalNumber(item.interno) === interno);
    if (current) position = { lat: current.latitud, lng: current.longitud };
  }
  if (!position) return { success: false as const, error: 'BUS_NOT_LIVE' };
  const [stops, line] = await Promise.all([getParadasLinea(codLinea), getLineaExacta(codLinea)]);
  const selected = selectTrackingStop({
    busPosition: position,
    userLocation: { lat: state.currentLocationLat!, lng: state.currentLocationLng! },
    routeNodes: getRouteNodes(codLinea) ?? [],
    stops
  });
  if (!selected) return { success: false as const, error: 'NO_APPROACHING_STOP_NEAR_LOCATION' };
  const watch = await createOrRefreshBusWatch({
    telegramChatId: chatId,
    codLinea,
    interno,
    codigoParada: selected.stop.codigoParada,
    thresholdMinutes: 5,
    expiresAt: new Date(Date.now() + BUS_WATCH_DURATION_MS)
  });
  await clearPendingBusWatch(chatId);
  return {
    success: true as const,
    watch,
    lineName: line?.descripcion ?? codLinea,
    stopName: selected.stop.descripcionParada,
    distanceMeters: selected.distanceMeters
  };
}

export async function resumePendingBusWatch(chatId: string) {
  const state = await getOrCreateUserConfig(chatId);
  if (!state.pendingBusWatchLine || !state.pendingBusWatchInternal || !state.pendingBusWatchUpdatedAt) return null;
  if (Date.now() - state.pendingBusWatchUpdatedAt.getTime() > PENDING_BUS_WATCH_TTL_MS) {
    await clearPendingBusWatch(chatId);
    return null;
  }
  return startBusWatch(chatId, state.pendingBusWatchLine, state.pendingBusWatchInternal);
}
