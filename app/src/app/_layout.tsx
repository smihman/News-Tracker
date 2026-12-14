import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { setTickerAlertsTask } from '../lib/background';
import { cleanImageCacheIfDue } from '../lib/images';
import { listenNotificationTaps } from '../lib/launch';
import { restoreDigestNotifications } from '../lib/notifications';
import { restoreUrgentAlerts } from '../lib/push';
import { settingsStore } from '../lib/settings';
import { useTheme } from '../theme';

const WEB = Platform.OS === 'web';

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
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      {/* Site web sur grand écran : une colonne centrée, comme l'app */}
      <View style={WEB ? { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' } : { flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="sources" options={header('Médias suivis')} />
          <Stack.Screen name="tickers" options={header('Mes actions')} />
        </Stack>
      </View>
    </GestureHandlerRootView>
  );
}
