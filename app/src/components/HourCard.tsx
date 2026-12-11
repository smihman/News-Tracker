import { MaterialCommunityIcons } from '@expo/vector-icons';
import { memo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { articleMenu, openArticle, tap } from '../lib/actions';
import { hourArticle, THEME_COLORS, type HourArticle, type HourBreve, type HourReport, type HourTheme } from '../lib/hourly';
import { SOURCES_BY_ID, sourceColor } from '../lib/sources';
import { useTheme } from '../theme';

const sourceName = (a: HourArticle | undefined) => (a ? (SOURCES_BY_ID[a.source]?.name ?? a.source) : '');

/** Une brève : la phrase, puis la source (et le nombre de médias) ; toucher = lire l'article. */
function Breve({ breve, articles }: { breve: HourBreve; articles: Record<string, HourArticle> }) {
  const t = useTheme();
  const list = breve.articles.map((id) => articles[id]).filter((a): a is HourArticle => !!a);
  const first = list[0];
  const more = list.length - 1;
  return (
    <Pressable
      disabled={!first}
      onPress={() => first && void openArticle(hourArticle(first), t.surface)}
      onLongPress={() => first && articleMenu(hourArticle(first))}
      android_ripple={{ color: t.border }}
      style={styles.breve}
    >
      <View style={[styles.dot, { backgroundColor: first ? sourceColor(SOURCES_BY_ID[first.source]) : t.textFaint }]} />
      <Text style={[styles.breveText, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(20.5) }]}>
        {breve.text}
        {first ? (
          <Text style={{ color: t.textFaint, fontSize: t.fs(12) }}>{`  ${sourceName(first)}${more > 0 ? ` +${more}` : ''}`}</Text>
        ) : null}
      </Text>
    </Pressable>
  );
}

/** Termine une phrase par un point si besoin, pour enchaîner les brèves en paragraphe. */
const sentence = (s: string) => (/[.!?…»"]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/**
 * Un thème : les brèves s'enchaînent en un paragraphe continu ; les articles sources
 * restent masqués derrière « Sources (N) », qu'on déplie pour lire un article.
 */
function Theme({ theme, articles }: { theme: HourTheme; articles: Record<string, HourArticle> }) {
  const t = useTheme();
  const [showSources, setShowSources] = useState(false);
  const color = THEME_COLORS[theme.key] ?? THEME_COLORS.autre;
  const list = theme.articles.map((id) => articles[id]).filter((a): a is HourArticle => !!a);
  // Ancien format (avant les brèves) : la synthèse du thème, sinon les titres enchaînés
  const paragraph = theme.breves
    ? theme.breves.map((b) => sentence(b.text)).join(' ')
    : theme.summary || list.map((a) => sentence(a.title)).join(' ');

  return (
    <View style={styles.theme}>
      <View style={styles.themeHead}>
        <View style={[styles.themeBar, { backgroundColor: color }]} />
        <Text style={[styles.themeLabel, { color }]}>{theme.label.toUpperCase()}</Text>
      </View>
      <Text style={[styles.paragraph, { color: t.text, fontSize: t.fs(15), lineHeight: t.fs(22.5) }]}>{paragraph}</Text>
      {list.length > 0 ? (
        <Pressable
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setShowSources(!showSources);
          }}
          hitSlop={8}
          style={styles.sourcesBtn}
        >
          <Text style={[styles.sourcesText, { color: t.textFaint }]}>
            {showSources ? 'Masquer les sources' : `Sources (${list.length})`}
          </Text>
          <MaterialCommunityIcons name={showSources ? 'chevron-up' : 'chevron-down'} size={15} color={t.textFaint} />
        </Pressable>
      ) : null}
      {showSources ? list.map((a) => <Breve key={a.id} breve={{ text: a.title, articles: [a.id] }} articles={articles} />) : null}
    </View>
  );
}

