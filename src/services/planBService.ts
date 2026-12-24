import { getAhoraInfo, AhoraInfo } from './nowService.js';
import { getOrCreateUserConfig } from '../storage/index.js';
import { calculateNoWaitDecisions, NoWaitDecision } from './noWaitService.js';
import { parseJson } from '../utils/json.js';

export type PlanBStatus =
  | "recommended"
  | "same_line_better_unit"
  | "alternative_line"
  | "alternative_stop"
  | "no_good_alternative"
  | "missing_config"
  | "no_reliable_data";

export interface PlanBOption {
  status: PlanBStatus;
  codLinea?: string;
  descripcionLinea?: string;
  originType?: "configured_stop" | "current_location";
  codigoParada?: string;
  descripcionParada?: string;
  etaMinutes?: number;
  walkingTimeMinutes?: number;
  safetyMarginMinutes?: number;
  estimatedWaitAtStopMinutes?: number;
  recommendedLeaveInMinutes?: number;
  riskLevel?: "low" | "medium" | "high";
  reason: string;
  mapLinks?: {
    bus?: string;
    stop?: string;
  };
  warning?: string;
}

export interface PlanBResult {
  hasPlanB: boolean;
  primaryProblem?: string;
  recommended?: PlanBOption;
  alternatives: PlanBOption[];
  rejectedOptions?: PlanBOption[];
  message: string;
}

function mapDecisionToOption(dec: NoWaitDecision, isSameLine: boolean): PlanBOption {
  let riskLevel: "low" | "medium" | "high" | undefined;
  if (dec.status === 'leave_urgent') riskLevel = 'high';
  else if (dec.status === 'leave_now') riskLevel = 'medium';

  return {
    status: isSameLine ? 'same_line_better_unit' : 'alternative_line',
    codLinea: dec.codLinea,
    descripcionLinea: dec.descripcionLinea,
    originType: dec.originType,
    etaMinutes: dec.etaMinutes,
    walkingTimeMinutes: dec.walkingTimeMinutes,
    safetyMarginMinutes: dec.safetyMarginMinutes,
    estimatedWaitAtStopMinutes: dec.estimatedWaitAtStopMinutes,
    recommendedLeaveInMinutes: dec.recommendedLeaveInMinutes,
    riskLevel: dec.riskLevel || riskLevel,
    reason: dec.status,
    mapLinks: dec.mapLinks,
    warning: dec.warning
  };
}

