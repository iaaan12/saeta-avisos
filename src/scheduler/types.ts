export interface SchedulerState {
  /** Interno del último colectivo para el que se envió alerta */
  lastAlertedInterno: string | null;
  /** Timestamp de la última alerta enviada */
  lastAlertedAt: Date | null;
  /** Si ya se envió alerta para el colectivo actual */
  alertSent: boolean;
  /** Número de ciclo actual */
  cycleCount: number;
}
