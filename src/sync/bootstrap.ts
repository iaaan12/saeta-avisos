import { loadConfig } from '../config/index.js';
import { prisma } from '../storage/index.js';
import { syncLineas } from './sync-lineas.js';
import { syncParadas } from './sync-paradas.js';
import { loadRouteCache, setRuntimeState } from '../storage/index.js';

export interface CatalogBootstrapStatus {
  enabled: boolean;
  attempted: boolean;
  syncedLineas: boolean;
  syncedParadas: boolean;
  lineasCount: number;
  paradasCount: number;
  nodosCount: number;
  error?: string;
}

async function getCatalogCounts() {
  const [lineasCount, paradasCount, nodosCount] = await Promise.all([
    prisma.linea.count(),
    prisma.parada.count(),
    prisma.nodoRuta.count()
  ]);
  return { lineasCount, paradasCount, nodosCount };
}

export async function ensureCatalogReady(): Promise<CatalogBootstrapStatus> {
  const config = loadConfig();
  const initialCounts = await getCatalogCounts();

  if (!config.autoSyncCatalogOnStartup) {
    return {
      enabled: false,
      attempted: false,
      syncedLineas: false,
      syncedParadas: false,
      ...initialCounts
    };
  }

  const needsLineas = initialCounts.lineasCount === 0;
  const needsParadas = initialCounts.paradasCount === 0 || initialCounts.nodosCount === 0;
  if (!needsLineas && !needsParadas) {
    return {
      enabled: true,
      attempted: false,
      syncedLineas: false,
      syncedParadas: false,
      ...initialCounts
    };
  }

  let syncedLineas = false;
  let syncedParadas = false;
  try {
    if (needsLineas) {
      await syncLineas();
      syncedLineas = true;
    }

    if (needsParadas) {
      await syncParadas();
      syncedParadas = true;
    }

    const finalCounts = await getCatalogCounts();
    await setRuntimeState('catalog_sync', { ok: true, completedAt: new Date().toISOString(), ...finalCounts });
    return {
      enabled: true,
      attempted: true,
      syncedLineas,
      syncedParadas,
      ...finalCounts
    };
  } catch (error: any) {
    const finalCounts = await getCatalogCounts();
    return {
      enabled: true,
      attempted: true,
      syncedLineas,
      syncedParadas,
      ...finalCounts,
      error: error?.message || String(error)
    };
  }
}

let refreshInProgress = false;

export async function refreshCatalog() {
  if (refreshInProgress) return { skipped: true, reason: 'already_running' };
  refreshInProgress = true;
  try {
    await syncLineas();
    await syncParadas();
    const counts = await getCatalogCounts();
    const cache = await loadRouteCache();
    const result = { ok: true, completedAt: new Date().toISOString(), ...counts, cache };
    await setRuntimeState('catalog_sync', result);
    return result;
  } catch (error) {
    const result = { ok: false, completedAt: new Date().toISOString(), error: error instanceof Error ? error.message : String(error) };
    await setRuntimeState('catalog_sync', result).catch(() => undefined);
    throw error;
  } finally {
    refreshInProgress = false;
  }
}

export function startCatalogRefreshLoop() {
  const config = loadConfig();
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      try { await refreshCatalog(); } catch (error) {
        console.warn(`[Catalog] Error de actualización periódica: ${error instanceof Error ? error.message : String(error)}`);
      }
      schedule();
    }, config.catalogSyncIntervalHours * 60 * 60 * 1000);
  };
  schedule();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
