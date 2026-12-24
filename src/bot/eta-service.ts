import { fetchPosicionesLinea } from '../saeta-client/index.js';
import { getOrCreateUserConfig, getParada, getLastPositions, getRouteNodes } from '../storage/index.js';
import { calculateETAForBus } from '../eta/index.js';
import { parseJson } from '../utils/json.js';

export async function getUserETAs(chatId: string): Promise<string> {
  const user = await getOrCreateUserConfig(chatId);
  const lineas = parseJson<string[]>(user.selectedLineCodesJson, []);
  const stops = parseJson<Record<string, string>>(user.selectedStopsJson, {});

  if (lineas.length === 0) return 'No tienes ninguna línea seleccionada.';

  let resultLines = [];

  for (const codLinea of lineas) {
    const codParada = stops[codLinea];
    if (!codParada) {
      resultLines.push(`Línea ${codLinea}: Falta configurar la parada.`);
      continue;
    }

    const parada = await getParada(codLinea, codParada);
    if (!parada) {
      resultLines.push(`Línea ${codLinea}: Parada no encontrada en la base de datos.`);
      continue;
    }

    try {
      const rawPos = await fetchPosicionesLinea(codLinea);
      if (rawPos.length === 0) {
        resultLines.push(`Línea ${codLinea}: No hay coches transmitiendo ahora mismo.`);
        continue;
      }

      const routeNodes = getRouteNodes(codLinea);
      let minETA = Infinity;
      let minInterno = '';

      for (const p of rawPos) {
        const history = await getLastPositions(codLinea, p.interno, 3);
        // Construir TimestampedPosition agregando la actual
        const currentPos = { lat: p.latitud, lng: p.longitud, timestamp: new Date() };
        const fullHistory = [currentPos, ...history.map(h => ({ lat: h.lat, lng: h.lng, timestamp: h.timestamp }))];
        
        const etaRes = calculateETAForBus(codLinea, p.interno, fullHistory, { lat: parada.lat, lng: parada.lng }, routeNodes);
        if (etaRes && etaRes.etaMinutes > 0 && etaRes.etaMinutes < minETA) {
          minETA = etaRes.etaMinutes;
          minInterno = p.interno;
        }
      }

      if (minETA === Infinity) {
        resultLines.push(`Línea ${codLinea}: Los coches actuales ya pasaron tu parada o están muy lejos.`);
      } else {
        resultLines.push(`Línea ${codLinea}: Próximo coche (int ${minInterno}) llega en aprox ${Math.round(minETA)} minutos a "${parada.descripcionParada}".`);
      }
    } catch (e) {
      resultLines.push(`Línea ${codLinea}: Error al consultar la API de Saeta.`);
    }
  }

  return resultLines.join('\n');
}
