import * as turf from '@turf/turf';
import type { Coordinate, ETAResult } from './types.js';
import { predictCurrentProgressKm, determineFreshness, hasAlreadyPassedStop } from './route-progress.js';

export function calculateRouteETA(
  busLat: number,
  busLng: number,
  stop: Coordinate,
  routeNodes: Coordinate[],
  codLinea: string,
  interno: string,
  trackingState: any,
  pollIntervalSeconds: number
): ETAResult | null {
  if (routeNodes.length < 2) return null;
  
  const line = turf.lineString(routeNodes.map(n => [n.lng, n.lat]));
  const busSnap = turf.nearestPointOnLine(line, turf.point([busLng, busLat]), { units: 'kilometers' });
  const stopSnap = turf.nearestPointOnLine(line, turf.point([stop.lng, stop.lat]), { units: 'kilometers' });
  
  // Si el colectivo está a más de 800m de la ruta, está fuera de recorrido o en depósito
  const busOffRouteDistKm = busSnap.properties.dist ?? 0;
  if (busOffRouteDistKm > 0.8) {
    return null;
  }

  const busLoc = busSnap.properties.location ?? 0;
  const stopLoc = stopSnap.properties.location ?? 0;

  const now = new Date();
  let lastChangedAt = trackingState?.lastChangedAt instanceof Date
    ? trackingState.lastChangedAt
    : trackingState?.lastChangedAt
      ? new Date(trackingState.lastChangedAt)
      : now;
  if (now.getTime() - lastChangedAt.getTime() > 5 * 60 * 1000) {
    lastChangedAt = now;
  }
  const secondsSinceChanged = Math.max(0, (now.getTime() - lastChangedAt.getTime()) / 1000);
  const freshness = determineFreshness(secondsSinceChanged, pollIntervalSeconds);

  let speedKmh = trackingState?.speedKmh ?? 18;
  if (speedKmh < 2 || speedKmh > 80) speedKmh = 18;

  let currentOrPredictedProgressKm = busLoc;
  let isPredicted = false;
  let confidence: 'low' | 'medium' | 'high' | 'unreliable' = 'medium';

  if (freshness === 'fresh') {
    confidence = trackingState?.speedKmh ? 'high' : 'medium';
  } else if (freshness === 'slightly_stale' || freshness === 'stale') {
    currentOrPredictedProgressKm = predictCurrentProgressKm(busLoc, speedKmh, secondsSinceChanged, 60);
    isPredicted = true;
    confidence = 'medium';
  } else if (freshness === 'very_stale') {
    confidence = 'unreliable';
  }

  // Si ya pasó la parada a lo largo del recorrido, no devolvemos ETA
  if (hasAlreadyPassedStop(currentOrPredictedProgressKm, stopLoc, 0.15)) {
    return null;
  }

  // Distancia real a lo largo de la traza de la línea
  const distKm = Math.max(0, stopLoc - currentOrPredictedProgressKm);
  const etaMinutes = Math.round((distKm / speedKmh) * 600) / 10;

  return {
    codLinea,
    interno,
    etaMinutes,
    distanceKm: Math.round(distKm * 1000) / 1000,
    method: 'route',
    confidence,
    secondsSinceChanged: Math.round(secondsSinceChanged),
    freshness,
    isPredicted,
    busProgressKm: busLoc,
    predictedProgressKm: currentOrPredictedProgressKm,
    stopProgressKm: stopLoc
  };
}
