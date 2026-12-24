import * as turf from '@turf/turf';
import type { TimestampedPosition } from './types.js';
export function calculateSpeed(positions: TimestampedPosition[]): { speedKmh: number, confidence: 'high' | 'medium' | 'low' } | null {
  if (positions.length < 2) return null;
  const distKm = turf.distance(turf.point([positions[0].lng, positions[0].lat]), turf.point([positions[1].lng, positions[1].lat]), { units: 'kilometers' });
  const timeHours = (positions[0].timestamp.getTime() - positions[1].timestamp.getTime()) / 3600000;
  if (timeHours <= 0) return null;
  const speedKmh = distKm / timeHours;
  if (speedKmh < 2 || speedKmh > 80) return null;
  return { speedKmh, confidence: positions.length >= 3 ? 'high' : 'medium' };
}
