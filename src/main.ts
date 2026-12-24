import http, { type Server } from 'node:http';
import type TelegramBot from 'node-telegram-bot-api';
import { startBot } from './bot/index.js';
import { loadConfig, validateRuntimeConfig } from './config/index.js';
import { startScheduler } from './scheduler/index.js';
import { getRuntimeState, loadRouteCache, prisma } from './storage/index.js';
import {
  ensureCatalogReady,
  startCatalogRefreshLoop,
  type CatalogBootstrapStatus
} from './sync/bootstrap.js';
import { handleLiveMapHttpRequest } from './web/live-map-api.js';

interface RouteCacheStatus {
  lineas: number;
  nodos: number;
}

export interface ApplicationRuntimeState {
  startedAt: string;
  configValid: boolean;
  configErrors: string[];
  catalog: CatalogBootstrapStatus | null;
  routeCache: RouteCacheStatus | null;
  botReady: boolean;
  schedulerReady: boolean;
  startupError: string | null;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(body));
}

async function databaseIsReady() {
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

function catalogIsReady(state: ApplicationRuntimeState) {
  return Boolean(
    state.catalog &&
    !state.catalog.error &&
    state.catalog.lineasCount > 0 &&
    state.catalog.paradasCount > 0 &&
    state.catalog.nodosCount > 0 &&
    state.routeCache &&
    state.routeCache.lineas > 0 &&
    state.routeCache.nodos > 0
  );
}

export function createApplicationServer(state: ApplicationRuntimeState): Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    if (await handleLiveMapHttpRequest(req, res, url)) return;

    if (pathname === '/live') {
      sendJson(res, 200, { ok: true, startedAt: state.startedAt });
      return;
    }

    if (pathname === '/ready') {
      const databaseReady = await databaseIsReady();
      const ready = state.configValid && databaseReady && catalogIsReady(state)
        && state.botReady && state.schedulerReady && !state.startupError;
      sendJson(res, ready ? 200 : 503, {
        ready,
        checks: {
          config: state.configValid,
          database: databaseReady,
          catalog: catalogIsReady(state),
          bot: state.botReady,
          scheduler: state.schedulerReady
        }
      });
      return;
    }

    if (pathname === '/health') {
      const [catalogSync, scheduler, telegram, gemini, nvidia, cerebras] = await Promise.all([
        getRuntimeState('catalog_sync').catch(() => null),
        getRuntimeState('scheduler').catch(() => null),
        getRuntimeState('telegram').catch(() => null),
        getRuntimeState('ai_provider_gemini').catch(() => null),
        getRuntimeState('ai_provider_nvidia').catch(() => null),
        getRuntimeState('ai_provider_cerebras').catch(() => null)
      ]);
      sendJson(res, 200, {
        ok: !state.startupError,
        commit: process.env.RENDER_GIT_COMMIT ?? null,
        startedAt: state.startedAt,
        startupError: state.startupError,
        catalog: state.catalog,
        routeCache: state.routeCache,
        botReady: state.botReady,
        schedulerReady: state.schedulerReady,
        catalogSync,
        scheduler,
        telegram,
        aiProviders: { gemini, nvidia, cerebras }
      });
      return;
    }

    if (pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('SAETA Bot\n');
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });
}

export async function runApplication() {
  const config = loadConfig();
  const validation = validateRuntimeConfig(config);
  const state: ApplicationRuntimeState = {
    startedAt: new Date().toISOString(),
    configValid: validation.valid,
    configErrors: validation.errors,
    catalog: null,
    routeCache: null,
    botReady: false,
    schedulerReady: false,
    startupError: null
  };

  const server = createApplicationServer(state);
  const port = Number(process.env.PORT || 3000);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve());
  });
  console.log(`Servidor HTTP escuchando en el puerto ${port}`);

  let bot: TelegramBot | null = null;
  let scheduler: { stop(): void } | null = null;
  let stopCatalogRefresh: (() => void) | null = null;
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Shutdown] Señal ${signal}; deteniendo servicios.`);
    scheduler?.stop();
    stopCatalogRefresh?.();
    if (bot) await bot.stopPolling().catch(() => undefined);
    await new Promise<void>(resolve => server.close(() => resolve()));
    await prisma.$disconnect();
  };
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.once('SIGINT', () => { void shutdown('SIGINT'); });

  try {
    if (!validation.valid) {
      throw new Error(`Configuración inválida: ${validation.errors.join(' ')}`);
    }

    state.catalog = await ensureCatalogReady();
    if (state.catalog.error) throw new Error(`Catálogo no disponible: ${state.catalog.error}`);

    state.routeCache = await loadRouteCache();
    if (!catalogIsReady(state)) throw new Error('El catálogo o la caché de rutas están vacíos.');

    bot = await startBot();
    state.botReady = Boolean(bot);
    if (!bot) throw new Error('Telegram no pudo iniciarse.');

    scheduler = startScheduler(bot);
    state.schedulerReady = true;
    stopCatalogRefresh = startCatalogRefreshLoop();
  } catch (error) {
    state.startupError = error instanceof Error ? error.message : String(error);
    console.error(`[Startup] Servicio no listo: ${state.startupError}`);
  }

  return { server, state, shutdown };
}

if (require.main === module) {
  runApplication().catch(async error => {
    console.error('[Startup] Error fatal:', error);
    await prisma.$disconnect().catch(() => undefined);
    process.exitCode = 1;
  });
}
