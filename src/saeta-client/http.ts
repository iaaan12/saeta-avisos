import { loadConfig } from '../config/index.js';
const config = loadConfig();
class RequestPool {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private max: number) {}
  async acquire() { if (this.active < this.max) { this.active++; return; } return new Promise<void>(res => this.queue.push(res)); }
  release() { if (this.queue.length > 0) { const next = this.queue.shift(); next?.(); } else { this.active--; } }
}
const pool = new RequestPool(config.maxConcurrentRequests);
export async function saetaFetch<T>(path: string): Promise<T> {
  await pool.acquire();
  try {
    let url = `${config.saetaBaseUrl}${path}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let res = await fetch(url, { headers: { accept: 'application/json, text/plain, */*' }, signal: AbortSignal.timeout(15000) });
        if (res.status === 403 || res.redirected) {
          await fetch(config.saetaBaseUrl, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
          res = await fetch(url, { headers: { accept: 'application/json, text/plain, */*' }, signal: AbortSignal.timeout(15000) });
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json() as T;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    throw new Error('Fetch failed');
  } finally {
    pool.release();
  }
}
