export const MAX_AUTO_STOP_DISTANCE_METERS = 1000;

export function isUsableAutoStopDistance(distanceMeters: number): boolean {
  return Number.isFinite(distanceMeters) && distanceMeters >= 0 && distanceMeters <= MAX_AUTO_STOP_DISTANCE_METERS;
}
