import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { THEME_COLORS, THEME_LABELS } from '../lib/hourly';
import { syncPushQuietly } from '../lib/push';
import { updateSettings, useSettings } from '../lib/settings';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon } from './Icon';

/** Filtre des thèmes (L'essentiel, Fil) : thèmes affichés (aussi pour « Le point ») et « Importantes seulement ». */
export function ThemeFilter() {
  const t = useTheme();
  const hidden = useSettings((s) => s.hiddenThemes);
  const importantOnly = useSettings((s) => s.importantOnly);

  const toggle = (key: string) => {
    tap();
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    // Au moins un thème reste affiché
    if (next.length >= THEME_LABELS.length) return;
    updateSettings({ hiddenThemes: next });
    syncPushQuietly();
  };

  return (
    <View style={[styles.panel, { backgroundColor: t.surface }]}>
      <Text style={[styles.label, { color: t.textMuted }]}>Thèmes affichés</Text>
      <View style={styles.chips}>
        {THEME_LABELS.map(([key, label]) => {
          const on = !hidden.includes(key);
          const color = THEME_COLORS[key] ?? THEME_COLORS.autre;
          return (
            <Pressable
              {...hoverProps}
              key={key}
              onPress={() => toggle(key)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={[styles.chip, { backgroundColor: on ? t.surfaceAlt : 'transparent', borderColor: on ? 'transparent' : t.border }]}
            >
              <View style={[styles.dot, { backgroundColor: on ? color : t.border }]} />
              <Text style={[styles.chipText, { color: on ? t.text : t.textFaint, textDecorationLine: on ? 'none' : 'line-through' }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.row, { borderTopColor: t.border }]}>
        <Icon name="lightning-bolt" size={19} color={t.accent} />
        <View style={styles.rowText}>
          <Text style={[styles.rowLabel, { color: t.text }]}>Importantes seulement</Text>
          <Text style={[styles.hint, { color: t.textMuted }]}>Masque les infos secondaires (faits locaux, portraits, sport…)</Text>
        </View>
        <Switch
          value={importantOnly}
          onValueChange={(v) => {
            tap();
            updateSettings({ importantOnly: v });
          }}
          trackColor={{ true: t.accent, false: t.surfaceAlt }}
          thumbColor={importantOnly ? t.onAccent : t.textFaint}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 12, marginTop: 10, borderRadius: 20, padding: 14, gap: 10 },
  label: { fontSize: 12.5, fontWeight: '800', letterSpacing: 0.4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 13.5, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 1 },
  rowLabel: { fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 12.5, lineHeight: 17 },
});
