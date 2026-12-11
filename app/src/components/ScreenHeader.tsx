import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme';

interface Props {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children?: ReactNode;
}

/** En-tête de page : grand titre lisible, sous-titre discret, actions à droite. */
export function ScreenHeader({ title, subtitle, right, children }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 10, backgroundColor: t.bg }]}>
      <View style={styles.row}>
        <View style={styles.titles}>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: t.textMuted, fontSize: t.fs(13) }]} numberOfLines={1}>
              {subtitle.charAt(0).toUpperCase() + subtitle.slice(1)}
            </Text>
          ) : null}
          <Text style={[styles.title, { color: t.text, fontSize: t.fs(30) }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 18, paddingBottom: 10, minHeight: 64 },
  titles: { flex: 1 },
  subtitle: { fontWeight: '600', marginBottom: 2 },
  title: { fontWeight: '800', letterSpacing: -0.8 },
});
