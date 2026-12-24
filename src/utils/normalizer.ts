export function normalizeText(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SEARCH_STOPWORDS = new Set([
  'a', 'al', 'cerca', 'cercano', 'cercana', 'como', 'con', 'de', 'del', 'desde',
  'donde', 'el', 'en', 'entre', 'esquina', 'hacia', 'ir', 'la', 'las', 'los',
  'me', 'para', 'por', 'que', 'quiero', 'sobre', 'un', 'una', 'y',
  'altura', 'av', 'avenida', 'b', 'barrio', 'calle', 'numero', 'num', 'pje', 'pasaje'
]);

const TOKEN_ALIASES: Record<string, string[]> = {
  av: ['avenida'],
  avenida: ['av'],
  b: ['barrio'],
  barrio: ['b'],
  bh: ['bahia'],
  bhi: ['bahia'],
  bahia: ['bh', 'bhi'],
  gral: ['general'],
  general: ['gral'],
  sgto: ['sargento'],
  sargento: ['sgto'],
  dr: ['doctor'],
  doctor: ['dr']
};

export function getSearchTokens(text: string): string[] {
  const normalized = normalizeText(text);
  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter(token => token.length >= 2 && !SEARCH_STOPWORDS.has(token));
}

function getTokenVariants(token: string): string[] {
  return [token, ...(TOKEN_ALIASES[token] ?? [])];
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1]
        ? previous
        : Math.min(previous + 1, dp[j] + 1, dp[j - 1] + 1);
      previous = temp;
    }
  }
  return dp[b.length];
}

export function scoreSearchMatch(target: string, query: string): number {
  const normalizedTarget = normalizeText(target);
  const normalizedQuery = normalizeText(query);
  if (!normalizedTarget || !normalizedQuery) return 0;

  if (normalizedTarget === normalizedQuery) return 100;
  if (normalizedTarget.includes(normalizedQuery)) return 80;

  const queryTokens = getSearchTokens(normalizedQuery);
  if (queryTokens.length === 0) return 0;

  const targetTokens = getSearchTokens(normalizedTarget);
  let score = 0;
  for (const token of queryTokens) {
    const variants = getTokenVariants(token);
    if (targetTokens.some(targetToken => variants.includes(targetToken) || getTokenVariants(targetToken).includes(token))) {
      score += 18;
    } else if (targetTokens.some(targetToken => variants.some(variant => targetToken.startsWith(variant)))) {
      score += 12;
    } else if (variants.some(variant => normalizedTarget.includes(variant))) {
      score += 8;
    } else if (token.length >= 5 && targetTokens.some(targetToken => targetToken.length >= 5 && levenshteinDistance(token, targetToken) <= 1)) {
      score += 8;
    }
  }

  if (queryTokens.length > 1 && queryTokens.every(token => normalizedTarget.includes(token))) {
    score += 20;
  }

  return score;
}
