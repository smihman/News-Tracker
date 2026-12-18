// Notifications envoyées par le serveur (push Firebase), app fermée comprise :
// - alertes info urgentes (attentat, catastrophe, grande annonce…) ;
// - « Le point » : les sujets du moment, aux heures choisies.
// Le téléphone s'inscrit avec son jeton Firebase et ses préférences ; le message est affiché
// par expo-notifications sur le canal « alertes » ou « point » créé ici.
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

import { apiBase, settingsStore, updateSettings, type Settings } from './settings';

export const ALERT_CHANNEL = 'alertes';
export const POINT_CHANNEL = 'point';

/** Firebase est configuré dans cette version de l'app (google-services.json fourni au build). */
export const pushAvailable = Constants.expoConfig?.extra?.push === true;

export type AlertsResult = 'ok' | 'denied' | 'unavailable' | 'error';

type PushPrefs = Pick<Settings, 'urgentAlerts' | 'pointHours'>;

/** Le téléphone doit être inscrit : au moins une notification serveur est voulue. */
const wanted = (s: PushPrefs = settingsStore.get()) => s.urgentAlerts || s.pointHours.length > 0;

async function ensureChannels(): Promise<void> {
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
    name: 'Alertes info',
    description: 'Informations urgentes et grandes annonces (quelques-unes par jour au plus)',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
  });
  await Notifications.setNotificationChannelAsync(POINT_CHANNEL, {
    name: 'Le point de la journée',
    description: 'Les sujets du moment, aux heures choisies dans les réglages',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

async function post(path: string, body: object): Promise<void> {
  const base = apiBase();
  if (!base) throw new Error('Serveur non configuré');
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Serveur : erreur HTTP ${res.status}`);
}

/** Préférences transmises au serveur avec le jeton. */
function prefs(token: string) {
  const s = settingsStore.get();
  return { token, alerts: s.urgentAlerts, points: s.pointHours, hide: s.hiddenThemes };
}

async function register(): Promise<void> {
  await ensureChannels();
  const { data } = await Notifications.getDevicePushTokenAsync();
  const token = String(data);
  await post('/push/register', prefs(token));
  if (token !== settingsStore.get().pushToken) updateSettings({ pushToken: token });
}

/** Envoie au serveur l'état actuel : inscription avec les préférences, ou désinscription. */
export async function syncPush(): Promise<void> {
  if (!pushAvailable) return;
  const s = settingsStore.get();
  if (wanted(s)) await register();
  else if (s.pushToken) {
    await post('/push/unregister', { token: s.pushToken });
    updateSettings({ pushToken: '' });
  }
}

/** Les thèmes masqués comptent aussi pour « Le point » : on prévient le serveur (sans attendre). */
export function syncPushQuietly(): void {
  if (pushAvailable && settingsStore.get().pointHours.length) void syncPush().catch(() => {});
}

/**
 * Change les notifications serveur voulues : demande l'autorisation si besoin, met à jour
 * le réglage puis l'inscription. Si le serveur ne répond pas, une activation est annulée.
 */
async function setPushPrefs(patch: Partial<PushPrefs>): Promise<AlertsResult> {
  if (!pushAvailable) return 'unavailable';
  const before = settingsStore.get();
  const prev: Partial<PushPrefs> = { urgentAlerts: before.urgentAlerts, pointHours: before.pointHours };
  const next = { ...before, ...patch };
  try {
    if (wanted(next)) {
      // Android 13+ : le canal doit exister avant la demande d'autorisation
      await ensureChannels();
      let perm = await Notifications.getPermissionsAsync();
      if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
      if (!perm.granted) return 'denied';
    }
  } catch {
    return 'error';
  }
  updateSettings(patch);
  try {
    await syncPush();
    return 'ok';
  } catch {
    if (!wanted(next)) return 'ok'; // désinscription refaite au prochain lancement
    updateSettings(prev);
    return 'error';
  }
}

export async function enableUrgentAlerts(): Promise<AlertsResult> {
  updateSettings({ alertsAsked: true });
  return setPushPrefs({ urgentAlerts: true });
}

export async function disableUrgentAlerts(): Promise<void> {
  updateSettings({ alertsAsked: true });
  await setPushPrefs({ urgentAlerts: false });
}

/** « Le point » : heures choisies (vide = désactivé). */
export async function setPointHours(hours: number[]): Promise<AlertsResult> {
  updateSettings({ pointAsked: true });
  return setPushPrefs({ pointHours: [...hours].sort((a, b) => a - b) });
}

/**
 * Au démarrage : réinscription silencieuse (le jeton Firebase peut changer, et le serveur oublie
 * les téléphones inactifs) ; suivi des changements de jeton pendant que l'app tourne.
 */
export function restorePush(): () => void {
  if (!pushAvailable) return () => {};
  void (async () => {
    const s = settingsStore.get();
    if (wanted(s) && !(await Notifications.getPermissionsAsync()).granted) {
      updateSettings({ urgentAlerts: false, pointHours: [] });
    } else if (s.urgentAlerts && !s.pointAsked) {
      // « Le point » arrive avec cette version : activé d'office à 12 h et 19 h pour qui reçoit déjà les alertes
      updateSettings({ pointHours: [12, 19], pointAsked: true });
    }
    await syncPush();
  })().catch(() => {});
  const sub = Notifications.addPushTokenListener(({ data }) => {
    if (!wanted()) return;
    const token = String(data);
    void post('/push/register', prefs(token))
      .then(() => updateSettings({ pushToken: token }))
      .catch(() => {});
  });
  return () => sub.remove();
}
