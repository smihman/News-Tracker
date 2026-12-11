import { MaterialCommunityIcons } from '@expo/vector-icons';
import { memo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { articleMenu, openArticle, tap } from '../lib/actions';
import { hourArticle, THEME_COLORS, type HourArticle, type HourReport, type HourTheme } from '../lib/hourly';
import { SOURCES_BY_ID, sourceColor } from '../lib/sources';
import { useTheme } from '../theme';

const VISIBLE = 3;

function Line({ a }: { a: HourArticle }) {
  const t = useTheme();
  const src = SOURCES_BY_ID[a.source];
  return (
    <Pressable
      onPress={() => void openArticle(hourArticle(a), t.surface)}
      onLongPress={() => articleMenu(hourArticle(a))}
      android_ripple={{ color: t.border }}
      style={styles.line}
    >
      <View style={[styles.dot, { backgroundColor: sourceColor(src) }]} />
      <Text style={[styles.lineText, { color: t.text, fontSize: t.fs(14) }]} numberOfLines={2}>
        {a.title}
        <Text style={{ color: t.textFaint, fontSize: t.fs(12) }}>{`  ${src?.name ?? a.source}`}</Text>
      </Text>
    </Pressable>
  );
}

function Theme({ theme, articles }: { theme: HourTheme; articles: Record<string, HourArticle> }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const list = theme.articles.map((id) => articles[id]).filter((a): a is HourArticle => !!a);
  const color = THEME_COLORS[theme.key] ?? THEME_COLORS.autre;
  const shown = all ? list : list.slice(0, VISIBLE);
  return (
    <View style={styles.theme}>
      <View style={styles.themeHead}>
        <View style={[styles.themeBar, { backgroundColor: color }]} />
        <Text style={[styles.themeLabel, { color }]}>{theme.label.toUpperCase()}</Text>
        <Text style={[styles.themeCount, { color: t.textFaint }]}>{list.length}</Text>
      </View>
      {theme.summary ? (
        <Text style={[styles.summary, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{theme.summary}</Text>
      ) : null}
      {shown.map((a) => (
        <Line key={a.id} a={a} />
      ))}
      {list.length > VISIBLE ? (
        <Pressable
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setAll(!all);
          }}
          hitSlop={6}
          style={styles.more}
        >
          <Text style={[styles.moreText, { color: t.accent }]}>{all ? 'Moins' : `+ ${list.length - VISIBLE} autres`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Une heure : titre, phrase de synthèse, puis les infos rangées par thème. */
export const HourCard = memo(function HourCard({ report, articles }: { report: HourReport; articles: Record<string, HourArticle> }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <View style={styles.head}>
        <Text style={[styles.hour, { color: t.accent }]}>
          {report.hour} h → {report.hour + 1 === 24 ? 0 : report.hour + 1} h
        </Text>
        <Text style={[styles.count, { color: t.textFaint }]}>
          {report.count} info{report.count > 1 ? 's' : ''}
        </Text>
      </View>
      <Text style={[styles.headline, { color: t.text, fontSize: t.fs(16.5), lineHeight: t.fs(22) }]}>{report.headline}</Text>
      {report.themes.map((th) => (
        <Theme key={th.key} theme={th} articles={articles} />
      ))}
    </View>
  );
});

/** Heure en cours : les infos arrivent en direct, classées par thème 20 min après la fin de l'heure. */
export function PendingCard({ items, since }: { items: HourArticle[]; since: number | null }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const from = since ? new Date(since).getHours() : null;
  const shown = all ? items : items.slice(0, 8);
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent, borderWidth: 1.5 }]}>
      <View style={styles.head}>
        <View style={[styles.live, { backgroundColor: t.accent }]} />
        <Text style={[styles.hour, { color: t.accent }]}>{from !== null ? `Depuis ${from} h · en direct` : 'En direct'}</Text>
        <Text style={[styles.count, { color: t.textFaint }]}>{items.length}</Text>
      </View>
      <Text style={[styles.pendingHint, { color: t.textMuted }]}>
        {from !== null ? `Classement par thème de ${from} h → ${(from + 1) % 24} h vers ${(from + 1) % 24} h 20.` : 'Classement par thème 20 min après la fin de chaque heure.'}
      </Text>
      {shown.map((a) => (
        <Line key={a.id} a={a} />
      ))}
      {items.length > 8 ? (
        <Pressable
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setAll(!all);
          }}
          hitSlop={6}
          style={styles.more}
        >
          <Text style={[styles.moreText, { color: t.accent }]}>{all ? 'Moins' : `+ ${items.length - 8} autres`}</Text>
          <MaterialCommunityIcons name={all ? 'chevron-up' : 'chevron-down'} size={16} color={t.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hour: { fontSize: 15, fontWeight: '900', letterSpacing: 0.2, flex: 1 },
  count: { fontSize: 12.5, fontWeight: '700' },
  live: { width: 8, height: 8, borderRadius: 4 },
  headline: { fontWeight: '800', letterSpacing: -0.2 },
  pendingHint: { fontSize: 12.5 },
  theme: { gap: 6, marginTop: 4 },
  themeHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  themeBar: { width: 4, height: 14, borderRadius: 2 },
  themeLabel: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, flex: 1 },
  themeCount: { fontSize: 12, fontWeight: '700' },
  summary: {},
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 4, paddingRight: 4, borderRadius: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  lineText: { flex: 1, lineHeight: 20, fontWeight: '500' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  moreText: { fontWeight: '700', fontSize: 13 },
});
