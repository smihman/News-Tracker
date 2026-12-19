import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { View } from 'react-native';

import { setTickerAlertsTask } from '../lib/background';
import { cleanImageCacheIfDue } from '../lib/images';
import { CONTENT_MAX, CONTENT_XWIDE, SIDEBAR, useWide, useXWide } from '../lib/layout';
import { listenNotificationTaps } from '../lib/launch';
import { restoreDigestNotifications } from '../lib/notifications';
import { restorePush } from '../lib/push';
import { settingsStore } from '../lib/settings';
import { WEB } from '../lib/web';
import { useTheme } from '../theme';

export default function RootLayout() {
  const t = useTheme();
  const wide = useWide();
  const xwide = useXWide();

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.bg);
  }, [t.bg]);

  useEffect(() => {
    void restoreDigestNotifications().catch(() => {});
    void cleanImageCacheIfDue();
    // La tâche d'alertes est réenregistrée à chaque lancement (sans effet si déjà active)
    void setTickerAlertsTask(settingsStore.get().tickerAlerts).catch(() => {});
    const stopAlerts = restorePush();
    const stopTaps = listenNotificationTaps(t.surface);
    return () => {
      stopTaps();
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
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      {/* Site web : une colonne centrée (barre latérale des onglets sur grand écran, deux colonnes au-delà de 1400 px) */}
      <View style={WEB ? { flex: 1, width: '100%', maxWidth: (xwide ? CONTENT_XWIDE : CONTENT_MAX) + (wide ? SIDEBAR : 0), alignSelf: 'center' } : { flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="sources" options={header('Médias suivis')} />
          <Stack.Screen name="tickers" options={header('Mes actions')} />
        </Stack>
      </View>
    </View>
  );
}
