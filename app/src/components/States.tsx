import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';

/** Cartes fantômes animées pendant le premier chargement. */
export function Skeleton() {
  const t = useTheme();
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const native = Platform.OS !== 'web';
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: native }),
        Animated.timing(opacity, { toValue: 0.5, duration: 800, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  const block = (style: object) => <View style={[{ backgroundColor: t.surfaceAlt, borderRadius: 8 }, style]} />;

  return (
    <Animated.View style={{ opacity }}>
      <View style={[styles.card, { backgroundColor: t.surface }]}>
        {block({ height: 190, borderRadius: 0 })}
        <View style={styles.pad}>
          {block({ width: 120, height: 12 })}
          {block({ width: '92%', height: 18 })}
          {block({ width: '70%', height: 18 })}
        </View>
      </View>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[styles.card, styles.row, { backgroundColor: t.surface }]}>
          <View style={[styles.pad, styles.flex]}>
            {block({ width: 100, height: 11 })}
            {block({ width: '95%', height: 15 })}
            {block({ width: '75%', height: 15 })}
          </View>
          {block({ width: 92, height: 92, borderRadius: 14 })}
        </View>
      ))}
    </Animated.View>
  );
}

interface EmptyProps {
  icon: IconName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
}

export function EmptyState({ icon, title, message, action }: EmptyProps) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.iconWrap, { backgroundColor: t.accentSoft }]}>
        <Icon name={icon} size={34} color={t.accent} />
      </View>
      <Text style={[styles.emptyTitle, { color: t.text, fontSize: t.fs(18) }]}>{title}</Text>
      {message ? <Text style={[styles.emptyMsg, { color: t.textMuted, fontSize: t.fs(14.5) }]}>{message}</Text> : null}
      {action ? (
        <Pressable {...hoverProps} onPress={action.onPress} style={[styles.btn, { backgroundColor: t.accent }]}>
          <Text style={[styles.btnText, { color: t.onAccent }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 10, borderRadius: 20, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  pad: { padding: 14, gap: 10 },
  flex: { flex: 1, paddingLeft: 0 },
  empty: { alignItems: 'center', paddingHorizontal: 40, paddingTop: 70, gap: 12 },
  iconWrap: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyTitle: { fontWeight: '700', textAlign: 'center' },
  emptyMsg: { textAlign: 'center', lineHeight: 21 },
  btn: { marginTop: 10, paddingHorizontal: 22, height: 44, borderRadius: 22, justifyContent: 'center' },
  btnText: { fontWeight: '700', fontSize: 15 },
});
