import { saetaFetch } from './http.js';
import type { RawGrupo, SaetaLinea } from './types.js';
export async function fetchGruposLineas() { const res = await saetaFetch<{ error: number, grupos: RawGrupo }>('/rest/gruposLineas'); return [res.grupos]; }
export function normalizarLineas(grupos: RawGrupo[]): SaetaLinea[] {
  const result: SaetaLinea[] = [];
  function traverse(grupo: RawGrupo, path: string[]) {
    const currentPath = [...path, grupo.codGrupo];
    if (grupo.lineas) grupo.lineas.forEach(l => result.push({ codLinea: l.codLinea, descripcion: l.descripcion.trim(), grupo: grupo.codGrupo, pathGrupo: currentPath }));
    if (grupo.subGrupos) grupo.subGrupos.forEach(s => traverse(s, currentPath));
  }
  grupos.forEach(g => traverse(g, []));
  return result.sort((a, b) => a.grupo === b.grupo ? a.descripcion.localeCompare(b.descripcion) : a.grupo.localeCompare(b.grupo));
}
