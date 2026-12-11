// Notifications locales « votre digest est prêt » : programmées sur le téléphone,
// sans serveur de push. Les digests sont générés à 7 h, 12 h et 18 h ; on prévient 10 min après.
import * as Notifications from 'expo-notifications';

import { settingsStore, updateSettings } from './settings';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const CHANNEL = 'digest';
export const DIGEST_TIMES = [
  { hour: 7, minute: 10, label: 'du matin' },
  { hour: 12, minute: 10, label: 'de midi' },
  { hour: 18, minute: 10, label: 'du soir' },
];

async function schedule(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Digest quotidien',
    description: 'Prévient quand le résumé du matin, de midi ou du soir est prêt',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const t of DIGEST_TIMES) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `Votre digest ${t.label} est prêt`,
        body: "L'essentiel de l'actualité et l'analyse finance, résumés pour vous.",
        data: { url: '/essentiel' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: t.hour, minute: t.minute, channelId: CHANNEL },
    });
  }
}

/** Demande l'autorisation si besoin puis programme les 3 rappels quotidiens. */
export async function enableDigestNotifications(): Promise<boolean> {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
  updateSettings({ notificationsAsked: true, digestNotifications: perm.granted });
  if (!perm.granted) return false;
  await schedule();
  return true;
}

export async function disableDigestNotifications(): Promise<void> {
  updateSettings({ digestNotifications: false, notificationsAsked: true });
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/** Autorisation de notifier (demandée si besoin). */
export async function ensureNotificationPermission(): Promise<boolean> {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
  return perm.granted;
}

/** Notification immédiate (alertes « Mes actions ») ; `url` = écran à ouvrir au toucher. */
export async function notifyNow(title: string, body: string, url: string): Promise<void> {
  await Notifications.setNotificationChannelAsync('tickers', {
    name: 'Alertes sur mes actions',
    description: 'Actualité importante sur une action suivie',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url } }, trigger: { channelId: 'tickers' } });
}

/** Au démarrage : reprogramme silencieusement (sans redemander l'autorisation). */
export async function restoreDigestNotifications(): Promise<void> {
  if (!settingsStore.get().digestNotifications) return;
  const perm = await Notifications.getPermissionsAsync();
  if (perm.granted) await schedule();
  else updateSettings({ digestNotifications: false });
}
