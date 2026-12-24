import { loadConfig } from '../config/index.js';
import { fetchRutaLinea, extraerParadas } from '../saeta-client/index.js';
import { getAllLineas, upsertParadas } from '../storage/index.js';

export async function syncParadas() {
  console.log('Sincronizando paradas...');
  const lineas = await getAllLineas();
  const errors: Array<{ codLinea: string; message: string }> = [];
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < lineas.length) {
      const index = nextIndex++;
      const linea = lineas[index];
      try {
        const nodos = await fetchRutaLinea(linea.codLinea);
        const paradas = extraerParadas(linea.codLinea, nodos);
        await upsertParadas(linea.codLinea, paradas, nodos);
        console.log(`Línea ${linea.codLinea}: ${paradas.length} paradas, ${nodos.length} nodos`);
      } catch (error) {
        errors.push({
          codLinea: linea.codLinea,
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }
  };
  const workers = Array.from(
    { length: Math.min(loadConfig().maxConcurrentRequests, Math.max(1, lineas.length)) },
    () => worker()
  );
  await Promise.all(workers);
  if (errors.length > 0) {
    throw new Error(`Falló la actualización de ${errors.length} líneas: ${errors.map(error => error.codLinea).join(', ')}`);
  }
}
