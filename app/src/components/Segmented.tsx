import { Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';

export interface Segment<K extends string> {
  key: K;
  label: string;
  /** pastille de couleur à côté du libellé (ex. actualité importante dans le portefeuille) */
  dot?: string;
}

/** Sélecteur de sous-page sous le titre d'un écran : « Heure par heure | Articles », « Marchés | Mon portefeuille ». */
export function Segmented<K extends string>({ items, value, onChange }: { items: Segment<K>[]; value: K; onChange: (key: K) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            {...hoverProps}
            key={it.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              tap();
              onChange(it.key);
            }}
            style={[styles.item, on && { backgroundColor: t.surface, elevation: 2 }]}
          >
            <Text style={[styles.text, { color: on ? t.text : t.textMuted }]} numberOfLines={1}>
              {it.label}
            </Text>
            {it.dot ? <View style={[styles.dot, { backgroundColor: it.dot }]} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderRadius: 14, padding: 4, marginHorizontal: 12, marginTop: 2 },
  item: { flex: 1, flexDirection: 'row', gap: 6, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 14, fontWeight: '700' },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
