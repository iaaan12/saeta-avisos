import { saetaFetch } from './http.js';
import type { SaetaPosicion } from './types.js';
export async function fetchPosicionesLinea(codLinea: string) { const res = await saetaFetch<{ error: number, posiciones: SaetaPosicion[] }>(`/rest/posicionesBuses/${codLinea}`); return res.posiciones || []; }
