import TelegramBot from 'node-telegram-bot-api';
import { loadConfig } from '../config/index.js';
import { fetchPosicionesLinea } from '../saeta-client/index.js';
import { 
  getAllActiveUserConfigs, getAllLineas, getParada, saveBusPositions, 
  getLastPositions, shouldAlert, upsertAlertState, cleanOldAlerts, 
  getRouteNodes, updateBusTrackingState, getBusTrackingState, prisma,
  alertDeliveryKey, beginAlertDelivery, markAlertDeliveryFailed, markAlertDeliverySent,
  cleanOldAlertDeliveries, getActiveWatchedLineCodes, listActiveBusWatchesForLine,
  markBusWatchNotified, expireBusWatches, cancelBusWatch
} from '../storage/index.js';
import { setRuntimeState } from '../storage/runtime-state.js';
import { calculateETAForBus } from '../eta/index.js';
import { getRouteProgressKm, getDynamicStopToleranceKm, detectStopCrossing } from '../eta/route-progress.js';
import { deleteExpiredPendingSaldoQueries } from '../storage/pendingSaldoQueries.js';
import { getEffectiveStopForLine } from '../services/nowService.js';
import { expirePendingActions } from '../security/pending-actions.js';
import { deleteExpiredConversations } from '../bot/ai-core/conversation-store.js';
import { deleteUsersPastRetention } from '../security/access-service.js';
import { isAuthorized } from '../security/access-service.js';
import { sendBotResponse } from '../bot/sendBotResponse.js';
import { formatProgressiveMessage, getPublicLineLabel } from '../bot/presentation/presenter.js';

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function getSchedulerLineCodes(user: { selectedLineCodesJson?: string | null }): string[] {
  return parseJson<string[]>(user.selectedLineCodesJson, []).filter(Boolean);
}

export function getSchedulerStopForLine(
  user: {
    selectedStopsJson?: string | null;
    temporaryStopsJson?: string | null;
    currentLocationUpdatedAt?: Date | null;
  },
  codLinea: string
) {
  return getEffectiveStopForLine(user, codLinea);
}

function isNearTargetTime(targetTimeStr: string, lookaheadMins: number): boolean {
  const now = new Date();
  const saltaNow = new Date(now.toLocaleString("en-US", {timeZone: "America/Argentina/Salta"}));
  const currentMins = saltaNow.getHours() * 60 + saltaNow.getMinutes();
  
  const [h, m] = targetTimeStr.split(':').map(Number);
  const targetMins = h * 60 + m;
  
  let diff = targetMins - currentMins;
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  
  return diff >= -5 && diff <= lookaheadMins;
}

