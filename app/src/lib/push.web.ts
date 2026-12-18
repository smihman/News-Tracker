// Site web : pas de notifications push (propres à l'app Android). Même interface que push.ts.
export const ALERT_CHANNEL = 'alertes';
export const POINT_CHANNEL = 'point';
export const pushAvailable = false;
export type AlertsResult = 'ok' | 'denied' | 'unavailable' | 'error';

export async function syncPush(): Promise<void> {}
export function syncPushQuietly(): void {}
export async function enableUrgentAlerts(): Promise<AlertsResult> {
  return 'unavailable';
}
export async function disableUrgentAlerts(): Promise<void> {}
export async function setPointHours(_hours: number[]): Promise<AlertsResult> {
  return 'unavailable';
}
export function restorePush(): () => void {
  return () => {};
}
