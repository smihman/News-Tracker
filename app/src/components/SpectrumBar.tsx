import { StyleSheet, Text, View } from 'react-native';

import { coverageLabel, SOURCES_BY_ID, SPECTRE_STEPS, spectreColor } from '../lib/sources';
import { useTheme } from '../theme';

/** Barre gauche → droite : chaque case s'allume si un média de ce bord couvre le sujet. */
export function SpectrumBar({ sourceIds }: { sourceIds: string[] }) {
  const t = useTheme();
  const covered = new Set(sourceIds.map((id) => SOURCES_BY_ID[id]?.spectre).filter((s) => s !== null && s !== undefined));
  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        {SPECTRE_STEPS.map((s) => (
          <View key={s} style={[styles.seg, { backgroundColor: covered.has(s) ? spectreColor(s) : t.surfaceAlt }]} />
        ))}
      </View>
      <View style={styles.labels}>
        <Text style={[styles.side, { color: t.textFaint }]}>Gauche</Text>
        <Text style={[styles.label, { color: t.textMuted, fontSize: t.fs(12) }]}>{coverageLabel(sourceIds)}</Text>
        <Text style={[styles.side, { color: t.textFaint }]}>Droite</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 5 },
  bar: { flexDirection: 'row', gap: 3, height: 8 },
  seg: { flex: 1, borderRadius: 4 },
  labels: { flexDirection: 'row', alignItems: 'center' },
  side: { fontSize: 10.5, fontWeight: '600', width: 44 },
  label: { flex: 1, textAlign: 'center', fontWeight: '600' },
});
