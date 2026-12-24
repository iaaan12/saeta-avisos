import * as turf from '@turf/turf';
import type { Coordinate, ETAResult, TimestampedPosition } from './types.js';
import { calculateSpeed } from './speed.js';
export function calculateSimpleETA(positions: TimestampedPosition[], stop: Coordinate, codLinea: string, interno: string): ETAResult {
  if (positions.length === 0) return { codLinea, interno, etaMinutes: Infinity, distanceKm: Infinity, method: 'simple', confidence: 'low' };
  const distKm = turf.distance(turf.point([positions[0].lng, positions[0].lat]), turf.point([stop.lng, stop.lat]), { units: 'kilometers' });
  const speedRes = calculateSpeed(positions);
  const speedKmh = speedRes?.speedKmh ?? 15;
  return { codLinea, interno, etaMinutes: Math.round((distKm / speedKmh) * 600) / 10, distanceKm: Math.round(distKm * 1000) / 1000, method: 'simple', confidence: speedRes?.confidence ?? 'low' };
}
