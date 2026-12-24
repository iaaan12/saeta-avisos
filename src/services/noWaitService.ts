import { getAhoraInfo } from './nowService.js';
import { getOrCreateUserConfig } from '../storage/index.js';

export interface NoWaitDecision {
  codLinea: string;
  descripcionLinea?: string;
  originType?: 'configured_stop' | 'current_location';
  status: 'wait_home' | 'leave_now' | 'leave_urgent' | 'too_late' | 'no_reliable_data' | 'missing_config';
  message: string;
  etaMinutes?: number;
  walkingTimeMinutes?: number;
  safetyMarginMinutes?: number;
  recommendedLeaveInMinutes?: number;
  estimatedWaitAtStopMinutes?: number;
  riskLevel?: 'low' | 'medium' | 'high';
  mapLinks?: {
    bus?: string;
    stop?: string;
  };
  warning?: string;
}

export async function getNoWaitDecision(telegramChatId: string): Promise<NoWaitDecision[]> {
  const userConf = await getOrCreateUserConfig(telegramChatId);
  const walk = userConf.walkingTimeMinutes || 5;
  const margin = userConf.safetyMarginMinutes || 1.5;

  const ahoraInfos = await getAhoraInfo(telegramChatId);
  console.log(`[NoWait] Evaluando ${ahoraInfos.length} líneas.`);

  return calculateNoWaitDecisions(telegramChatId, ahoraInfos, walk, margin);
}

export function calculateNoWaitDecisions(telegramChatId: string, ahoraInfos: any[], walk: number, margin: number): NoWaitDecision[] {
  let decisions: NoWaitDecision[] = [];

  for (const info of ahoraInfos) {
    let dec: NoWaitDecision = {
      codLinea: info.codLinea,
      descripcionLinea: info.descripcionLinea,
      originType: info.originType,
      status: 'missing_config',
      message: ''
    };

    if (info.error) {
      const normalizedError = String(info.error).toLowerCase();
      if (normalizedError.includes('no tienes ninguna línea') || normalizedError.includes('falta configurar') || normalizedError.includes('parada no encontrada')) {
        dec.status = 'missing_config';
        dec.message = info.error;
      } else if (normalizedError.includes('ya pas') || normalizedError.includes('inactivo')) {
        dec.status = 'too_late';
        dec.message = 'No conviene salir por este colectivo porque ya pasó o no está activo.';
      } else {
        dec.status = 'no_reliable_data';
        dec.message = info.error;
      }
      decisions.push(dec);
      continue;
    }

    if (info.noBuses) {
      dec.status = 'too_late';
      dec.message = 'No hay coches transmitiendo en este momento.';
      decisions.push(dec);
      continue;
    }

    if (info.freshness === 'very_stale' || info.confidence === 'unreliable') {
      dec.status = 'no_reliable_data';
      dec.message = 'El dato no está lo suficientemente actualizado para decirte que salgas.';
      dec.warning = 'Recomendación: Revisá el mapa o esperá una nueva actualización.';
      dec.mapLinks = {
        bus: info.busLat && info.busLng ? `https://www.google.com/maps?q=${info.busLat},${info.busLng}` : undefined,
        stop: info.paradaLat && info.paradaLng ? `https://www.google.com/maps?q=${info.paradaLat},${info.paradaLng}` : undefined
      };
      decisions.push(dec);
      continue;
    }

    if (info.etaMinutes === undefined) {
      dec.status = 'no_reliable_data';
      dec.message = 'Falta información de tiempo estimado.';
      decisions.push(dec);
      continue;
    }

    const tiempoParaSalir = info.etaMinutes - walk - margin;
    dec.etaMinutes = info.etaMinutes;
    dec.walkingTimeMinutes = walk;
    dec.safetyMarginMinutes = margin;
    dec.mapLinks = {
      bus: info.busLat && info.busLng ? `https://www.google.com/maps?q=${info.busLat},${info.busLng}` : undefined,
      stop: info.paradaLat && info.paradaLng ? `https://www.google.com/maps?q=${info.paradaLat},${info.paradaLng}` : undefined
    };

    if (tiempoParaSalir > 3) {
      dec.status = 'wait_home';
      dec.recommendedLeaveInMinutes = Math.round(tiempoParaSalir);
      dec.estimatedWaitAtStopMinutes = Math.round(margin);
      const lineName = info.descripcionLinea || info.codLinea;
      dec.message = `Todavía no salgas. El ${lineName} llega en ~${info.etaMinutes} min y vos tardás ${walk} min caminando. Te conviene salir en unos ${Math.round(tiempoParaSalir)} min para esperar lo mínimo posible.`;
    } else if (tiempoParaSalir >= 0 && tiempoParaSalir <= 3) {
      dec.status = 'leave_now';
      dec.riskLevel = 'medium';
      const lineName = info.descripcionLinea || info.codLinea;
      dec.message = `Salí ahora. El ${lineName} llega en ~${info.etaMinutes} min y vos tardás ${walk} min caminando. Vas con margen justo.`;
    } else if (tiempoParaSalir < 0 && info.etaMinutes > 0) {
      dec.status = 'leave_urgent';
      dec.riskLevel = 'high';
      const lineName = info.descripcionLinea || info.codLinea;
      dec.message = `Salí ya. El ${lineName} llega en ~${info.etaMinutes} min y vos tardás ${walk} min caminando. Vas muy justo.`;
      dec.warning = 'Puede que llegues con poco margen.';
    } else {
      dec.status = 'too_late';
      dec.message = `El ${info.codLinea} ya pasó o está a 0 minutos.`;
    }

    console.log(`[NoWait Decision] línea=${info.codLinea} status=${dec.status} t_salir=${tiempoParaSalir.toFixed(2)}`);
    decisions.push(dec);
  }

  const statusRank: Record<string, number> = {
    'leave_now': 1,
    'wait_home': 2,
    'leave_urgent': 3,
    'no_reliable_data': 4,
    'too_late': 5,
    'missing_config': 6
  };

  decisions.sort((a, b) => {
    if (statusRank[a.status] !== statusRank[b.status]) {
      return statusRank[a.status] - statusRank[b.status];
    }
    if (a.status === 'wait_home' && a.recommendedLeaveInMinutes !== undefined && b.recommendedLeaveInMinutes !== undefined) {
      return a.recommendedLeaveInMinutes - b.recommendedLeaveInMinutes;
    }
    return 0;
  });

  return decisions;
}
