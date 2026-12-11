import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { BASE_FILTERS, GENERAL_SOURCES, spectreColor, type FilterKey } from '../lib/sources';
import { useTheme } from '../theme';

interface Props {
  value: FilterKey;
  onChange: (f: FilterKey) => void;
  enabled: string[];
}

export function FilterChips({ value, onChange, enabled }: Props) {
  const t = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // Revenir au début quand on choisit un média depuis une carte
  useEffect(() => {
    if (value.startsWith('source:')) scroll.current?.scrollTo({ x: 0, animated: true });
  }, [value]);

  const chip = (key: FilterKey, label: string, color?: string, closable?: boolean) => {
    const active = value === key;
    return (
      <Pressable
        key={key}
        onPress={() => {
          tap();
          onChange(active && key !== 'tout' ? 'tout' : key);
        }}
        style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceAlt }]}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
        <Text style={[styles.label, { color: active ? t.onAccent : t.text, fontSize: t.fs(13.5) }]}>{label}</Text>
        {closable && active ? <MaterialCommunityIcons name="close" size={15} color={t.onAccent} style={styles.close} /> : null}
      </Pressable>
    );
  };

  const selectedSource = value.startsWith('source:') ? GENERAL_SOURCES.find((s) => `source:${s.id}` === value) : undefined;
  const others = GENERAL_SOURCES.filter((s) => enabled.includes(s.id) && s.id !== selectedSource?.id);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
    >
      {selectedSource ? chip(`source:${selectedSource.id}`, selectedSource.name, spectreColor(selectedSource.spectre), true) : null}
      {BASE_FILTERS.map((f) => chip(f.key, f.label))}
      <View style={[styles.sep, { backgroundColor: t.border }]} />
      {others.map((s) => chip(`source:${s.id}`, s.name, spectreColor(s.spectre)))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, gap: 8, alignItems: 'center', paddingVertical: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 36, borderRadius: 18 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 7 },
  label: { fontWeight: '600' },
  close: { marginLeft: 5 },
  sep: { width: 1, height: 22, marginHorizontal: 4 },
});
