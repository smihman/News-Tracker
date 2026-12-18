import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Text, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../components/Icon';
import { MiniPlayer } from '../../components/Listen';
import { tap } from '../../lib/actions';
import { refreshHourly } from '../../lib/hourly';
import { SIDEBAR, useWide } from '../../lib/layout';
import { useFreshCount } from '../../lib/seen';
import { WEB } from '../../lib/web';
import { useTheme } from '../../theme';

// Titre de l'onglet du navigateur (site web) pour chaque page
const TITLES: Record<string, string> = { index: "L'essentiel", aujourdhui: "Aujourd'hui", feed: 'Fil', finance: 'Finance' };

const icon =
  (on: IconName, off: IconName) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <Icon name={focused ? on : off} size={25} color={color as string} />
  );

/**
 * Onglets : L'essentiel (accueil) · Aujourd'hui · Fil · Finance · Réglages (app seulement).
 * Téléphone : barre en bas. Site sur grand écran : barre latérale, avec le nom du site.
 */
export default function TabsLayout() {
  const t = useTheme();
  const wide = useWide();
  // Barre de navigation Android (boutons ou geste) : on réserve explicitement sa hauteur
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 8);
  const fresh = useFreshCount();

  // Le compteur de l'onglet Aujourd'hui reste à jour même sans ouvrir l'onglet
  useEffect(() => {
    void refreshHourly('today');
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refreshHourly('today'));
    return () => sub.remove();
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenListeners={({ route }) => ({
          tabPress: () => tap(),
          focus: () => {
            if (WEB) document.title = `${TITLES[route.name] ?? 'Kiosque'} · Kiosque`;
          },
        })}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: t.accent,
          tabBarInactiveTintColor: wide ? t.textMuted : t.textFaint,
          tabBarPosition: wide ? 'left' : 'bottom',
          tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
          tabBarActiveBackgroundColor: wide ? t.accentSoft : undefined,
          tabBarItemStyle: wide ? { borderRadius: 14, marginHorizontal: 12, marginVertical: 2, paddingHorizontal: 10, maxHeight: 50 } : undefined,
          tabBarStyle: wide
            ? { backgroundColor: t.bg, borderRightColor: t.border, width: SIDEBAR, minWidth: SIDEBAR, paddingTop: 84 }
            : {
                backgroundColor: t.surface,
                borderTopColor: t.border,
                elevation: 0,
                height: 60 + bottom,
                paddingBottom: bottom,
                paddingTop: 6,
              },
          tabBarLabelStyle: wide ? { fontSize: 15, fontWeight: '700', marginLeft: 14 } : { fontSize: 11.5, fontWeight: '600' },
          tabBarBackground: wide ? () => <SidebarBrand /> : undefined,
          sceneStyle: { backgroundColor: t.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "L'essentiel", tabBarIcon: icon('creation', 'creation-outline') }} />
        <Tabs.Screen
          name="aujourdhui"
          options={{
            title: "Aujourd'hui",
            tabBarIcon: icon('clock-time-four', 'clock-time-four-outline'),
            // Sujets importants nouveaux ou mis à jour depuis la dernière visite
            tabBarBadge: fresh > 0 ? (fresh > 99 ? '99+' : fresh) : undefined,
            tabBarBadgeStyle: { backgroundColor: t.accent, color: t.onAccent, fontSize: 11, fontWeight: '800' },
          }}
        />
        <Tabs.Screen name="feed" options={{ title: 'Fil', tabBarIcon: icon('newspaper-variant', 'newspaper-variant-outline') }} />
        <Tabs.Screen name="finance" options={{ title: 'Finance', tabBarIcon: icon('chart-line', 'chart-line-variant') }} />
        {/* Site web : pas de réglages (Mes actions et notifications sont propres à l'app) */}
        <Tabs.Screen name="settings" options={{ title: 'Réglages', tabBarIcon: icon('cog', 'cog-outline'), href: WEB ? null : undefined }} />
      </Tabs>
      {/* Lecture à voix haute en cours : lecteur flottant au-dessus des onglets */}
      <MiniPlayer bottom={wide ? 20 : 60 + bottom + 8} wide={wide} />
    </View>
  );
}

/** En tête de la barre latérale (grand écran) : le nom du site. */
function SidebarBrand() {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: 24, paddingTop: 26 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '900', letterSpacing: -0.6 }}>Kiosque</Text>
      <Text style={{ color: t.textFaint, fontSize: 12.5, fontWeight: '600', marginTop: 2 }}>L'actualité, résumée</Text>
    </View>
  );
}
