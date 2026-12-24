import prisma from './prisma.js';
let cache = new Map<string, { lat: number, lng: number }[]>();
export async function loadRouteCache() {
  const nextCache = new Map<string, { lat: number, lng: number }[]>();
  const nodos = await prisma.nodoRuta.findMany({ orderBy: [{ codLinea: 'asc' }, { orden: 'asc' }] });
  for (const n of nodos) {
    if (!nextCache.has(n.codLinea)) nextCache.set(n.codLinea, []);
    nextCache.get(n.codLinea)!.push({ lat: n.lat, lng: n.lng });
  }
  cache = nextCache;
  return { lineas: cache.size, nodos: nodos.length };
}
export function getRouteNodes(codLinea: string) { return cache.get(codLinea); }
export function hasRoute(codLinea: string) { return cache.has(codLinea); }