export async function getPlanB(telegramChatId: string, testAhoraInfos?: AhoraInfo[]): Promise<PlanBResult> {
  const userConf = await getOrCreateUserConfig(telegramChatId);
  const walk = userConf.walkingTimeMinutes || 5;
  const margin = userConf.safetyMarginMinutes || 1.5;

  const ahoraInfos = testAhoraInfos || await getAhoraInfo(telegramChatId);
  const primaryInfo = ahoraInfos[0];

  if (!primaryInfo) {
    return {
      hasPlanB: false,
      alternatives: [],
      message: "Para buscarte un Plan B, primero necesito que tengas una línea y parada configuradas."
    };
  }

  const primaryDecision = calculateNoWaitDecisions(telegramChatId, [primaryInfo], walk, margin)[0];
  if (!primaryDecision) {
    return {
      hasPlanB: false,
      alternatives: [],
      message: "Para buscarte un Plan B, primero necesito que tengas una línea y parada configuradas."
    };
  }

  // La "opción actual" es la primera línea configurada/consultada, no la mejor opción ya ordenada.
  if (primaryDecision.status === 'leave_now' || primaryDecision.status === 'wait_home') {
    return {
      hasPlanB: false,
      alternatives: [],
      message: "Tu opción actual ya es buena. No necesitás Plan B."
    };
  }

  const alternatives: PlanBOption[] = [];
  const rejectedOptions: PlanBOption[] = [];

  const alternativeDecisions = calculateNoWaitDecisions(telegramChatId, ahoraInfos.slice(1), walk, margin);

  // Agregar otras líneas como alternativas, ya ordenadas por conveniencia.
  for (const dec of alternativeDecisions) {
    if (dec.status === 'leave_now' || dec.status === 'wait_home' || dec.status === 'leave_urgent') {
      alternatives.push(mapDecisionToOption(dec, false));
    } else {
      rejectedOptions.push(mapDecisionToOption(dec, false));
    }
  }

  // Agregar siguientes internos de la misma línea actual.
  if (primaryInfo.followingBuses && primaryInfo.followingBuses.length > 0) {
    const pseudoInfos: AhoraInfo[] = primaryInfo.followingBuses.map(fb => ({
      ...primaryInfo,
      busLat: fb.lat,
      busLng: fb.lng,
      interno: fb.interno,
      etaMinutes: fb.etaMinutes,
      freshness: fb.freshness as any,
      confidence: fb.confidence as any,
      followingBuses: undefined,
      error: undefined,
      noBuses: undefined
    }));

    const followingDecisions = calculateNoWaitDecisions(telegramChatId, pseudoInfos, walk, margin);
    for (const dec of followingDecisions) {
      if (dec.status === 'leave_now' || dec.status === 'wait_home' || dec.status === 'leave_urgent') {
        const opt = mapDecisionToOption(dec, true);
        alternatives.push(opt);
      } else {
        rejectedOptions.push(mapDecisionToOption(dec, true));
      }
    }
  }

  // Sort alternatives by rank
  const statusRank: Record<string, number> = {
    'leave_now': 1,
    'wait_home': 2,
    'leave_urgent': 3,
    'no_reliable_data': 4,
    'too_late': 5,
    'missing_config': 6
  };

  alternatives.sort((a, b) => {
    const rankA = statusRank[a.reason] || 99;
    const rankB = statusRank[b.reason] || 99;
    if (rankA !== rankB) return rankA - rankB;
    if (a.reason === 'wait_home' && a.recommendedLeaveInMinutes !== undefined && b.recommendedLeaveInMinutes !== undefined) {
      return a.recommendedLeaveInMinutes - b.recommendedLeaveInMinutes;
    }
    return 0;
  });

  if (alternatives.length > 0) {
    const recommended = alternatives[0];
    recommended.status = 'recommended';
    
    const rest = alternatives.slice(1);
    
    console.log(`[PlanB Decision] recommended=${recommended.codLinea} status=${recommended.reason}`);
    
    return {
      hasPlanB: true,
      recommended: recommended,
      alternatives: rest,
      rejectedOptions: rejectedOptions,
      message: "Plan B encontrado."
    };
  }

  // Sin alternativas válidas
  if (primaryDecision.status === 'missing_config' && alternativeDecisions.every(d => d.status === 'missing_config')) {
    return {
      hasPlanB: false,
      alternatives: [],
      message: "Para buscarte un Plan B, primero necesito que tengas una línea y parada configuradas."
    };
  } else if (primaryDecision.status === 'no_reliable_data' && alternativeDecisions.every(d => d.status === 'no_reliable_data')) {
    return {
      hasPlanB: false,
      alternatives: [],
      message: "No puedo recomendar un Plan B con seguridad porque los datos están desactualizados."
    };
  } else {
    // Check if it was single line without following buses
    const userLines = parseJson<string[]>(userConf.selectedLineCodesJson, []);
    if (userLines.length <= 1) {
      return {
        hasPlanB: false,
        alternatives: [],
        message: "No encontré un Plan B mejor con tus líneas configuradas. Podés agregar más líneas para que compare alternativas."
      };
    }
    
    return {
      hasPlanB: false,
      alternatives: [],
      message: "No encontré un Plan B mejor por ahora. La mejor opción sigue siendo esperar y volver a consultar en unos minutos."
    };
  }
}
