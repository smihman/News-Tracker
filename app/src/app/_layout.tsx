import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { openLink } from '../lib/actions';
import { setTickerAlertsTask } from '../lib/background';
import { cleanImageCacheIfDue } from '../lib/images';
import { restoreDigestNotifications } from '../lib/notifications';
import { restoreUrgentAlerts } from '../lib/push';
import { settingsStore } from '../lib/settings';
import { useTheme } from '../theme';

let lastHandled = '';

/**
 * Toucher une notification ouvre l'écran indiqué (ex. alerte d'action → Finance) ;
 * une alerte info ouvre en plus l'article de référence.
 */
function openFromNotification(response: Notifications.NotificationResponse | null, toolbarColor: string) {
  if (!response) return;
  // La même notification peut arriver par les deux voies (lancement et écouteur) : une seule ouverture
  const id = response.notification.request.identifier;
  if (id === lastHandled) return;
  lastHandled = id;
  const data = response.notification.request.content.data ?? {};
  const url = data.url;
  // '/essentiel' : ancienne adresse de L'essentiel (rappels programmés avant la v1.0.15)
  if (typeof url === 'string' && url.startsWith('/')) router.navigate((url === '/essentiel' ? '/' : url) as never);
  if (typeof data.article === 'string' && /^https?:\/\//.test(data.article)) void openLink(data.article, toolbarColor);
  // Traitée : on l'oublie, sinon elle serait rejouée au prochain lancement
  Notifications.clearLastNotificationResponse();
}

export default function RootLayout() {
  const t = useTheme();

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.bg);
  }, [t.bg]);

  useEffect(() => {
    void restoreDigestNotifications().catch(() => {});
    void cleanImageCacheIfDue();
    // La tâche d'alertes est réenregistrée à chaque lancement (sans effet si déjà active)
    void setTickerAlertsTask(settingsStore.get().tickerAlerts).catch(() => {});
    const stopAlerts = restoreUrgentAlerts();
    // Lancement par une notification : on attend que la navigation soit prête
    const launch = Notifications.getLastNotificationResponse();
    const timer = setTimeout(() => openFromNotification(launch, t.surface), 250);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => openFromNotification(r, t.surface));
    return () => {
      clearTimeout(timer);
      sub.remove();
      stopAlerts();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois au lancement
  }, []);

  const header = (title: string) => ({
    headerShown: true,
    title,
    headerStyle: { backgroundColor: t.bg },
    headerTintColor: t.text,
    headerShadowVisible: false,
    headerTitleStyle: { fontWeight: '800' as const },
  });

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="sources" options={header('Médias suivis')} />
        <Stack.Screen name="tickers" options={header('Mes actions')} />
      </Stack>
    </GestureHandlerRootView>
  );
}
