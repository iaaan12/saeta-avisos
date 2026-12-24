import { startScheduler } from './scheduler/index.js';
import { loadRouteCache, prisma } from './storage/index.js';
import { ensureCatalogReady } from './sync/bootstrap.js';

async function main() {
  const catalog = await ensureCatalogReady();
  if (catalog.error) {
    console.warn(`[Scheduler Startup] No se pudo sincronizar el catálogo: ${catalog.error}`);
  }
  await loadRouteCache();
  const scheduler = startScheduler(null);
  const shutdown = async () => {
    scheduler.stop();
    await prisma.$disconnect();
  };
  process.once('SIGTERM', () => { void shutdown(); });
  process.once('SIGINT', () => { void shutdown(); });
}

main().catch(async error => {
  console.error('[Scheduler Startup] Error fatal:', error);
  await prisma.$disconnect().catch(() => undefined);
  process.exitCode = 1;
});
