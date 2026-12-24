export interface Coordinate { lat: number; lng: number; }
export interface TimestampedPosition { lat: number; lng: number; timestamp: Date; }
export interface ETAResult { 
  codLinea: string; 
  interno: string; 
  etaMinutes: number; 
  distanceKm: number; 
  method: 'simple' | 'route'; 
  confidence: 'low' | 'medium' | 'high' | 'unreliable'; 
  secondsSinceChanged?: number;
  freshness?: 'fresh' | 'slightly_stale' | 'stale' | 'very_stale';
  isPredicted?: boolean;
  busProgressKm?: number;
  predictedProgressKm?: number;
  stopProgressKm?: number;
}
