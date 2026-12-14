import { useMemo } from 'react';
import { Pressable, SectionList, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon } from '../components/Icon';
import { tap } from '../lib/actions';
import { updateSettings, useSettings } from '../lib/settings';
import { SOURCES, sourceColor, spectreColor, type Acces, type Source } from '../lib/sources';
import { useStore } from '../lib/store';
import { syncStore } from '../lib/sync';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';

const ACCES_LABEL: Record<Acces, string> = { gratuit: 'Gratuit', partiel: 'En partie payant', payant: 'Payant' };

export default function SourcesScreen() {
  const t = useTheme();
  const disabled = useSettings((s) => s.disabledSources);
  const status = useStore(syncStore, (s) => s.sourceStatus);
  const followed = SOURCES.length - disabled.length;

  const sections = useMemo(
    () => [
      { title: 'Grands médias', data: SOURCES.filter((s) => s.group === 'generaliste') },
      { title: 'Médias indépendants', data: SOURCES.filter((s) => s.group === 'independant') },
      { title: 'Économie & finance', data: SOURCES.filter((s) => s.group === 'finance') },
    ],
    [],
  );

  const toggle = (id: string) => {
    tap();
    updateSettings({ disabledSources: disabled.includes(id) ? disabled.filter((x) => x !== id) : [...disabled, id] });
  };

  const renderItem = ({ item: s, index, section }: { item: Source; index: number; section: { data: Source[] } }) => {
    const on = !disabled.includes(s.id);
    const st = status[s.id];
    const last = index === section.data.length - 1;
    return (
      <Pressable {...hoverProps}
        onPress={() => toggle(s.id)}
        android_ripple={{ color: t.border }}
        style={[
          styles.row,
          { backgroundColor: t.surface, borderColor: t.border },
          index === 0 && styles.first,
          last && styles.last,
          !last && styles.divider,
        ]}
      >
        <View style={[styles.dot, { backgroundColor: sourceColor(s) }]} />
        <View style={styles.text}>
          <Text style={[styles.name, { color: on ? t.text : t.textFaint, fontSize: t.fs(16) }]}>{s.name}</Text>
          <Text style={[styles.sub, { color: t.textMuted, fontSize: t.fs(13) }]} numberOfLines={2}>
            {s.positionnement} · {ACCES_LABEL[s.acces]}
          </Text>
          {st && !st.ok ? (
            <View style={styles.warn}>
              <Icon name="alert-circle-outline" size={14} color={t.warning} />
              <Text style={[styles.warnText, { color: t.warning }]}>Flux indisponible pour le moment</Text>
            </View>
          ) : st?.viaPhone ? (
            <View style={styles.warn}>
              <Icon name="cellphone-arrow-down" size={14} color={t.textMuted} />
              <Text style={[styles.warnText, { color: t.textMuted }]}>Lu depuis le téléphone (bloqué pour le serveur)</Text>
            </View>
          ) : null}
        </View>
        <Switch
          value={on}
          onValueChange={() => toggle(s.id)}
          trackColor={{ true: t.accent, false: t.surfaceAlt }}
          thumbColor={on ? t.onAccent : t.textFaint}
        />
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <SectionList
        sections={sections}
        keyExtractor={(s) => s.id}
        renderItem={renderItem}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.headRow}>
              <Text style={[styles.count, { color: t.textMuted, fontSize: t.fs(14) }]}>
                {followed} sur {SOURCES.length} suivis
              </Text>
              <Pressable {...hoverProps}
                onPress={() => {
                  tap();
                  updateSettings({ disabledSources: disabled.length ? [] : SOURCES.map((s) => s.id) });
                }}
                style={[styles.allBtn, { backgroundColor: t.accentSoft }]}
              >
                <Text style={[styles.allText, { color: t.accent }]}>{disabled.length ? 'Tout suivre' : 'Aucun'}</Text>
              </Pressable>
            </View>
            <View style={styles.legend}>
              {(
                [
                  ['Gauche', spectreColor(-2)],
                  ['Centre', spectreColor(0)],
                  ['Droite', spectreColor(2)],
                  ['Hors axe', spectreColor(null)],
                  ['Finance', '#C9922E'],
                ] as const
              ).map(([label, color]) => (
                <View key={label} style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: color }]} />
                  <Text style={[styles.legendText, { color: t.textMuted }]}>{label}</Text>
                </View>
              ))}
            </View>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text style={[styles.section, { color: t.textMuted, fontSize: t.fs(13) }]}>{section.title.toUpperCase()}</Text>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingBottom: 40 },
  header: { paddingHorizontal: 18, paddingTop: 8, gap: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontWeight: '600' },
  section: { fontWeight: '700', letterSpacing: 0.8, marginTop: 18, marginBottom: 8, marginHorizontal: 24 },
  row: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, paddingVertical: 14, paddingHorizontal: 16, gap: 14, overflow: 'hidden' },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
  dot: { width: 12, height: 12, borderRadius: 6 },
  text: { flex: 1, gap: 2 },
  name: { fontWeight: '700' },
  sub: { lineHeight: 18 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  warnText: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  allBtn: { paddingHorizontal: 16, height: 38, borderRadius: 19, justifyContent: 'center' },
  allText: { fontWeight: '700', fontSize: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 13, fontWeight: '600' },
});
