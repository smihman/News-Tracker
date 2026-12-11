import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { editionShort, editionTitle, type DigestListItem, type DigestPayload } from '../lib/digest';
import { useTheme } from '../theme';
import { TopicCard } from './TopicCard';

const fr = (n: number) => String(n).replace('.', ',');

export function EditionChips({
  list,
  currentId,
  onSelect,
  now,
}: {
  list: DigestListItem[];
  currentId?: string;
  onSelect: (id: string) => void;
  now: number;
}) {
  const t = useTheme();
  if (list.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {list.map((d) => {
        const active = d.id === currentId;
        return (
          <Pressable
            key={d.id}
            onPress={() => {
              tap();
              onSelect(d.id);
            }}
            style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceAlt }]}
          >
            <Text style={[styles.chipText, { color: active ? t.onAccent : t.text }]}>{editionShort(d, now)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Contenu d'un digest : bandeau, sujets, brèves / points à surveiller, mention IA. */
export function DigestBody({
  payload,
  now,
  label,
  topicsTitle,
}: {
  payload: DigestPayload;
  now: number;
  label: string;
  /** intitulé affiché au-dessus des sujets (ex. « Must see ») */
  topicsTitle?: string;
}) {
  const t = useTheme();
  const { digest, articles } = payload;
  const finance = digest.kind === 'finance';

  return (
    <View>
      <View style={[styles.hero, { backgroundColor: finance ? '#2B2410' : '#1E1B4B' }]}>
        <Text style={[styles.heroLabel, { color: finance ? '#E8C26B' : '#A5B4FC' }]}>
          {label.toUpperCase()} · {editionTitle(digest).toUpperCase()}
        </Text>
        <Text style={[styles.heroTitle, { fontSize: t.fs(22), lineHeight: t.fs(28) }]}>{digest.headline}</Text>
        {digest.intro ? <Text style={[styles.heroIntro, { fontSize: t.fs(15), lineHeight: t.fs(22) }]}>{digest.intro}</Text> : null}
        {finance && digest.fx ? (
          <View style={styles.fx}>
            {Object.entries(digest.fx.rates).map(([c, r]) => (
              <View key={c} style={styles.fxItem}>
                <Text style={styles.fxCur}>€/{c}</Text>
                <Text style={styles.fxVal}>{fr(r)}</Text>
              </View>
            ))}
            <Text style={styles.fxNote}>Taux BCE du {digest.fx.date.split('-').reverse().join('/')}</Text>
          </View>
        ) : null}
      </View>

      {topicsTitle ? <Text style={[styles.topicsTitle, { color: t.textMuted }]}>{topicsTitle.toUpperCase()}</Text> : null}
      {digest.topics.map((topic, i) => (
        <TopicCard key={`${digest.id}-${i}`} index={i} topic={topic} articles={articles} showSpectrum={!finance} now={now} />
      ))}

      {digest.briefs.length > 0 ? (
        <View style={[styles.box, { backgroundColor: t.surface }]}>
          <Text style={[styles.boxTitle, { color: t.text }]}>En bref</Text>
          {digest.briefs.map((b, i) => (
            <View key={i} style={styles.item}>
              <View style={[styles.bullet, { backgroundColor: t.accent }]} />
              <Text style={[styles.itemText, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{b}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {digest.watch.length > 0 ? (
        <View style={[styles.box, { backgroundColor: t.surface }]}>
          <Text style={[styles.boxTitle, { color: t.text }]}>À surveiller</Text>
          {digest.watch.map((w, i) => (
            <View key={i} style={styles.item}>
              <MaterialCommunityIcons name="eye-outline" size={17} color="#C9922E" style={styles.itemIcon} />
              <Text style={[styles.itemText, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{w}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.footer}>
        <MaterialCommunityIcons name="creation-outline" size={15} color={t.textFaint} />
        <Text style={[styles.footerText, { color: t.textFaint }]}>
          Résumé rédigé par une IA à partir de {digest.articleCount} articles. Vérifiez les informations importantes dans les articles
          sources{finance ? " ; ceci n'est pas un conseil en investissement" : ''}.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: 12, gap: 8, paddingBottom: 8 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center' },
  chipText: { fontWeight: '600', fontSize: 13.5 },
  topicsTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8, marginHorizontal: 24, marginTop: 4, marginBottom: 8 },
  hero: { marginHorizontal: 12, marginBottom: 12, borderRadius: 24, padding: 20, gap: 10 },
  heroLabel: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 },
  heroTitle: { color: '#FFFFFF', fontWeight: '800', letterSpacing: -0.4 },
  heroIntro: { color: 'rgba(255,255,255,0.82)' },
  fx: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, alignItems: 'center' },
  fxItem: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  fxCur: { color: '#E8C26B', fontSize: 11, fontWeight: '700' },
  fxVal: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  fxNote: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, width: '100%' },
  box: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 10 },
  boxTitle: { fontSize: 17, fontWeight: '800' },
  item: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  itemIcon: { marginTop: 2 },
  itemText: { flex: 1 },
  footer: { flexDirection: 'row', gap: 6, marginHorizontal: 20, marginTop: 4, marginBottom: 20 },
  footerText: { flex: 1, fontSize: 12, lineHeight: 17 },
});
