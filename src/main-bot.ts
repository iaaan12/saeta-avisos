import { startBot } from './bot/index.js';
import { loadRouteCache, prisma } from './storage/index.js';
import { ensureCatalogReady } from './sync/bootstrap.js';

async function main() {
  const catalog = await ensureCatalogReady();
  if (catalog.error) {
    console.warn(`[Bot Startup] No se pudo sincronizar el catálogo: ${catalog.error}`);
  }
  await loadRouteCache();
  const bot = await startBot();
  const shutdown = async () => {
    if (bot) await bot.stopPolling().catch(() => undefined);
    await prisma.$disconnect();
  };
  process.once('SIGTERM', () => { void shutdown(); });
  process.once('SIGINT', () => { void shutdown(); });
}

main().catch(async error => {
  console.error('[Bot Startup] Error fatal:', error);
  await prisma.$disconnect().catch(() => undefined);
  process.exitCode = 1;
});
