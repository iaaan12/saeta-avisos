import prisma from './prisma.js';

export async function setRuntimeState(key: string, value: unknown) {
  return prisma.runtimeState.upsert({
    where: { key },
    update: { valueJson: JSON.stringify(value) },
    create: { key, valueJson: JSON.stringify(value) }
  });
}

export async function getRuntimeState<T>(key: string): Promise<T | null> {
  const state = await prisma.runtimeState.findUnique({ where: { key } });
  if (!state) return null;
  try { return JSON.parse(state.valueJson) as T; } catch { return null; }
}