export function startScheduler(bot: TelegramBot | null) {
  const config = loadConfig();
  let effectivePollInterval = config.defaultPollIntervalSeconds;
  let lastHourlyCleanupAt = 0;
  let lastDailyCleanupAt = 0;
  let stopped = false;
  let loopTimer: NodeJS.Timeout | null = null;
  
  const paradasCache = new Map<string, any>();
  async function getParadaCached(codLinea: string, codParada: string) {
    const key = `${codLinea}_${codParada}`;
    if (paradasCache.has(key)) return paradasCache.get(key);
    const p = await getParada(codLinea, codParada);
    if (p) paradasCache.set(key, p);
    return p;
  }

  async function cleanDatabase() {
    const now = Date.now();
    if (now - lastHourlyCleanupAt < config.cleanupIntervalMinutes * 60_000) return;
    lastHourlyCleanupAt = now;
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      await prisma.busPosition.deleteMany({ where: { timestamp: { lt: sevenDaysAgo } } });
      
      await deleteExpiredPendingSaldoQueries();
      await expirePendingActions();
      await deleteExpiredConversations();
      await cleanOldAlerts(24);
      await cleanOldAlertDeliveries(7);
      await expireBusWatches();
      const locationExpiry = new Date(now - 2 * 60 * 60 * 1000);
      await prisma.userConfig.updateMany({
        where: { currentLocationUpdatedAt: { lt: locationExpiry } },
        data: {
          currentLocationLat: null,
          currentLocationLng: null,
          currentLocationUpdatedAt: null,
          temporaryStopsJson: '{}'
        }
      });
      const recurringIntentExpiry = new Date(now - 30 * 60 * 1000);
      await prisma.userConfig.updateMany({
        where: { pendingRecurringAlertUpdatedAt: { lt: recurringIntentExpiry } },
        data: { pendingRecurringAlertLine: null, pendingRecurringAlertUpdatedAt: null }
      });
      if (now - lastDailyCleanupAt >= 24 * 60 * 60 * 1000) {
        lastDailyCleanupAt = now;
        const ninetyDaysAgo = new Date(now - 90 * 24 * 60 * 60 * 1000);
        await prisma.stopPassage.deleteMany({ where: { passedAt: { lt: ninetyDaysAgo } } });
        await deleteUsersPastRetention();
      }
    } catch(e) {
      console.error("[Scheduler] Error en limpieza:", e);
    }
  }

  async function loop() {
    if (stopped) return;
    const cycleStartedAt = Date.now();
    let busesObserved = 0;
    let alertsSent = 0;
    let alertFailures = 0;
    let lineErrors = 0;
    try {
      const allUsers = await getAllActiveUserConfigs();
      effectivePollInterval = allUsers.some(user => user.monitorAllLines)
        ? config.allLinesPollIntervalSeconds
        : config.defaultPollIntervalSeconds;
      const users = allUsers.filter(u => {
        if (!u.targetTime) return true;
        return isNearTargetTime(u.targetTime, 30);
      });
      
      const allLineasDb = await getAllLineas();
      const lineaByCode = new Map(allLineasDb.map(linea => [linea.codLinea, linea]));
      const lineasToPoll = new Set<string>();
      users.forEach(u => {
        if (u.monitorAllLines) allLineasDb.forEach(l => lineasToPoll.add(l.codLinea));
        else getSchedulerLineCodes(u).forEach((l: string) => lineasToPoll.add(l));
      });
      for (const codLinea of await getActiveWatchedLineCodes()) lineasToPoll.add(codLinea);

      for (const codLinea of lineasToPoll) {
        try {
          const rawPos = await fetchPosicionesLinea(codLinea);
          busesObserved += rawPos.length;
          const posData = rawPos.map(p => ({ 
            codLinea, interno: p.interno, lat: p.latitud, lng: p.longitud, 
            orientacion: p.orientacion, proximaParada: p.proximaParada || '', 
            vehiculoRampa: p.vehiculoRampa, vehiculoNoVisibles: p.vehiculoNoVisibles, timestamp: new Date() 
          }));
          await saveBusPositions(posData);
          const routeNodes = getRouteNodes(codLinea);
          const trackingByBus = new Map<string, Awaited<ReturnType<typeof updateBusTrackingState>>>();
          const monitoredStops = new Set<string>();
          for (const user of users) {
            const stop = getSchedulerStopForLine(user, codLinea).codParada;
            if (stop) monitoredStops.add(stop);
          }
          const activeWatches = await listActiveBusWatchesForLine(codLinea);
          activeWatches.forEach(watch => monitoredStops.add(watch.codigoParada));

          // Update tracking state for all buses in this line
          for (const p of rawPos) {
            const currentProgress = getRouteProgressKm(routeNodes || [], { lat: p.latitud, lng: p.longitud });
            const oldState = await getBusTrackingState(codLinea, p.interno);
            const newState = await updateBusTrackingState(codLinea, p.interno, p.latitud, p.longitud, currentProgress, oldState);
            trackingByBus.set(p.interno, newState);

            // Ver si cruzó alguna parada monitoreada
            if (oldState && oldState.lastProgressKm !== null) {
              const speed = newState.speedKmh ?? 15;
              const tolerance = getDynamicStopToleranceKm(speed, effectivePollInterval);

              for (const codParada of monitoredStops) {
                const parada = await getParadaCached(codLinea, codParada);
                if (!parada) continue;
                const stopProgress = getRouteProgressKm(routeNodes || [], { lat: parada.lat, lng: parada.lng });

                if (detectStopCrossing(oldState.lastProgressKm, currentProgress, stopProgress, tolerance)) {
                  // Prevenir duplicados (últimos 20 min)
                  const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);
                  const recent = await prisma.stopPassage.findFirst({
                    where: { codLinea, codigoParada: codParada, interno: p.interno, passedAt: { gte: twentyMinsAgo } }
                  });
                  if (!recent) {
                    await prisma.stopPassage.create({
                      data: { codLinea, codigoParada: codParada, interno: p.interno, passedAt: new Date(), progressKm: currentProgress }
                    });
                    console.log(`[Cruce] Línea ${codLinea} Interno ${p.interno} pasó la parada ${codParada}`);
                  }
                }
              }
            }
          }

          const historyByBus = new Map<string, Awaited<ReturnType<typeof getLastPositions>>>();
          await Promise.all(posData.map(async pos => {
            historyByBus.set(pos.interno, await getLastPositions(codLinea, pos.interno, 3));
          }));

          // Chequear Alertas
          for (const user of users) {
            const isMonitoring = user.monitorAllLines || getSchedulerLineCodes(user).includes(codLinea);
            if (!isMonitoring) continue;
            
            const { codParada, originType } = getSchedulerStopForLine(user, codLinea);
            if (!codParada) continue;
            
            const parada = await getParadaCached(codLinea, codParada);
            if (!parada) continue;

            for (const pos of posData) {
              const history = historyByBus.get(pos.interno) ?? [];
              const trackingState = trackingByBus.get(pos.interno) ?? null;
              const etaRes = calculateETAForBus(codLinea, pos.interno, history, { lat: parada.lat, lng: parada.lng }, routeNodes, trackingState, effectivePollInterval);
              
              if (!etaRes) continue;

              // Seguridad
              if (etaRes.freshness === 'very_stale' || etaRes.confidence === 'unreliable') continue;

              if (etaRes.etaMinutes <= user.walkingTimeMinutes + user.safetyMarginMinutes) {
                if (bot && await shouldAlert(user.telegramChatId, codLinea, pos.interno, 20)) {
                  const delivery = await beginAlertDelivery({
                    idempotencyKey: alertDeliveryKey(user.telegramChatId, codLinea, pos.interno, 20),
                    telegramChatId: user.telegramChatId,
                    codLinea,
                    interno: pos.interno
                  });
                  if (delivery) {
                    try {
                      let warning = etaRes.freshness === 'stale' ? `\n⚠️ La ubicación no actualiza hace ${etaRes.secondsSinceChanged}s. ETA estimado con predicción.` : '';
                      
                      const urlBus = `https://www.google.com/maps?q=${pos.lat},${pos.lng}`;
                      const urlStop = `https://www.google.com/maps?q=${parada.lat},${parada.lng}`;

                      const buttons = [[
                            { text: '🚌 Ver colectivo', url: urlBus },
                            { text: '🚏 Ver parada', url: urlStop }
                          ]];

                      const linea = lineaByCode.get(codLinea);
                      const lineLabel = getPublicLineLabel({ code: codLinea, description: linea?.descripcion });
                      await sendBotResponse({
                        bot,
                        chatId: user.telegramChatId,
                        response: formatProgressiveMessage({
                          icon: '🏃',
                          title: 'Salí ahora',
                          subtitle: lineLabel,
                          facts: [
                            `🚌 Llega en ~${etaRes.etaMinutes} min`,
                            `🚏 ${parada.descripcionParada}`,
                            `🆔 Interno ${pos.interno}`
                          ],
                          warning: warning ? warning.replace(/^\n?⚠️\s*/, '') : undefined,
                          note: originType === 'current_location' ? 'Calculado desde tu ubicación actual' : 'Datos en vivo',
                          buttons
                        })
                      });
                      await upsertAlertState(user.telegramChatId, codLinea, pos.interno, etaRes.etaMinutes);
                      await markAlertDeliverySent(delivery.id);
                      alertsSent++;
                    } catch (err: any) {
                      await markAlertDeliveryFailed(delivery.id, err).catch(() => undefined);
                      alertFailures++;
                      console.warn(`[Scheduler] Error enviando alerta: ${err.message}`);
                    }
                  }
                }
              }
            }
          }

          for (const watch of activeWatches) {
            if (!await isAuthorized(watch.telegramChatId)) {
              await cancelBusWatch(watch.id, watch.telegramChatId);
              continue;
            }
            const pos = posData.find(item => item.interno === watch.interno);
            if (!pos) continue;
            const parada = await getParadaCached(codLinea, watch.codigoParada);
            if (!parada) continue;
            const history = historyByBus.get(pos.interno) ?? [];
            const trackingState = trackingByBus.get(pos.interno) ?? null;
            const etaRes = calculateETAForBus(codLinea, pos.interno, history, { lat: parada.lat, lng: parada.lng }, routeNodes, trackingState, effectivePollInterval);
            if (!etaRes || etaRes.etaMinutes > watch.thresholdMinutes || etaRes.etaMinutes < 0) continue;
            if (etaRes.freshness === 'very_stale' || etaRes.confidence === 'unreliable') continue;

            const delivery = await beginAlertDelivery({
              idempotencyKey: `bus-watch:${watch.id}`,
              telegramChatId: watch.telegramChatId,
              codLinea,
              interno: watch.interno
            });
            if (!delivery || !bot) continue;
            let telegramSent = false;
            try {
              const linea = lineaByCode.get(codLinea);
              const lineLabel = getPublicLineLabel({ code: codLinea, description: linea?.descripcion });
              await sendBotResponse({
                bot,
                chatId: watch.telegramChatId,
                response: formatProgressiveMessage({
                  icon: '🔔',
                  title: `El interno ${watch.interno} está cerca`,
                  subtitle: lineLabel,
                  facts: [`🚌 Llega en ~${etaRes.etaMinutes} min`, `🚏 ${parada.descripcionParada}`],
                  note: 'Seguimiento finalizado después de este aviso.',
                  buttons: [[{ text: '🗺️ Ver colectivo', url: `https://www.google.com/maps?q=${pos.lat},${pos.lng}` }]]
                })
              });
              telegramSent = true;
              await markAlertDeliverySent(delivery.id);
              await markBusWatchNotified(watch.id);
              alertsSent++;
            } catch (error) {
              if (!telegramSent) {
                await markAlertDeliveryFailed(delivery.id, error).catch(() => undefined);
              }
              alertFailures++;
            }
          }
        } catch (e: any) {
          lineErrors++;
          console.warn(`[Scheduler] Omitiendo línea ${codLinea}: ${e.message}`);
        }
      }
      
      await cleanDatabase();
      
    } catch (e: any) { 
      console.error(`[Scheduler] Error general: ${e.message}`); 
    }
    console.log(JSON.stringify({
      event: 'scheduler_cycle',
      durationMs: Date.now() - cycleStartedAt,
      pollIntervalSeconds: effectivePollInterval,
      busesObserved,
      alertsSent,
      alertFailures,
      lineErrors
    }));
    await setRuntimeState('scheduler', {
      ok: lineErrors === 0,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - cycleStartedAt,
      pollIntervalSeconds: effectivePollInterval,
      busesObserved,
      alertsSent,
      alertFailures,
      lineErrors
    }).catch(() => undefined);
    if (!stopped) loopTimer = setTimeout(loop, effectivePollInterval * 1000);
  }
  
  loop();
  return {
    stop() {
      stopped = true;
      if (loopTimer) clearTimeout(loopTimer);
    }
  };
}
