import './require-safe-test-database.js';
import { ensureCatalogReady } from '../sync/bootstrap.js';
import { loadRouteCache, getRouteNodes, prisma } from '../storage/index.js';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function runTests() {
  console.log('--- Iniciando pruebas de arranque ---');

  const previousAutoSync = process.env.AUTO_SYNC_CATALOG_ON_STARTUP;

  const syncLogs: string[] = [];
  const originalConsoleLog = console.log;
  try {
    console.log = (...args: unknown[]) => {
      syncLogs.push(args.map(String).join(' '));
    };
    await import('../sync/index.js');
  } finally {
    console.log = originalConsoleLog;
  }
  assert(!syncLogs.some(line => line.toLowerCase().includes('sincronizando')), 'Importar sync/index no debe ejecutar syncAll automáticamente.');
  console.log('OK - importar módulo sync no dispara sincronización');

  process.env.AUTO_SYNC_CATALOG_ON_STARTUP = 'false';
  const disabled = await ensureCatalogReady();
  assert(disabled.enabled === false, 'Debe reportar bootstrap desactivado.');
  assert(disabled.attempted === false, 'No debe intentar sincronizar cuando está desactivado.');
  console.log('OK - bootstrap desactivable por entorno');

  process.env.AUTO_SYNC_CATALOG_ON_STARTUP = 'true';
  const existingCounts = await Promise.all([
    prisma.linea.count(),
    prisma.parada.count(),
    prisma.nodoRuta.count()
  ]);
  const hasCatalog = existingCounts.every(count => count > 0);
  if (hasCatalog) {
    const ready = await ensureCatalogReady();
    assert(ready.enabled === true, 'Debe reportar bootstrap habilitado.');
    assert(ready.attempted === false, 'No debe resincronizar si el catálogo ya existe.');
    assert(!ready.error, 'No debe reportar error si no intentó sincronizar.');
    console.log('OK - no resincroniza catálogo existente');
  } else {
    console.log('SKIP - catálogo local vacío; no fuerzo sincronización externa en esta prueba');
  }

  const firstLoad = await loadRouteCache();
  const secondLoad = await loadRouteCache();
  assert(firstLoad.nodos === secondLoad.nodos, 'Recargar caché de rutas no debe duplicar nodos.');
  if (firstLoad.lineas > 0) {
    const sample = await prisma.nodoRuta.findFirst({ orderBy: [{ codLinea: 'asc' }, { orden: 'asc' }] });
    if (sample) {
      const nodes = getRouteNodes(sample.codLinea);
      assert(Boolean(nodes?.length), 'Debe poder leer nodos desde el caché cargado.');
    }
  }
  console.log('OK - caché de rutas recargable');

  if (previousAutoSync === undefined) delete process.env.AUTO_SYNC_CATALOG_ON_STARTUP;
  else process.env.AUTO_SYNC_CATALOG_ON_STARTUP = previousAutoSync;

  console.log('--- Pruebas de arranque finalizadas ---');
}

runTests()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
