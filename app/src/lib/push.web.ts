// Site web : pas d'alertes push (propres à l'app Android). Même interface que push.ts.
export const ALERT_CHANNEL = 'alertes';
export const pushAvailable = false;
export type AlertsResult = 'ok' | 'denied' | 'unavailable' | 'error';

export async function enableUrgentAlerts(): Promise<AlertsResult> {
  return 'unavailable';
}
export async function disableUrgentAlerts(): Promise<void> {}
export function restoreUrgentAlerts(): () => void {
  return () => {};
}
