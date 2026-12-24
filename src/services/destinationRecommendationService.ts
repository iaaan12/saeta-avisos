import { getNoWaitDecision, NoWaitDecision } from './noWaitService.js';
import { resolveDestination } from './destinationResolver.js';
import { getOrCreateUserConfig, getParada, getRouteNodes } from '../storage/index.js';
import { getRouteProgressKm } from '../eta/route-progress.js';
import { getEffectiveStopForLine } from './nowService.js';
import prisma from '../storage/prisma.js';
import { normalizeText } from '../utils/normalizer.js';
import { parseJson } from '../utils/json.js';

export type DestinationRecommendationStatus =
  | "recommended"
  | "ambiguous_destination"
  | "destination_not_found"
  | "missing_user_config"
  | "no_route_found"
  | "no_reliable_data";

export interface DestinationCandidate {
  codigoParada?: string;
  descripcionParada: string;
  lat?: number;
  lng?: number;
  codLinea?: string;
  descripcionLinea?: string;
  score?: number;
  reason?: string;
}

export interface DestinationRecommendation {
  status: DestinationRecommendationStatus;
  destinationQuery: string;
  resolvedDestination?: DestinationCandidate;
  options?: DestinationCandidate[];
  recommendedLine?: {
    codLinea: string;
    descripcionLinea: string;
  };
  recommendedStop?: {
    codigoParada: string;
    descripcionParada: string;
    lat?: number;
    lng?: number;
  };
  etaMinutes?: number;
  walkingTimeMinutes?: number;
  safetyMarginMinutes?: number;
  recommendedLeaveInMinutes?: number;
  riskLevel?: "low" | "medium" | "high";
  originType?: "configured_stop" | "current_location";
  message: string;
  mapLinks?: {
    bus?: string;
    stop?: string;
    destination?: string;
  };
  warning?: string;
}

export const PENDING_DESTINATION_TTL_MS = 30 * 60 * 1000;

export function isDestinationAheadOnRoute(
  routeNodes: { lat: number; lng: number }[],
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  minimumProgressKm = 0.05
) {
  if (routeNodes.length < 2) return false;
  const originProgress = getRouteProgressKm(routeNodes, origin);
  const destinationProgress = getRouteProgressKm(routeNodes, destination);
  return destinationProgress > originProgress + minimumProgressKm;
}

async function filterReachableDestinations(
  state: Awaited<ReturnType<typeof getOrCreateUserConfig>>,
  candidates: DestinationCandidate[]
) {
  const checks = await Promise.all(candidates.map(async candidate => {
    if (!candidate.codLinea || !candidate.codigoParada) return null;
    const { codParada: originStopCode } = getEffectiveStopForLine(state, candidate.codLinea);
    if (!originStopCode) return candidate;

    const [originStop, destinationStop] = await Promise.all([
      getParada(candidate.codLinea, originStopCode),
      getParada(candidate.codLinea, candidate.codigoParada)
    ]);
    const routeNodes = getRouteNodes(candidate.codLinea) ?? [];
    if (!originStop || !destinationStop || routeNodes.length < 2) return null;
    return isDestinationAheadOnRoute(routeNodes, originStop, destinationStop) ? candidate : null;
  }));
  return checks.filter((candidate): candidate is DestinationCandidate => Boolean(candidate));
}

export async function savePendingDestination(telegramChatId: string, destinationQuery: string) {
  await prisma.userConfig.update({
    where: { telegramChatId },
    data: {
      pendingDestinationQuery: destinationQuery,
      pendingDestinationUpdatedAt: new Date()
    }
  });
}

export async function clearPendingDestination(telegramChatId: string) {
  await prisma.userConfig.update({
    where: { telegramChatId },
    data: {
      pendingDestinationQuery: null,
      pendingDestinationUpdatedAt: null
    }
  });
}

export function isPendingDestinationFresh(updatedAt: Date | null | undefined): boolean {
  if (!updatedAt) return false;
  return Date.now() - updatedAt.getTime() <= PENDING_DESTINATION_TTL_MS;
}

export async function getFreshPendingDestination(telegramChatId: string): Promise<string | null> {
  const state = await getOrCreateUserConfig(telegramChatId);
  const query = (state as any).pendingDestinationQuery as string | null | undefined;
  const updatedAt = (state as any).pendingDestinationUpdatedAt as Date | null | undefined;
  if (!query || !isPendingDestinationFresh(updatedAt)) {
    if (query) await clearPendingDestination(telegramChatId);
    return null;
  }
  return query;
}

