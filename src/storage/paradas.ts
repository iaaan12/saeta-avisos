import prisma from './prisma.js';
import type { SaetaParada, SaetaNodoRuta } from '../saeta-client/index.js';
import { normalizeText, scoreSearchMatch } from '../utils/normalizer.js';
export async function upsertParadas(codLinea: string, paradas: SaetaParada[], nodos: SaetaNodoRuta[]) {
  await prisma.$transaction(async tx => {
    await tx.parada.deleteMany({ where: { codLinea } });
    await tx.nodoRuta.deleteMany({ where: { codLinea } });
    if (paradas.length > 0) await tx.parada.createMany({ data: paradas.map(p => ({ codLinea, codigoParada: p.codigoParada, descripcionParada: p.descripcionParada, lat: p.latitud, lng: p.longitud, orden: p.orden })) });
    if (nodos.length > 0) await tx.nodoRuta.createMany({ data: nodos.map((n, i) => ({ codLinea, lat: n.latitud, lng: n.longitud, orden: i, esParada: n.parada })) });
  });
}
export async function getParadasLinea(codLinea: string) { return prisma.parada.findMany({ where: { codLinea }, orderBy: { orden: 'asc' } }); }
export async function searchParadas(codLinea: string, text: string) {
  const query = normalizeText(text);
  if (!codLinea || !query) return [];

  const paradas = await getParadasLinea(codLinea);
  return paradas
    .map(p => {
      const code = normalizeText(p.codigoParada);
      const description = normalizeText(p.descripcionParada);
      const codeScore = scoreSearchMatch(code, query);
      const descriptionScore = scoreSearchMatch(description, query);
      const score = Math.max(codeScore > 0 ? codeScore + 20 : 0, descriptionScore);
      return { parada: p, score };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aDescription = normalizeText(a.parada.descripcionParada);
      const bDescription = normalizeText(b.parada.descripcionParada);
      const aCode = normalizeText(a.parada.codigoParada);
      const bCode = normalizeText(b.parada.codigoParada);
      const rank = (code: string, description: string) => {
        if (code === query) return 0;
        if (description === query) return 1;
        if (code.startsWith(query)) return 2;
        if (description.startsWith(query)) return 3;
        return 4;
      };
      return rank(aCode, aDescription) - rank(bCode, bDescription);
    })
    .map(item => item.parada)
    .slice(0, 10);
}
export async function getParada(codLinea: string, codigoParada: string) { return prisma.parada.findUnique({ where: { codLinea_codigoParada: { codLinea, codigoParada } } }); }
