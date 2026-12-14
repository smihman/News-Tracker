// Site web : pas de notifications (propres à l'app Android). Même interface que notifications.ts.
export const DIGEST_TIMES = [
  { hour: 7, minute: 10, label: 'du matin' },
  { hour: 12, minute: 10, label: 'de midi' },
  { hour: 18, minute: 10, label: 'du soir' },
];

export async function enableDigestNotifications(): Promise<boolean> {
  return false;
}
export async function disableDigestNotifications(): Promise<void> {}
export async function ensureNotificationPermission(): Promise<boolean> {
  return false;
}
export async function notifyNow(_title: string, _body: string, _url: string): Promise<void> {}
export async function restoreDigestNotifications(): Promise<void> {}
