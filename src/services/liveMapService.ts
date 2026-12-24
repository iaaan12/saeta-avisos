import { CURRENT_LOCATION_FRESH_MS, INTERNAL_POSITION_FRESH_MS } from './internalTrackingService.js';
import { getLineaExacta, getOrCreateUserConfig, getRecentPositionsForLine, getRouteNodes, getParadasLinea } from '../storage/index.js';
import { getPublicLineLabel } from '../bot/presentation/presenter.js';
import { fetchPosicionesLinea } from '../saeta-client/index.js';
import { calculateETAForBus } from '../eta/index.js';

const livePositionCache = new Map<string, { expiresAt: number; positions: Awaited<ReturnType<typeof fetchPosicionesLinea>> }>();

type LivePositionFetcher = typeof fetchPosicionesLinea;

export interface LivePositionOptions {
  forceRefresh?: boolean;
  fetcher?: LivePositionFetcher;
}

export function orientationLabel(value: number | null | undefined) {
  if (!Number.isFinite(value)) return null;
  const labels = ['Norte', 'Noreste', 'Este', 'Sureste', 'Sur', 'Suroeste', 'Oeste', 'Noroeste'];
  return labels[Math.round((((value as number) % 360) + 360) % 360 / 45) % 8];
}

export async function getLivePositions(codLinea: string, options: LivePositionOptions = {}) {
  const cached = livePositionCache.get(codLinea);
  if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { positions: cached.positions, source: 'cache' as const };
  }
  const positions = await (options.fetcher ?? fetchPosicionesLinea)(codLinea);
  livePositionCache.set(codLinea, { expiresAt: Date.now() + 15_000, positions });
  return { positions, source: 'live' as const };
}

export function resetLiveMapCacheForTests() {
  livePositionCache.clear();
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

export async function getLiveLineMapData(chatId: string, codLinea: string, options: { forceRefresh?: boolean } = {}) {
  const [line, storedPositions, state, fetchedPositions, paradas] = await Promise.all([
    getLineaExacta(codLinea),
    getRecentPositionsForLine(codLinea, new Date(Date.now() - INTERNAL_POSITION_FRESH_MS)),
    getOrCreateUserConfig(chatId),
    getLivePositions(codLinea, { forceRefresh: options.forceRefresh }).catch(() => null),
    getParadasLinea(codLinea)
  ]);
  if (!line) return null;
  const locationFresh = state.currentLocationUpdatedAt &&
    Date.now() - state.currentLocationUpdatedAt.getTime() <= CURRENT_LOCATION_FRESH_MS &&
    Number.isFinite(state.currentLocationLat) && Number.isFinite(state.currentLocationLng);

  const selectedStops = parseJson<Record<string, string>>(state.selectedStopsJson, {});
  const temporaryStops = parseJson<Record<string, string>>(state.temporaryStopsJson, {});
  const assignedStopCode = locationFresh ? temporaryStops[codLinea] || selectedStops[codLinea] : selectedStops[codLinea];

  const routeNodes = getRouteNodes(codLinea) ?? [];
  const assignedStop = assignedStopCode ? paradas.find(p => p.codigoParada === assignedStopCode) : null;

  const rawBuses = fetchedPositions?.positions.length ? fetchedPositions.positions : storedPositions;
  const buses = rawBuses.map(position => {
    const lat = 'latitud' in position ? position.latitud : position.lat;
    const lng = 'longitud' in position ? position.longitud : position.lng;
    let etaMinutes: number | null = null;
    let distanceKm: number | null = null;

    if (assignedStop && routeNodes.length >= 2) {
      const etaRes = calculateETAForBus(
        codLinea,
        position.interno,
        [{ lat, lng, timestamp: new Date() }],
        { lat: assignedStop.lat, lng: assignedStop.lng },
        routeNodes
      );
      if (etaRes && etaRes.etaMinutes > 0) {
        etaMinutes = etaRes.etaMinutes;
        distanceKm = etaRes.distanceKm;
      }
    }

    return {
      interno: position.interno,
      lat,
      lng,
      orientation: position.orientacion,
      direction: orientationLabel(position.orientacion),
      nextStop: position.proximaParada || null,
      etaMinutes,
      distanceKm,
      updatedAt: 'timestamp' in position ? position.timestamp.toISOString() : null
    };
  });

  return {
    lineName: getPublicLineLabel({ code: codLinea, description: line.descripcion }),
    codLinea,
    updatedAt: new Date().toISOString(),
    refreshSeconds: 15,
    route: routeNodes.map(node => [node.lat, node.lng]),
    paradas: paradas.map(p => ({
      codigo: p.codigoParada,
      nombre: p.descripcionParada,
      lat: p.lat,
      lng: p.lng,
      isUserStop: p.codigoParada === assignedStopCode
    })),
    userStop: assignedStop ? {
      codigo: assignedStop.codigoParada,
      nombre: assignedStop.descripcionParada,
      lat: assignedStop.lat,
      lng: assignedStop.lng
    } : null,
    source: fetchedPositions?.positions.length ? fetchedPositions.source : 'stored',
    buses,
    userLocation: locationFresh ? { lat: state.currentLocationLat!, lng: state.currentLocationLng! } : null
  };
}
