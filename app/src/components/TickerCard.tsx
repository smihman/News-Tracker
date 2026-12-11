import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { ActivityIndicator, LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { openArticle, tap } from '../lib/actions';
import type { Article } from '../lib/db';
import { useIsRead } from '../lib/library';
import { IMPORTANCE_LABEL, IMPORTANCE_ORDER, type Importance, type TickerArticle, type TickerBrief, type TickerItem } from '../lib/tickers';
import { relativeTime } from '../lib/time';
import { useTheme, type Theme } from '../theme';

const toArticle = (a: TickerArticle): Article => ({
  url: a.url,
  id: a.url,
  source: a.source,
  title: a.title,
  summary: a.summary,
  image: a.image,
  author: null,
  publishedAt: a.publishedAt,
});

function importanceColors(i: Importance, t: Theme): { bg: string; fg: string } {
  switch (i) {
    case 'haute':
      return { bg: t.dark ? '#4A1D0E' : '#FDE4D8', fg: t.dark ? '#FF9A6B' : '#C2410C' };
    case 'moyenne':
      return { bg: t.dark ? '#3A2E10' : '#FBF0D9', fg: t.dark ? '#E8C26B' : '#9A6A00' };
    default:
      return { bg: t.surfaceAlt, fg: t.textMuted };
  }
}

function Line({ a, now }: { a: TickerArticle; now: number }) {
  const t = useTheme();
  const read = useIsRead(a.url);
  return (
    <Pressable onPress={() => void openArticle(toArticle(a), t.surface)} android_ripple={{ color: t.border }} style={styles.line}>
      <View style={styles.flex}>
        <Text style={[styles.lineMeta, { color: t.textMuted, fontSize: t.fs(12) }]}>
          {a.sourceName} · {relativeTime(a.publishedAt, now)}
        </Text>
        <Text style={[styles.lineTitle, { color: read ? t.textFaint : t.text, fontSize: t.fs(14.5) }]} numberOfLines={3}>
          {a.title}
        </Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={t.textFaint} />
    </Pressable>
  );
}

export const TickerCard = memo(function TickerCard({ item, now }: { item: TickerItem; now: number }) {
  const t = useTheme();
  const [open, setOpen] = useState(item.importance === 'haute');
  const c = importanceColors(item.importance, t);
  const quiet = item.importance === 'aucune';

  return (
    <View style={[styles.card, { backgroundColor: t.surface }, item.importance === 'haute' && { borderColor: c.fg, borderWidth: 1.5 }]}>
      <View style={styles.head}>
        <View style={[styles.symbol, { backgroundColor: t.accentSoft }]}>
          <Text style={[styles.symbolText, { color: t.accent }]}>{item.symbol}</Text>
        </View>
        <Text style={[styles.name, { color: t.text, fontSize: t.fs(16) }]} numberOfLines={1}>
          {item.name || item.symbol}
        </Text>
        <View style={[styles.badge, { backgroundColor: c.bg }]}>
          {item.importance === 'haute' ? <MaterialCommunityIcons name="lightning-bolt" size={13} color={c.fg} /> : null}
          <Text style={[styles.badgeText, { color: c.fg }]}>{IMPORTANCE_LABEL[item.importance]}</Text>
        </View>
      </View>

      <Text style={[styles.summary, { color: quiet ? t.textMuted : t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{item.summary}</Text>

      {item.impact ? (
        <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
          <Text style={[styles.noteLabel, { color: '#C9922E' }]}>IMPACT POSSIBLE</Text>
          <Text style={[styles.noteText, { color: t.textMuted, fontSize: t.fs(13.5), lineHeight: t.fs(19) }]}>{item.impact}</Text>
        </View>
      ) : null}

      {item.articles.length > 0 ? (
        <Pressable
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setOpen(!open);
          }}
          hitSlop={6}
          style={[styles.toggle, { borderTopColor: t.border }]}
        >
          <Text style={[styles.toggleText, { color: t.accent }]}>
            {open ? 'Masquer les sources' : `${item.articles.length} source${item.articles.length > 1 ? 's' : ''}`}
          </Text>
          <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={t.accent} />
        </Pressable>
      ) : null}
      {open ? (
        <View style={styles.lines}>
          {item.articles.map((a) => (
            <Line key={a.url} a={a} now={now} />
          ))}
        </View>
      ) : null}
    </View>
  );
});

/** Section « Mes actions » de l'onglet Finance. */
export function TickersSection({
  brief,
  loading,
  error,
  count,
  now,
}: {
  brief: TickerBrief | null;
  loading: boolean;
  error: string | null;
  count: number;
  now: number;
}) {
  const t = useTheme();
  const manage = () => {
    tap();
    router.push('/tickers');
  };

  if (count === 0) {
    return (
      <Pressable onPress={manage} style={[styles.cta, { backgroundColor: t.accentSoft }]}>
        <MaterialCommunityIcons name="chart-line" size={24} color={t.accent} />
        <View style={styles.flex}>
          <Text style={[styles.ctaTitle, { color: t.text }]}>Suivez vos actions</Text>
          <Text style={[styles.ctaText, { color: t.textMuted }]}>
            Ajoutez vos tickers (NVDA, AAPL…) : analyse IA dédiée et alerte en cas d'actu importante.
          </Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={22} color={t.accent} />
      </Pressable>
    );
  }

  const items = brief ? [...brief.tickers].sort((a, b) => IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance]) : [];

  return (
    <View>
      <View style={styles.sectionHead}>
        <Text style={[styles.section, { color: t.textMuted }]}>MES ACTIONS</Text>
        {loading ? <ActivityIndicator size="small" color={t.accent} /> : null}
        <View style={styles.flex} />
        <Pressable onPress={manage} hitSlop={8}>
          <Text style={[styles.manage, { color: t.accent }]}>Gérer</Text>
        </Pressable>
      </View>
      {brief?.overview ? (
        <Text style={[styles.overview, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{brief.overview}</Text>
      ) : null}
      {brief ? (
        <Text style={[styles.meta, { color: t.textFaint }]}>
          Analyse {relativeTime(brief.generatedAt, now)}
          {brief.stale ? ' · limite quotidienne atteinte, analyse précédente' : ''}
        </Text>
      ) : null}
      {error && !brief ? <Text style={[styles.meta, { color: t.warning }]}>{error}</Text> : null}
      {!brief && loading ? <Text style={[styles.meta, { color: t.textMuted }]}>Analyse de vos actions en cours (≈ 15 s)…</Text> : null}
      {items.map((it) => (
        <TickerCard key={it.symbol} item={it} now={now} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginHorizontal: 12, marginBottom: 10, borderRadius: 20, padding: 14, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  symbol: { paddingHorizontal: 10, height: 28, borderRadius: 10, justifyContent: 'center' },
  symbolText: { fontWeight: '900', fontSize: 13.5, letterSpacing: 0.5 },
  name: { flex: 1, fontWeight: '700' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 9, height: 26, borderRadius: 13 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  summary: {},
  note: { borderRadius: 12, padding: 10, gap: 3 },
  noteLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  noteText: {},
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  toggleText: { fontWeight: '700', fontSize: 13 },
  lines: { marginHorizontal: -6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 10 },
  lineMeta: { fontWeight: '600' },
  lineTitle: { fontWeight: '600', lineHeight: 20 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 24, marginTop: 4, marginBottom: 8 },
  section: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8 },
  manage: { fontWeight: '700', fontSize: 14 },
  overview: { marginHorizontal: 20, marginBottom: 4 },
  meta: { marginHorizontal: 20, marginBottom: 10, fontSize: 12.5 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginBottom: 14, borderRadius: 20, padding: 16 },
  ctaTitle: { fontSize: 16, fontWeight: '800' },
  ctaText: { fontSize: 13.5, lineHeight: 19, marginTop: 2 },
});
