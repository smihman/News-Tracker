import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { setTickerAlertsTask } from '../lib/background';
import { cleanImageCacheIfDue } from '../lib/images';
import { restoreDigestNotifications } from '../lib/notifications';
import { settingsStore } from '../lib/settings';
import { useTheme } from '../theme';

/** Toucher une notification ouvre l'écran indiqué (ex. alerte d'action → Finance). */
function openFromNotification(response: Notifications.NotificationResponse | null) {
  const url = response?.notification.request.content.data?.url;
  // '/essentiel' : ancienne adresse de L'essentiel (rappels programmés avant la v1.0.15)
  if (typeof url === 'string' && url.startsWith('/')) router.navigate((url === '/essentiel' ? '/' : url) as never);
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
    void Notifications.getLastNotificationResponseAsync().then(openFromNotification);
    const sub = Notifications.addNotificationResponseReceivedListener(openFromNotification);
    return () => sub.remove();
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
