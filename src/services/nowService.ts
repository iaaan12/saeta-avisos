import { fetchPosicionesLinea } from '../saeta-client/index.js';
import { getOrCreateUserConfig, getParada, getLastPositions, getRouteNodes, getBusTrackingState, getLineaExacta } from '../storage/index.js';
import { calculateETAForBus } from '../eta/index.js';
import { loadConfig } from '../config/index.js';

export interface FollowingBusInfo {
  interno: string;
  etaMinutes: number;
  lat?: number;
  lng?: number;
  freshness?: string;
  confidence?: string;
  warning?: string;
}

export interface AhoraInfo {
  codLinea: string;
  descripcionLinea?: string;
  codParada?: string;
  originType?: 'configured_stop' | 'current_location';
  originUpdatedAt?: Date;
  error?: string;
  paradaName?: string;
  paradaLat?: number;
  paradaLng?: number;
  noBuses?: boolean;
  busLat?: number;
  busLng?: number;
  interno?: string;
  etaMinutes?: number;
  secondsSinceChanged?: number;
  confidence?: 'high' | 'medium' | 'low' | 'unreliable';
  isPredicted?: boolean;
  freshness?: 'fresh' | 'stale' | 'very_stale';
  followingBuses?: FollowingBusInfo[];
}

const CURRENT_LOCATION_TTL_MS = 2 * 60 * 60 * 1000;

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function isCurrentLocationFresh(updatedAt: Date | null): boolean {
  if (!updatedAt) return false;
  return Date.now() - updatedAt.getTime() <= CURRENT_LOCATION_TTL_MS;
}

export function getEffectiveStopForLine(
  config: {
    selectedStopsJson?: string | null;
    temporaryStopsJson?: string | null;
    currentLocationUpdatedAt?: Date | null;
  },
  codLinea: string
): { codParada?: string; originType: 'configured_stop' | 'current_location' } {
  const configuredStops = parseJson<Record<string, string>>(config.selectedStopsJson, {});
  const temporaryStops = parseJson<Record<string, string>>(config.temporaryStopsJson, {});
  const hasFreshCurrentLocation = isCurrentLocationFresh(config.currentLocationUpdatedAt ?? null);
  const temporaryCodParada = hasFreshCurrentLocation ? temporaryStops[codLinea] : undefined;

  if (hasFreshCurrentLocation) {
    return {
      codParada: temporaryCodParada,
      originType: 'current_location'
    };
  }

  return {
    codParada: configuredStops[codLinea],
    originType: 'configured_stop'
  };
}

import prisma from '../storage/prisma.js';

export async function getAhoraInfo(chatId: string, codLineaFilter?: string): Promise<AhoraInfo[]> {
  const user = await getOrCreateUserConfig(chatId);
  let lineas: string[];
  if (codLineaFilter?.trim()) {
    lineas = [codLineaFilter.trim()];
  } else {
    lineas = parseJson<string[]>(user.selectedLineCodesJson, []);
  }
  const config = loadConfig();
  const pollInterval = config.defaultPollIntervalSeconds;

  if (lineas.length === 0) {
    return [{ codLinea: '', error: 'No tienes ninguna línea seleccionada.' }];
  }

  const results: AhoraInfo[] = [];

  for (const codLinea of lineas) {
    const linea = await getLineaExacta(codLinea);
    const descripcionLinea = linea?.descripcion;
    const { codParada, originType } = getEffectiveStopForLine(user, codLinea);
    if (!codParada) {
      const error = originType === 'current_location'
        ? 'No encontré una parada cercana a tu ubicación actual para esta línea.'
        : 'Falta configurar la parada.';
      results.push({ codLinea, descripcionLinea, originType, originUpdatedAt: (user as any).currentLocationUpdatedAt ?? undefined, error });
      continue;
    }

    const parada = await getParada(codLinea, codParada);
    if (!parada) {
        results.push({ codLinea, descripcionLinea, codParada, originType, error: `Parada no encontrada.` });
      continue;
    }

    try {
      const rawPos = await fetchPosicionesLinea(codLinea);
      if (rawPos.length === 0) {
        results.push({ codLinea, descripcionLinea, codParada, originType, originUpdatedAt: (user as any).currentLocationUpdatedAt ?? undefined, paradaName: parada.descripcionParada, noBuses: true });
        continue;
      }

      let routeNodes = getRouteNodes(codLinea);
      if (!routeNodes || routeNodes.length < 2) {
        const dbNodes = await prisma.nodoRuta.findMany({ where: { codLinea }, orderBy: { orden: 'asc' } });
        if (dbNodes.length >= 2) routeNodes = dbNodes.map(n => ({ lat: n.lat, lng: n.lng }));
      }
      let allValidBuses: any[] = [];

      for (const p of rawPos) {
        const history = await getLastPositions(codLinea, p.interno, 3);
        const trackingState = await getBusTrackingState(codLinea, p.interno);
        const currentPos = { lat: p.latitud, lng: p.longitud, timestamp: new Date() };
        const fullHistory = [currentPos, ...history.map(h => ({ lat: h.lat, lng: h.lng, timestamp: h.timestamp }))];
        
        const etaRes = calculateETAForBus(codLinea, p.interno, fullHistory, { lat: parada.lat, lng: parada.lng }, routeNodes, trackingState, pollInterval);
        
        if (etaRes && etaRes.etaMinutes > 0 && etaRes.freshness !== 'very_stale' && etaRes.confidence !== 'unreliable') {
          allValidBuses.push({
            pos: p,
            etaRes: etaRes
          });
        }
      }

      if (allValidBuses.length === 0) {
        results.push({ codLinea, descripcionLinea, codParada, originType, originUpdatedAt: (user as any).currentLocationUpdatedAt ?? undefined, paradaName: parada.descripcionParada, error: `Los coches actuales ya pasaron o están inactivos.` });
      } else {
        allValidBuses.sort((a, b) => a.etaRes.etaMinutes - b.etaRes.etaMinutes);
        
        const best = allValidBuses[0];
        const followingBuses: FollowingBusInfo[] = allValidBuses.slice(1, 4).map(b => ({
          interno: b.etaRes.interno,
          etaMinutes: b.etaRes.etaMinutes,
          lat: b.pos.latitud,
          lng: b.pos.longitud,
          freshness: b.etaRes.freshness,
          confidence: b.etaRes.confidence,
          warning: b.etaRes.freshness === 'stale' ? `La ubicación no actualiza hace ${b.etaRes.secondsSinceChanged}s. ETA estimado con predicción.` : undefined
        }));

        results.push({
          codLinea,
          descripcionLinea,
          codParada,
          originType,
          originUpdatedAt: (user as any).currentLocationUpdatedAt ?? undefined,
          paradaName: parada.descripcionParada,
          paradaLat: parada.lat,
          paradaLng: parada.lng,
          busLat: best.pos.latitud,
          busLng: best.pos.longitud,
          interno: best.etaRes.interno,
          etaMinutes: best.etaRes.etaMinutes,
          secondsSinceChanged: best.etaRes.secondsSinceChanged,
          confidence: best.etaRes.confidence,
          isPredicted: best.etaRes.isPredicted,
          freshness: best.etaRes.freshness,
          followingBuses: followingBuses.length > 0 ? followingBuses : undefined
        });
      }
    } catch (e) {
      results.push({ codLinea, descripcionLinea, codParada, originType, error: `Error al consultar la API de Saeta.` });
    }
  }

  return results;
}
