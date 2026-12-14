import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tap } from '../../lib/actions';
import { useTheme } from '../../theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const icon =
  (on: IconName, off: IconName) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <MaterialCommunityIcons name={focused ? on : off} size={25} color={color as string} />
  );

/** Onglets : L'essentiel (accueil) · Aujourd'hui · Fil · Finance · Réglages. */
export default function TabsLayout() {
  const t = useTheme();
  // Barre de navigation Android (boutons ou geste) : on réserve explicitement sa hauteur
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenListeners={{ tabPress: () => tap() }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.textFaint,
        tabBarStyle: {
          backgroundColor: t.surface,
          borderTopColor: t.border,
          elevation: 0,
          height: 60 + bottom,
          paddingBottom: bottom,
          paddingTop: 6,
        },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: '600' },
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "L'essentiel", tabBarIcon: icon('creation', 'creation-outline') }} />
      <Tabs.Screen name="aujourdhui" options={{ title: "Aujourd'hui", tabBarIcon: icon('clock-time-four', 'clock-time-four-outline') }} />
      <Tabs.Screen name="feed" options={{ title: 'Fil', tabBarIcon: icon('newspaper-variant', 'newspaper-variant-outline') }} />
      <Tabs.Screen name="finance" options={{ title: 'Finance', tabBarIcon: icon('chart-line', 'chart-line-variant') }} />
      {/* Site web : pas de réglages (Mes actions et notifications sont propres à l'app) */}
      <Tabs.Screen
        name="settings"
        options={{ title: 'Réglages', tabBarIcon: icon('cog', 'cog-outline'), href: Platform.OS === 'web' ? null : undefined }}
      />
    </Tabs>
  );
}
