import type { Coordinate, ETAResult, TimestampedPosition } from './types.js';
import { calculateSimpleETA } from './simple.js';
import { calculateRouteETA } from './route.js';
import { calculateSpeed } from './speed.js';

export function calculateETAForBus(
  codLinea: string, 
  interno: string, 
  positions: TimestampedPosition[], 
  stop: Coordinate, 
  routeNodes?: Coordinate[],
  trackingState?: any,
  pollIntervalSeconds: number = 30
): ETAResult | null {
  if (routeNodes && routeNodes.length >= 2 && positions.length > 0) {
    const speedInfo = !trackingState?.speedKmh ? calculateSpeed(positions) : null;
    const effectiveTrackingState = trackingState ?? (speedInfo ? { speedKmh: speedInfo.speedKmh, lastChangedAt: positions[0]?.timestamp } : null);
    return calculateRouteETA(
      positions[0].lat, positions[0].lng, stop, routeNodes, codLinea, interno, effectiveTrackingState, pollIntervalSeconds
    );
  }
  return calculateSimpleETA(positions, stop, codLinea, interno);
}
