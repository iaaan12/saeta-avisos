import prisma from './prisma.js';
import type { BusPositionData } from '../saeta-client/index.js';
export async function saveBusPositions(positions: BusPositionData[]) { if(positions.length>0) await prisma.busPosition.createMany({ data: positions }); }
export async function getLastPositions(codLinea: string, interno: string, count: number) { return prisma.busPosition.findMany({ where: { codLinea, interno }, orderBy: { timestamp: 'desc' }, take: count }); }

export async function getRecentPositionsByInternal(interno: string, since: Date) {
  const rows = await prisma.busPosition.findMany({ where: { interno, timestamp: { gte: since } }, orderBy: { timestamp: 'desc' }, take: 200 });
  const latestByLine = new Map<string, typeof rows[number]>();
  for (const row of rows) if (!latestByLine.has(row.codLinea)) latestByLine.set(row.codLinea, row);
  return [...latestByLine.values()];
}

export async function getRecentPositionsForLine(codLinea: string, since: Date) {
  const rows = await prisma.busPosition.findMany({ where: { codLinea, timestamp: { gte: since } }, orderBy: { timestamp: 'desc' }, take: 500 });
  const latestByInternal = new Map<string, typeof rows[number]>();
  for (const row of rows) if (!latestByInternal.has(row.interno)) latestByInternal.set(row.interno, row);
  return [...latestByInternal.values()];
}
