import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { editionShort, useDigest } from '../lib/digest';
import { updateSettings, useSettings } from '../lib/settings';
import { useTheme } from '../theme';

/** Encart « En bref » en haut du Fil : titre du dernier digest + sujets, repliable. */
export function BriefCard({ now }: { now: number }) {
  const t = useTheme();
  const { latest: data } = useDigest('general');
  const collapsed = useSettings((s) => s.briefCollapsed);
  if (!data) return null;
  const { digest } = data;

  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    updateSettings({ briefCollapsed: !collapsed });
  };

  return (
    <View style={[styles.card, { backgroundColor: t.dark ? '#1B1A3A' : '#EEEDFC' }]}>
      <Pressable onPress={toggle} style={styles.head} hitSlop={6}>
        <MaterialCommunityIcons name="creation" size={16} color={t.accent} />
        <Text style={[styles.label, { color: t.accent }]}>EN BREF · {editionShort(digest, now).toUpperCase()}</Text>
        <View style={styles.flex} />
        <MaterialCommunityIcons name={collapsed ? 'chevron-down' : 'chevron-up'} size={20} color={t.accent} />
      </Pressable>
      <Text style={[styles.headline, { color: t.text, fontSize: t.fs(16.5), lineHeight: t.fs(22) }]} numberOfLines={collapsed ? 2 : 4}>
        {digest.headline}
      </Text>
      {!collapsed ? (
        <>
          {digest.topics.slice(0, 5).map((topic, i) => (
            <View key={i} style={styles.row}>
              <Text style={[styles.num, { color: t.accent }]}>{i + 1}</Text>
              <Text style={[styles.topic, { color: t.text, fontSize: t.fs(14.5) }]} numberOfLines={2}>
                {topic.title}
              </Text>
            </View>
          ))}
          <Pressable
            onPress={() => {
              tap();
              router.navigate('/essentiel');
            }}
            style={styles.more}
            hitSlop={6}
          >
            <Text style={[styles.moreText, { color: t.accent }]}>Lire L'essentiel</Text>
            <MaterialCommunityIcons name="chevron-right" size={18} color={t.accent} />
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 20, padding: 14, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 },
  headline: { fontWeight: '800', letterSpacing: -0.2 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  num: { width: 14, fontWeight: '900', fontSize: 14, marginTop: 1 },
  topic: { flex: 1, fontWeight: '600', lineHeight: 20 },
  more: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', marginTop: 2 },
  moreText: { fontWeight: '700', fontSize: 13.5 },
});
