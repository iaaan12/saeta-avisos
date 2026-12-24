import { syncLineas } from './sync-lineas.js';
import { syncParadas } from './sync-paradas.js';

export async function syncAll() { await syncLineas(); await syncParadas(); }

const entrypoint = (process.argv[1] || '').replace(/\\/g, '/');
const isCliRun = /(^|\/)sync-all\.(ts|js)$/.test(entrypoint);
if (isCliRun) {
  syncAll().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
