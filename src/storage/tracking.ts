import prisma from './prisma.js';
import type { BusTrackingState } from '@prisma/client';

export async function updateBusTrackingState(
  codLinea: string,
  interno: string,
  currentLat: number,
  currentLng: number,
  currentProgressKm: number,
  existingState?: BusTrackingState | null
) {
  const state = existingState !== undefined
    ? existingState
    : await prisma.busTrackingState.findUnique({
        where: { codLinea_interno: { codLinea, interno } }
      });

  const now = new Date();

  if (!state) {
    return prisma.busTrackingState.create({
      data: {
        codLinea,
        interno,
        lastLat: currentLat,
        lastLng: currentLng,
        lastProgressKm: currentProgressKm,
        speedKmh: null,
        lastChangedAt: now,
        lastSeenAt: now
      }
    });
  }

  // Si la posición cambió (considerando una tolerancia de error muy pequeña como 0.0001)
  const hasMoved = Math.abs(state.lastLat - currentLat) > 0.0001 || Math.abs(state.lastLng - currentLng) > 0.0001;

  if (hasMoved) {
    const timeHours = (now.getTime() - state.lastChangedAt.getTime()) / 3600000;
    let speedKmh = state.speedKmh;

    if (timeHours > 0 && state.lastProgressKm !== null) {
      const distanceMoved = Math.abs(currentProgressKm - state.lastProgressKm);
      const instantSpeed = distanceMoved / timeHours;
      if (instantSpeed >= 2 && instantSpeed <= 80) {
        // Smoothing speed
        speedKmh = speedKmh === null ? instantSpeed : speedKmh * 0.7 + instantSpeed * 0.3;
      }
    }

    return prisma.busTrackingState.update({
      where: { codLinea_interno: { codLinea, interno } },
      data: {
        lastLat: currentLat,
        lastLng: currentLng,
        lastProgressKm: currentProgressKm,
        speedKmh: speedKmh,
        lastChangedAt: now,
        lastSeenAt: now
      }
    });
  }

  // Si no se movió, solo actualizamos lastSeenAt
  return prisma.busTrackingState.update({
    where: { codLinea_interno: { codLinea, interno } },
    data: { lastSeenAt: now }
  });
}

export async function getBusTrackingState(codLinea: string, interno: string) {
  const state = await prisma.busTrackingState.findUnique({
    where: { codLinea_interno: { codLinea, interno } }
  });
  if (!state) return null;
  if (Date.now() - state.lastSeenAt.getTime() > 10 * 60 * 1000) {
    return null;
  }
  return state;
}
