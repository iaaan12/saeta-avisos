import prisma from './prisma.js';
import type { SaetaLinea } from '../saeta-client/index.js';
import { normalizeText, scoreSearchMatch } from '../utils/normalizer.js';
export async function upsertLinea(linea: SaetaLinea) { await prisma.linea.upsert({ where: { codLinea: linea.codLinea }, update: { descripcion: linea.descripcion, grupo: linea.grupo, pathGrupo: JSON.stringify(linea.pathGrupo) }, create: { codLinea: linea.codLinea, descripcion: linea.descripcion, grupo: linea.grupo, pathGrupo: JSON.stringify(linea.pathGrupo) } }); }
export async function getAllLineas() { return prisma.linea.findMany({ orderBy: [{ grupo: 'asc' }, { descripcion: 'asc' }] }); }
export async function searchLineas(text: string) {
  const query = normalizeText(text);
  if (!query) return [];

  const lineas = await getAllLineas();
  return lineas
    .map(l => {
      const code = normalizeText(l.codLinea);
      const description = normalizeText(l.descripcion);
      const codeScore = scoreSearchMatch(code, query);
      const descriptionScore = scoreSearchMatch(description, query);
      const score = Math.max(codeScore > 0 ? codeScore + 20 : 0, descriptionScore);
      return { linea: l, score };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aCode = normalizeText(a.linea.codLinea);
      const bCode = normalizeText(b.linea.codLinea);
      const aDescription = normalizeText(a.linea.descripcion);
      const bDescription = normalizeText(b.linea.descripcion);
      const rank = (code: string, description: string) => {
        if (code === query) return 0;
        if (description === query) return 1;
        if (code.startsWith(query)) return 2;
        if (description.startsWith(query)) return 3;
        return 4;
      };
      return rank(aCode, aDescription) - rank(bCode, bDescription);
    })
    .map(item => item.linea)
    .slice(0, 10);
}
export async function getLineaExacta(codLinea: string) { return prisma.linea.findUnique({ where: { codLinea } }); }
