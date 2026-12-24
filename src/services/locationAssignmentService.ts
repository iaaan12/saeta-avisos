import * as turf from '@turf/turf';
import { getLineaExacta, getOrCreateUserConfig, getParadasLinea, updateUserConfig } from '../storage/index.js';
import { parseJson } from '../utils/json.js';
import { isUsableAutoStopDistance } from '../bot/location-utils.js';

export async function applySharedLocation(chatId: string, lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { success: false, error: 'INVALID_LOCATION' };
  }
  const config = await getOrCreateUserConfig(chatId);
  const lines = parseJson<string[]>(config.selectedLineCodesJson, []);
  if (lines.length === 0) return { success: false, error: 'MISSING_LINES' };
  const configuredStops = parseJson<Record<string, string>>(config.selectedStopsJson, {});
  const temporaryStops: Record<string, string> = {};
  const assignedPermanent: Array<Record<string, unknown>> = [];
  const assignedTemporary: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  const userPoint = turf.point([lng, lat]);

  for (const codLinea of lines) {
    const stops = await getParadasLinea(codLinea);
    if (stops.length === 0) continue;
    const line = await getLineaExacta(codLinea);
    let closest = stops[0];
    let distanceKm = Infinity;
    for (const stop of stops) {
      const current = turf.distance(userPoint, turf.point([stop.lng, stop.lat]), { units: 'kilometers' });
      if (current < distanceKm) { distanceKm = current; closest = stop; }
    }
    const distanceMeters = Math.round(distanceKm * 1000);
    const summary = {
      codLinea,
      lineName: line?.descripcion ?? codLinea,
      codParada: closest.codigoParada,
      stopName: closest.descripcionParada,
      distanceMeters
    };
    if (!isUsableAutoStopDistance(distanceMeters)) { skipped.push(summary); continue; }
    temporaryStops[codLinea] = closest.codigoParada;
    if (!configuredStops[codLinea]) {
      configuredStops[codLinea] = closest.codigoParada;
      assignedPermanent.push(summary);
    } else assignedTemporary.push(summary);
  }

  await updateUserConfig(chatId, {
    selectedStopsJson: JSON.stringify(configuredStops),
    temporaryStopsJson: JSON.stringify(temporaryStops),
    currentLocationLat: lat,
    currentLocationLng: lng,
    currentLocationUpdatedAt: new Date()
  });
  return { success: true, assignedPermanent, assignedTemporary, skipped };
}