export async function recommendForDestination({
  telegramChatId,
  destinationQuery,
  decisionsOverride
}: {
  telegramChatId: string;
  destinationQuery: string;
  decisionsOverride?: NoWaitDecision[];
}): Promise<DestinationRecommendation> {
  const state = await getOrCreateUserConfig(telegramChatId);
  const userLineCodes = parseJson<string[]>(state.selectedLineCodesJson, []);

  if (userLineCodes.length === 0) {
    await savePendingDestination(telegramChatId, destinationQuery);
    return {
      status: "missing_user_config",
      destinationQuery,
      message: "No tenés ninguna línea configurada. Agregá al menos una línea para que pueda buscar una recomendación hacia tu destino."
    };
  }

  // 1. Resolver Destino
  const candidates = await resolveDestination(destinationQuery, userLineCodes);

  if (candidates.length === 0) {
    await clearPendingDestination(telegramChatId);
    return {
      status: "destination_not_found",
      destinationQuery,
      message: "No encontré una opción para ese destino dentro de tus líneas configuradas. Probá escribir una calle, barrio, parada conocida o agregá más líneas para que pueda comparar mejor."
    };
  }

  // Desduplicar candidatos por descripción para evitar mostrar "Centro" 5 veces igual
  const uniqueDescMap = new Map<string, DestinationCandidate[]>();
  for (const c of candidates) {
    const key = normalizeText(c.descripcionParada);
    if (!uniqueDescMap.has(key)) {
      uniqueDescMap.set(key, []);
    }
    uniqueDescMap.get(key)!.push(c);
  }

  const uniqueGroups = Array.from(uniqueDescMap.values())
    .map(group => ({
      candidates: group,
      score: Math.max(...group.map(c => c.score ?? 0))
    }))
    .sort((a, b) => b.score - a.score);

  const topGroup = uniqueGroups[0];
  const secondScore = uniqueGroups[1]?.score ?? 0;
  const clearWinner =
    topGroup.score >= 80 ||
    (topGroup.score >= 50 && topGroup.score - secondScore >= 15) ||
    (topGroup.score >= 35 && topGroup.score - secondScore >= 25);

  // Si hay varios nombres de parada y ningún ganador claro, pedimos aclaración.
  if (uniqueGroups.length > 1 && !clearWinner) {
    await clearPendingDestination(telegramChatId);
    // Tomamos hasta 5 opciones diferentes para que el usuario elija
    const options = uniqueGroups.slice(0, 5).map(g => g.candidates[0]);
    return {
      status: "ambiguous_destination",
      destinationQuery,
      options,
      message: `Encontré varias paradas que pueden ser "${destinationQuery}". ¿Cuál querés usar como destino?`
    };
  }

  // Si llegamos acá, significa que todos los candidatos apuntan a la misma descripción de parada (mismo destino real)
  const targetCandidates = await filterReachableDestinations(state, topGroup.candidates);
  if (targetCandidates.length === 0) {
    await clearPendingDestination(telegramChatId);
    return {
      status: 'no_route_found',
      destinationQuery,
      message: 'Encontré ese destino, pero no pude verificar que quede adelante de tu origen en el recorrido. No voy a recomendar una dirección insegura.'
    };
  }
  const targetDesc = targetCandidates[0].descripcionParada;

  // 2. Elegir línea recomendada y ETA
  // En este punto, tenemos 1 o más líneas del usuario que van a este destino.
  // Pero necesitamos saber *dónde* está el usuario ahora para calcular el ETA de cada línea y compararlas.
  // "nowService" y "noWaitService" usan la parada *origen* configurada del usuario.

  // Calculamos las decisiones de "no quiero esperar" para TODAS las líneas del usuario
  const decisions = decisionsOverride ?? await getNoWaitDecision(telegramChatId);
  
  // Filtramos solo las decisiones de las líneas que efectivamente pasan por el destino (que están en targetCandidates)
  const validLinesForDestination = targetCandidates.map(c => c.codLinea);
  const optionsForDestination = decisions.filter(d => validLinesForDestination.includes(d.codLinea));

  if (optionsForDestination.length === 0) {
    await clearPendingDestination(telegramChatId);
    return {
      status: "no_route_found",
      destinationQuery,
      message: "Tus líneas van a ese destino, pero no pudimos obtener información en vivo. Probá en unos minutos."
    };
  }

  if (optionsForDestination.every(d => d.status === 'missing_config')) {
    await savePendingDestination(telegramChatId, destinationQuery);
    return {
      status: "missing_user_config",
      destinationQuery,
      resolvedDestination: targetCandidates[0],
      message: `Encontré el destino *${targetDesc}*, pero me falta saber desde dónde salís. Mandame tu ubicación actual por Telegram o configurá tu parada de origen para recomendarte bien.`
    };
  }

  if (optionsForDestination.every(d => d.status === 'no_reliable_data')) {
    await clearPendingDestination(telegramChatId);
    return {
      status: "no_reliable_data",
      destinationQuery,
      resolvedDestination: targetCandidates[0],
      message: `Encontré el destino *${targetDesc}*, pero ahora los datos de llegada no son fiables. Probá de nuevo en unos minutos.`
    };
  }

  // optionsForDestination ya viene ordenado por conveniencia desde getNoWaitDecision (low risk, wait_home, etc.)
  const bestOption = optionsForDestination.find(d => d.status !== 'missing_config' && d.status !== 'no_reliable_data') ?? optionsForDestination[0];

  // Buscamos el candidato exacto (parada de destino) que corresponde a esta línea ganadora
  const bestTargetCandidate = targetCandidates.find(c => c.codLinea === bestOption.codLinea)!;

  // Llenar datos de línea
  const lineaInfo = await prisma.linea.findUnique({ where: { codLinea: bestOption.codLinea } });

  const rec: DestinationRecommendation = {
    status: "recommended",
    destinationQuery,
    resolvedDestination: bestTargetCandidate,
    recommendedLine: {
      codLinea: bestOption.codLinea,
      descripcionLinea: lineaInfo?.descripcion || bestOption.codLinea
    },
    recommendedStop: {
      codigoParada: bestTargetCandidate.codigoParada!,
      descripcionParada: bestTargetCandidate.descripcionParada,
      lat: bestTargetCandidate.lat,
      lng: bestTargetCandidate.lng
    },
    etaMinutes: bestOption.etaMinutes,
    walkingTimeMinutes: bestOption.walkingTimeMinutes,
    safetyMarginMinutes: bestOption.safetyMarginMinutes,
    recommendedLeaveInMinutes: bestOption.recommendedLeaveInMinutes,
    riskLevel: bestOption.riskLevel,
    originType: bestOption.originType,
    message: "", // Se llena abajo
    mapLinks: {
      ...bestOption.mapLinks,
      destination: bestTargetCandidate.lat !== undefined && bestTargetCandidate.lng !== undefined
        ? `https://www.google.com/maps?q=${bestTargetCandidate.lat},${bestTargetCandidate.lng}`
        : undefined
    },
    warning: bestOption.warning
  };

  const etaStr = rec.etaMinutes !== undefined ? `~${rec.etaMinutes} min` : 'Sin datos fiables';
  let leaveStr = '';
  if (bestOption.status === 'leave_now' || bestOption.status === 'leave_urgent') {
    leaveStr = '¡Salí ya mismo!';
  } else if (bestOption.status === 'wait_home' && rec.recommendedLeaveInMinutes !== undefined) {
    leaveStr = `Te conviene salir en ~${Math.max(1, rec.recommendedLeaveInMinutes)} min.`;
  } else if (bestOption.status === 'too_late') {
    leaveStr = 'Parece que ya pasó o no llegás.';
  } else {
    leaveStr = 'No tengo datos suficientes para decirte cuándo salir.';
  }

  let finalMsg = `Para ir a *${destinationQuery}*, te recomiendo:\n\n`;
  finalMsg += `🚌 *${rec.recommendedLine!.codLinea}* ${rec.recommendedLine!.descripcionLinea}\n`;
  finalMsg += `🚏 Bajarte cerca de: *${rec.recommendedStop!.descripcionParada}*\n`;
  const originText = rec.originType === 'current_location' ? 'desde tu ubicación actual' : 'desde tu parada configurada';
  finalMsg += `⏱️ Próximo colectivo ${originText}: *${etaStr}*\n`;
  if (rec.walkingTimeMinutes !== undefined) {
    finalMsg += `🚶 Caminata a tu parada: *${rec.walkingTimeMinutes} min*\n`;
  }
  
  if (rec.riskLevel) {
    const riskEmoji = rec.riskLevel === 'low' ? '✅' : rec.riskLevel === 'medium' ? '⚠️' : '🚨';
    const riskWord = rec.riskLevel === 'low' ? 'bajo' : rec.riskLevel === 'medium' ? 'medio' : 'alto';
    finalMsg += `${riskEmoji} Riesgo: *${riskWord}*\n`;
  }
  
  finalMsg += `\n${leaveStr}`;

  rec.message = finalMsg;

  await clearPendingDestination(telegramChatId);

  return rec;
}
