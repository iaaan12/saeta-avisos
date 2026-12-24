import { fetchGruposLineas, normalizarLineas } from '../saeta-client/index.js';
import { upsertLinea } from '../storage/index.js';
export async function syncLineas() {
  console.log('Sincronizando lineas...');
  const raw = await fetchGruposLineas();
  const norm = normalizarLineas(raw);
  for (const l of norm) await upsertLinea(l);
  console.log(`Guardadas ${norm.length} líneas.`);
}
