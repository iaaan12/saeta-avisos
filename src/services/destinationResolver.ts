import { normalizeText, scoreSearchMatch } from '../utils/normalizer.js';
import prisma from '../storage/prisma.js';
import { DestinationCandidate } from './destinationRecommendationService.js';

const DESTINATION_ALIASES: Record<string, string[]> = {
  'ucasal': ['catolica', 'universidad catolica', 'la catolica'],
  'unsa': ['universidad nacional', 'la nacional'],
  'terminal': ['terminal de omnibus', 'terminal de ómnibus'],
  'centro': ['plaza 9 de julio', 'microcentro', 'plaza'],
  'alto noa': ['shopping', 'shopping alto noa'],
  'hospital san bernardo': ['san bernardo'],
  'hospital materno': ['materno infantil', 'materno'],
  'teleferico': ['cerro san bernardo', 'san bernardo'],
  'mercado san miguel': ['mercado'],
  // aliases directos
  'caseros': [],
  'belgrano': [],
  'mitre': [],
  'balcarce': [],
  'peatonal': [],
  'ciudad judicial': [],
  'grand bourg': []
};

// Expandimos aliases de un query: ej. si me dicen "la catolica" busco "ucasal".
export function getSearchKeywords(query: string): string[] {
  const normalized = normalizeText(query);
  const keywords = [normalized];
  
  for (const [canonical, aliases] of Object.entries(DESTINATION_ALIASES)) {
    if (normalized.includes(canonical) || aliases.some(a => normalized.includes(a))) {
      if (!keywords.includes(canonical)) keywords.push(canonical);
    }
  }
  
  return keywords;
}

export async function resolveDestination(
  destinationQuery: string,
  userLineCodes: string[]
): Promise<DestinationCandidate[]> {
  if (userLineCodes.length === 0) return [];

  const keywords = getSearchKeywords(destinationQuery);
  const candidates: DestinationCandidate[] = [];
  
  // Buscar paradas en la base de datos que pertenezcan a las líneas del usuario
  // y que contengan alguna de las keywords.
  for (const codLinea of userLineCodes) {
    const paradas = await prisma.parada.findMany({
      where: {
        codLinea
      }
    });

    for (const parada of paradas) {
      const score = Math.max(...keywords.map(k => scoreSearchMatch(parada.descripcionParada, k)));
      if (score > 0) {
        candidates.push({
          codigoParada: parada.codigoParada,
          descripcionParada: parada.descripcionParada,
          lat: parada.lat,
          lng: parada.lng,
          codLinea: parada.codLinea,
          score
        });
      }
    }
  }
  
  return candidates.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}
