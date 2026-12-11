import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { tap } from '../../lib/actions';
import { useSavedCount } from '../../lib/library';
import { useTheme } from '../../theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const icon =
  (on: IconName, off: IconName) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => <MaterialCommunityIcons name={focused ? on : off} size={25} color={color as string} />;

export default function TabsLayout() {
  const t = useTheme();
  const saved = useSavedCount();

  return (
    <Tabs
      screenListeners={{ tabPress: () => tap() }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.textFaint,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.border, elevation: 0 },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: '600' },
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'À la une', tabBarIcon: icon('newspaper-variant', 'newspaper-variant-outline') }} />
      <Tabs.Screen
        name="saved"
        options={{
          title: 'À lire',
          tabBarIcon: icon('bookmark', 'bookmark-outline'),
          tabBarBadge: saved > 0 ? saved : undefined,
          tabBarBadgeStyle: { backgroundColor: t.accent, color: t.onAccent, fontSize: 11 },
        }}
      />
      <Tabs.Screen name="sources" options={{ title: 'Médias', tabBarIcon: icon('playlist-check', 'playlist-check') }} />
      <Tabs.Screen name="settings" options={{ title: 'Réglages', tabBarIcon: icon('cog', 'cog-outline') }} />
    </Tabs>
  );
}
