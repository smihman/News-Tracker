// Alertes info urgentes : le téléphone s'inscrit auprès du serveur avec son jeton Firebase ;
// le serveur envoie l'alerte en push (attentat, catastrophe, grande annonce…), app fermée comprise.
// Le message est affiché par expo-notifications sur le canal « alertes » créé ici.
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

import { apiBase, settingsStore, updateSettings } from './settings';

export const ALERT_CHANNEL = 'alertes';

/** Firebase est configuré dans cette version de l'app (google-services.json fourni au build). */
export const pushAvailable = Constants.expoConfig?.extra?.push === true;

export type AlertsResult = 'ok' | 'denied' | 'unavailable' | 'error';

async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
    name: 'Alertes info',
    description: 'Informations urgentes et grandes annonces (quelques-unes par jour au plus)',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
  });
}

async function post(path: string, token: string): Promise<void> {
  const base = apiBase();
  if (!base) throw new Error('Serveur non configuré');
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`Serveur : erreur HTTP ${res.status}`);
}

async function register(): Promise<void> {
  await ensureChannel();
  const { data } = await Notifications.getDevicePushTokenAsync();
  const token = String(data);
  await post('/push/register', token);
  if (token !== settingsStore.get().pushToken) updateSettings({ pushToken: token });
}

/** Demande l'autorisation si besoin, crée le canal et inscrit le téléphone. */
export async function enableUrgentAlerts(): Promise<AlertsResult> {
  updateSettings({ alertsAsked: true });
  if (!pushAvailable) return 'unavailable';
  try {
    // Android 13+ : le canal doit exister avant la demande d'autorisation
    await ensureChannel();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return 'denied';
    await register();
    updateSettings({ urgentAlerts: true });
    return 'ok';
  } catch {
    return 'error';
  }
}

export async function disableUrgentAlerts(): Promise<void> {
  const token = settingsStore.get().pushToken;
  updateSettings({ urgentAlerts: false, alertsAsked: true });
  if (token) await post('/push/unregister', token).catch(() => {});
}

/**
 * Au démarrage : réinscription silencieuse (le jeton Firebase peut changer, et le serveur oublie
 * les téléphones inactifs) ; suivi des changements de jeton pendant que l'app tourne.
 */
export function restoreUrgentAlerts(): () => void {
  if (!pushAvailable) return () => {};
  if (settingsStore.get().urgentAlerts) {
    void Notifications.getPermissionsAsync()
      .then((perm) => (perm.granted ? register() : updateSettings({ urgentAlerts: false })))
      .catch(() => {});
  }
  const sub = Notifications.addPushTokenListener(({ data }) => {
    if (!settingsStore.get().urgentAlerts) return;
    const token = String(data);
    void post('/push/register', token)
      .then(() => updateSettings({ pushToken: token }))
      .catch(() => {});
  });
  return () => sub.remove();
}
