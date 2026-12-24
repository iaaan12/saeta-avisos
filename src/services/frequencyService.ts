import { getOrCreateUserConfig, prisma } from '../storage/index.js';
import { parseJson } from '../utils/json.js';

export interface FrequencyInfo {
  codLinea: string;
  codParada?: string;
  error?: string;
  validSamples?: number;
  averageMins?: number;
  medianMins?: number;
  minMins?: number;
  maxMins?: number;
  lastPassages?: { interno: string, time: string }[];
  isOnlyToday: boolean;
}

export async function getFrequencyInfo(chatId: string, onlyToday: boolean): Promise<FrequencyInfo[]> {
  const user = await getOrCreateUserConfig(chatId);
  const lineas = parseJson<string[]>(user.selectedLineCodesJson, []);
  const stops = parseJson<Record<string, string>>(user.selectedStopsJson, {});

  if (lineas.length === 0) {
    return [{ codLinea: '', isOnlyToday: onlyToday, error: 'No tienes ninguna línea seleccionada.' }];
  }

  const results: FrequencyInfo[] = [];
  const gteDate = onlyToday ? new Date(new Date().setHours(0,0,0,0)) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  for (const codLinea of lineas) {
    const codParada = stops[codLinea];
    if (!codParada) {
      results.push({ codLinea, isOnlyToday: onlyToday, error: 'Falta configurar la parada.' });
      continue;
    }

    const passages = await prisma.stopPassage.findMany({
      where: { codLinea, codigoParada: codParada, passedAt: { gte: gteDate } },
      orderBy: { passedAt: 'asc' }
    });

    if (passages.length < 3) {
      results.push({ codLinea, codParada, isOnlyToday: onlyToday, error: 'Todavía no hay suficientes muestras históricas para calcular la frecuencia.' });
      continue;
    }

    let diffs: number[] = [];
    for (let i = 1; i < passages.length; i++) {
      const diffMins = (passages[i].passedAt.getTime() - passages[i-1].passedAt.getTime()) / 60000;
      if (diffMins < 120) {
        diffs.push(diffMins);
      }
    }

    if (diffs.length === 0) {
      results.push({ codLinea, codParada, isOnlyToday: onlyToday, error: 'No hay datos continuos suficientes.' });
      continue;
    }

    diffs.sort((a, b) => a - b);
    const min = diffs[0];
    const max = diffs[diffs.length - 1];
    const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const median = diffs[Math.floor(diffs.length / 2)];

    const lastPassages = passages.slice(-5).map(p => ({
      interno: p.interno,
      time: p.passedAt.toLocaleTimeString('es-AR', {timeZone: 'America/Argentina/Salta'})
    }));

    results.push({
      codLinea,
      codParada,
      validSamples: diffs.length,
      averageMins: avg,
      medianMins: median,
      minMins: min,
      maxMins: max,
      lastPassages,
      isOnlyToday: onlyToday
    });
  }

  return results;
}
