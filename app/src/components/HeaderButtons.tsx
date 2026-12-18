import { Pressable, StyleSheet, Text } from 'react-native';

import { tap } from '../lib/actions';
import type { HourlyDay } from '../lib/hourly';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** Bascule « Hier » ↔ « Aujourd'hui » dans l'en-tête. */
export function DayPill({ day, onChange }: { day: HourlyDay; onChange: (d: HourlyDay) => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...hoverProps}
      onPress={() => {
        tap();
        onChange(day === 'today' ? 'hier' : 'today');
      }}
      accessibilityRole="button"
      style={[styles.pill, { backgroundColor: t.surfaceAlt }]}
    >
      <Icon name={day === 'today' ? 'history' : 'clock-time-four-outline'} size={17} color={t.text} />
      <Text style={[styles.pillText, { color: t.text }]}>{day === 'today' ? 'Hier' : "Aujourd'hui"}</Text>
    </Pressable>
  );
}

/** Bouton rond de l'en-tête ; teinté quand l'option est active (filtre appliqué, panneau ouvert). */
export function RoundButton({ icon, label, active, onPress }: { icon: IconName; label: string; active?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...hoverProps}
      onPress={() => {
        tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={[styles.round, { backgroundColor: active ? t.accentSoft : t.surfaceAlt }]}
    >
      <Icon name={icon} size={21} color={active ? t.accent : t.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20 },
  pillText: { fontSize: 14, fontWeight: '700' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