/**
 * Une heure : repliée, sa phrase de synthèse et le nombre d'infos par thème ;
 * dépliée, le rapport complet : un paragraphe par thème (aucune info omise), sources masquées.
 */
export const HourCard = memo(function HourCard({
  report,
  articles,
  defaultOpen,
}: {
  report: HourReport;
  articles: Record<string, HourArticle>;
  defaultOpen: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(!open);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <Pressable onPress={toggle} style={styles.headBlock} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={styles.head}>
          <Text style={[styles.hour, { color: t.accent }]}>
            {report.hour} h → {(report.hour + 1) % 24} h
          </Text>
          <Text style={[styles.count, { color: t.textFaint }]}>
            {report.count} info{report.count > 1 ? 's' : ''}
          </Text>
          <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={t.textFaint} />
        </View>
        <Text style={[styles.headline, { color: t.text, fontSize: t.fs(16), lineHeight: t.fs(22) }]}>{report.headline}</Text>
        {!open ? (
          <View style={styles.chips}>
            {report.themes.map((th) => (
              <View key={th.key} style={styles.chip}>
                <View style={[styles.chipDot, { backgroundColor: THEME_COLORS[th.key] ?? THEME_COLORS.autre }]} />
                <Text style={[styles.chipText, { color: t.textMuted }]}>
                  {th.label} {th.articles.length}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Pressable>
      {open ? report.themes.map((th) => <Theme key={th.key} theme={th} articles={articles} />) : null}
    </View>
  );
});

/** Heure en cours : les titres arrivent en direct, rédigés en brèves 20 min après la fin de l'heure. */
export function PendingCard({ items, since }: { items: HourArticle[]; since: number | null }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const from = since ? new Date(since).getHours() : null;
  const VISIBLE = 5;
  const shown = all ? items : items.slice(0, VISIBLE);
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent, borderWidth: 1.5 }]}>
      <View style={styles.head}>
        <View style={[styles.live, { backgroundColor: t.accent }]} />
        <Text style={[styles.hour, { color: t.accent }]}>{from !== null ? `Depuis ${from} h · en direct` : 'En direct'}</Text>
        <Text style={[styles.count, { color: t.textFaint }]}>{items.length}</Text>
      </View>
      <Text style={[styles.pendingHint, { color: t.textMuted }]}>
        {from !== null
          ? `Rapport de ${from} h → ${(from + 1) % 24} h vers ${(from + 1) % 24} h 20.`
          : 'Rapport 20 min après la fin de chaque heure.'}
      </Text>
      {shown.map((a) => (
        <Breve key={a.id} breve={{ text: a.title, articles: [a.id] }} articles={{ [a.id]: a }} />
      ))}
      {items.length > VISIBLE ? (
        <Pressable
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setAll(!all);
          }}
          hitSlop={6}
          style={styles.more}
        >
          <Text style={[styles.moreText, { color: t.accent }]}>{all ? 'Moins' : `+ ${items.length - VISIBLE} autres`}</Text>
          <MaterialCommunityIcons name={all ? 'chevron-up' : 'chevron-down'} size={16} color={t.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 10 },
  headBlock: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hour: { fontSize: 15, fontWeight: '900', letterSpacing: 0.2, flex: 1 },
  count: { fontSize: 12.5, fontWeight: '700' },
  live: { width: 8, height: 8, borderRadius: 4 },
  headline: { fontWeight: '800', letterSpacing: -0.2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 12.5, fontWeight: '600' },
  pendingHint: { fontSize: 12.5 },
  theme: { gap: 4, marginTop: 6 },
  themeHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  themeBar: { width: 4, height: 14, borderRadius: 2 },
  themeLabel: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, flex: 1 },
  paragraph: { fontWeight: '400' },
  sourcesBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  sourcesText: { fontSize: 12.5, fontWeight: '600' },
  breve: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, paddingVertical: 5, paddingRight: 4, borderRadius: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  breveText: { flex: 1, fontWeight: '500' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  moreText: { fontWeight: '700', fontSize: 13 },
});
