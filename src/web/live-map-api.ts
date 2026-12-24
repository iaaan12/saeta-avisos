import type http from 'node:http';
import { getEffectiveTelegramToken, loadConfig } from '../config/index.js';
import { readLiveMapGrant } from '../security/live-map-grant.js';
import { validateTelegramWebAppInitData } from '../security/telegram-webapp.js';
import { isAuthorized } from '../security/access-service.js';
import { getLiveLineMapData } from '../services/liveMapService.js';
import { renderLiveMapPage } from './live-map-page.js';

const requestsByUser = new Map<string, number[]>();

function consumeMapRateLimit(userId: string) {
  const now = Date.now();
  const recent = (requestsByUser.get(userId) ?? []).filter(value => now - value < 60_000);
  if (recent.length >= 10) return false;
  recent.push(now);
  requestsByUser.set(userId, recent);
  return true;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(body));
}

export async function handleLiveMapHttpRequest(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  if (url.pathname === '/mapa') {
    if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://telegram.org https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://*.tile.openstreetmap.org; connect-src 'self'"
    });
    res.end(renderLiveMapPage());
    return true;
  }
  if (url.pathname !== '/api/mapa/linea') return false;
  if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }

  const grant = readLiveMapGrant(url.searchParams.get('grant') ?? '');
  if (!grant) { sendJson(res, 401, { error: 'Unauthorized' }); return true; }
  const forceRefresh = url.searchParams.get('fresh') === '1';
  const startedAt = Date.now();
  try {
    const initData = String(req.headers['x-telegram-init-data'] ?? '');
    const validation = validateTelegramWebAppInitData(initData, getEffectiveTelegramToken(loadConfig()));
    if (!validation.valid || validation.userId !== grant.chatId) { sendJson(res, 401, { error: 'Unauthorized' }); return true; }
    if (!await isAuthorized(grant.chatId)) { sendJson(res, 403, { error: 'Forbidden' }); return true; }
    if (!consumeMapRateLimit(grant.chatId)) { sendJson(res, 429, { error: 'Too many requests' }); return true; }
    const data = await getLiveLineMapData(grant.chatId, grant.codLinea, { forceRefresh });
    if (!data) { sendJson(res, 404, { error: 'Line not found' }); return true; }
    console.log(JSON.stringify({
      event: 'live_map_refresh',
      mode: forceRefresh ? 'manual' : 'automatic',
      source: data.source,
      buses: data.buses.length,
      durationMs: Date.now() - startedAt
    }));
    sendJson(res, 200, data);
  } catch {
    console.warn(JSON.stringify({
      event: 'live_map_refresh_failed',
      mode: forceRefresh ? 'manual' : 'automatic',
      durationMs: Date.now() - startedAt
    }));
    sendJson(res, 503, { error: 'Service unavailable' });
  }
  return true;
}
