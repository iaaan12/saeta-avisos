import { saetaFetch } from './http.js';
import type { SaetaNodoRuta, SaetaParada } from './types.js';
export async function fetchRutaLinea(codLinea: string) { const res = await saetaFetch<{ error: number, nodos: SaetaNodoRuta[] }>(`/rest/rutaLinea/${codLinea}`); return res.nodos || []; }
export function extraerParadas(codLinea: string, nodos: SaetaNodoRuta[]): SaetaParada[] {
  let orden = 0;
  const seen = new Set<string>();
  const result: SaetaParada[] = [];
  const paradasRaw = nodos.filter(n => n.parada);
  for (let i = 0; i < paradasRaw.length; i++) {
    const n = paradasRaw[i];
    let codigo = n.codigoParada || `sin-codigo-${i}`;
    if (seen.has(codigo)) codigo = `${codigo}-dup-${i}`;
    seen.add(codigo);
    result.push({
      codLinea, codigoParada: codigo, descripcionParada: n.descripcionParada || 'Parada sin nombre', latitud: n.latitud, longitud: n.longitud, orden: orden++
    });
  }
  return result;
}
