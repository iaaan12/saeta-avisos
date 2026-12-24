import * as turf from '@turf/turf';
import type { Coordinate } from './types.js';

export function getRouteProgressKm(routeNodes: Coordinate[], point: Coordinate): number {
  if (routeNodes.length < 2) return 0;
  const line = turf.lineString(routeNodes.map(n => [n.lng, n.lat]));
  const pt = turf.point([point.lng, point.lat]);
  const snapped = turf.nearestPointOnLine(line, pt, { units: 'kilometers' });
  return snapped.properties.location ?? 0;
}

export function getDynamicStopToleranceKm(
  speedKmH: number,
  pollIntervalSeconds: number,
  minToleranceKm = 0.08,
  maxToleranceKm = 0.25
): number {
  const movementDuringPollKm = (speedKmH / 3600) * pollIntervalSeconds;
  const toleranceKm = Math.max(minToleranceKm, movementDuringPollKm * 0.7);
  return Math.min(toleranceKm, maxToleranceKm);
}

export function detectStopCrossing(
  previousProgressKm: number,
  currentProgressKm: number,
  stopProgressKm: number,
  toleranceKm: number
): boolean {
  return (
    previousProgressKm < stopProgressKm - toleranceKm &&
    currentProgressKm >= stopProgressKm - toleranceKm
  );
}

export function hasAlreadyPassedStop(
  currentOrPredictedProgressKm: number,
  stopProgressKm: number,
  toleranceKm: number
): boolean {
  return currentOrPredictedProgressKm > stopProgressKm + toleranceKm;
}

export function predictCurrentProgressKm(
  lastProgressKm: number,
  smoothedSpeedKmH: number,
  secondsSinceChanged: number,
  maxExtrapolationSeconds = 60
): number {
  const usedSeconds = Math.min(secondsSinceChanged, maxExtrapolationSeconds);
  const predictedProgressKm = lastProgressKm + (smoothedSpeedKmH / 3600) * usedSeconds;
  return predictedProgressKm;
}

export function determineFreshness(
  secondsSinceChanged: number,
  pollIntervalSeconds: number
): 'fresh' | 'slightly_stale' | 'stale' | 'very_stale' {
  if (secondsSinceChanged <= pollIntervalSeconds + 10) return 'fresh';
  if (secondsSinceChanged <= pollIntervalSeconds * 2 + 10) return 'slightly_stale';
  if (secondsSinceChanged <= pollIntervalSeconds * 3 + 10) return 'stale';
  return 'very_stale';
}
