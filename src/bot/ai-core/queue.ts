import { loadConfig } from '../../config/index.js';

interface RateBucket { timestamps: number[]; }

const chatTails = new Map<string, Promise<unknown>>();
const chatDepth = new Map<string, number>();
const rateBuckets = new Map<string, RateBucket>();
let globalActive = 0;
const globalWaiters: Array<() => void> = [];

async function acquireGlobal() {
  const max = loadConfig().aiGlobalConcurrency;
  if (globalActive < max) { globalActive++; return; }
  await new Promise<void>(resolve => globalWaiters.push(resolve));
  globalActive++;
}

function releaseGlobal() {
  globalActive = Math.max(0, globalActive - 1);
  globalWaiters.shift()?.();
}

export function consumeRateLimit(chatId: string, isOwner: boolean): boolean {
  const now = Date.now();
  const limit = isOwner ? loadConfig().aiOwnerRateLimit : loadConfig().aiPerUserRateLimit;
  const bucket = rateBuckets.get(chatId) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter(timestamp => now - timestamp < 60_000);
  if (bucket.timestamps.length >= limit) { rateBuckets.set(chatId, bucket); return false; }
  bucket.timestamps.push(now);
  rateBuckets.set(chatId, bucket);
  return true;
}

export async function enqueueChatTurn<T>(chatId: string, task: () => Promise<T>): Promise<T> {
  const depth = chatDepth.get(chatId) ?? 0;
  if (depth >= loadConfig().aiChatQueueLimit) throw new Error('CHAT_QUEUE_FULL');
  chatDepth.set(chatId, depth + 1);
  const previous = chatTails.get(chatId) ?? Promise.resolve();
  let releaseTail!: () => void;
  const tail = new Promise<void>(resolve => { releaseTail = resolve; });
  const chain = previous.then(() => tail);
  chatTails.set(chatId, chain);
  await previous.catch(() => undefined);
  await acquireGlobal();
  try {
    return await task();
  } finally {
    releaseGlobal();
    releaseTail();
    const nextDepth = Math.max(0, (chatDepth.get(chatId) ?? 1) - 1);
    if (nextDepth === 0) {
      chatDepth.delete(chatId);
      if (chatTails.get(chatId) === chain) chatTails.delete(chatId);
    } else chatDepth.set(chatId, nextDepth);
  }
}
