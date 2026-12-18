import { memo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { articleMenu, openArticle, tap } from '../lib/actions';
import { hourArticle, THEME_COLORS, type HourArticle, type HourBreve, type HourReport, type HourTheme } from '../lib/hourly';
import { useSettings } from '../lib/settings';
import { SOURCES_BY_ID, sourceColor } from '../lib/sources';
import { articleLinkProps, hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon } from './Icon';

const sourceName = (a: HourArticle | undefined) => (a ? (SOURCES_BY_ID[a.source]?.name ?? a.source) : '');

/** Un article source : son titre et son média ; toucher = lire l'article, appui long = menu. */
export function SourceRow({ article }: { article: HourArticle }) {
  const t = useTheme();
  return (
    <Pressable
      {...articleLinkProps(
        article.url,
        () => void openArticle(hourArticle(article), t.surface),
        () => articleMenu(hourArticle(article)),
      )}
      android_ripple={{ color: t.border }}
      style={styles.source}
    >
      <View style={[styles.dot, { backgroundColor: sourceColor(SOURCES_BY_ID[article.source]) }]} />
      <Text style={[styles.sourceText, { color: t.text, fontSize: t.fs(13.5), lineHeight: t.fs(19) }]}>
        {article.title}
        <Text style={{ color: t.textFaint, fontSize: t.fs(12) }}>{`  ${sourceName(article)}`}</Text>
      </Text>
    </Pressable>
  );
}

/**
 * Une info = une ligne. Les articles sources restent masqués : toucher la ligne les déplie
 * (puis toucher un article l'ouvre).
 */
export function BreveLine({
  breve,
  articles,
  color,
  minor,
  label,
}: {
  breve: Pick<HourBreve, 'text' | 'articles'>;
  articles: Record<string, HourArticle>;
  color: string;
  minor?: boolean;
  /** repère en tête de ligne (heure de l'info dans un sujet) */
  label?: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const list = breve.articles.map((id) => articles[id]).filter((a): a is HourArticle => !!a);
  const media = new Set(list.map((a) => a.source)).size;
  return (
    <View>
      <Pressable {...hoverProps}
        disabled={!list.length}
        onPress={() => {
          tap();
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setOpen(!open);
        }}
        android_ripple={{ color: t.border }}
        style={styles.breve}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={[styles.bullet, { backgroundColor: minor ? t.textFaint : color }]} />
        <Text
          style={[
            styles.breveText,
            { color: minor ? t.textMuted : t.text, fontSize: t.fs(minor ? 14 : 15), lineHeight: t.fs(minor ? 20 : 21.5) },
          ]}
        >
          {label ? <Text style={{ color: t.accent, fontWeight: '800', fontSize: t.fs(13) }}>{`${label}  `}</Text> : null}
          {breve.text}
          {media > 1 ? <Text style={{ color: t.textFaint, fontSize: t.fs(12) }}>{`  · ${media} médias`}</Text> : null}
        </Text>
      </Pressable>
      {open ? (
        <View style={[styles.sources, { borderLeftColor: t.border }]}>
          {list.map((a) => (
            <SourceRow key={a.id} article={a} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Rapports d'avant les brèves : la synthèse du thème, sinon les titres des articles. */
function brevesOf(theme: HourTheme, articles: Record<string, HourArticle>): HourBreve[] {
  if (theme.breves) return theme.breves;
  if (theme.summary) return [{ text: theme.summary, articles: theme.articles }];
  return theme.articles.filter((id) => articles[id]).map((id) => ({ text: articles[id].title, articles: [id] }));
}

/** Rapports d'avant le tri par importance : tout est affiché. */
const isTop = (b: HourBreve) => b.top !== false;
const hasTop = (th: HourTheme) => !th.breves || th.breves.some(isTop);

/**
 * Un thème : une ligne par info importante ; les infos secondaires restent repliées
 * sous « + N autres » (rien n'est perdu).
 */
function Theme({ theme, articles, importantOnly }: { theme: HourTheme; articles: Record<string, HourArticle>; importantOnly: boolean }) {
  const t = useTheme();
  const [showMinor, setShowMinor] = useState(false);
  const color = THEME_COLORS[theme.key] ?? THEME_COLORS.autre;
  const breves = brevesOf(theme, articles);
  const top = breves.filter(isTop);
  // « Importantes seulement » : les infos secondaires ne sont plus proposées
  const minor = importantOnly ? [] : breves.filter((b) => !isTop(b));
  if (!top.length && !minor.length) return null;

  return (
    <View style={styles.theme}>
      <View style={styles.themeHead}>
        <View style={[styles.themeBar, { backgroundColor: color }]} />
        <Text style={[styles.themeLabel, { color }]}>{theme.label.toUpperCase()}</Text>
      </View>
      {top.map((b, i) => (
        <BreveLine key={`t${i}`} breve={b} articles={articles} color={color} />
      ))}
      {showMinor ? minor.map((b, i) => <BreveLine key={`m${i}`} breve={b} articles={articles} color={color} minor />) : null}
      {minor.length > 0 ? (
        <Pressable {...hoverProps}
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setShowMinor(!showMinor);
          }}
          hitSlop={8}
          style={styles.more}
        >
          <Text style={[styles.moreSmall, { color: t.textFaint }]}>
            {showMinor
              ? 'Masquer'
              : top.length
                ? `+ ${minor.length} autre${minor.length > 1 ? 's' : ''}`
                : `${minor.length} info${minor.length > 1 ? 's' : ''} secondaire${minor.length > 1 ? 's' : ''}`}
          </Text>
          <Icon name={showMinor ? 'chevron-up' : 'chevron-down'} size={15} color={t.textFaint} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Une heure : repliée, sa phrase de synthèse et le nombre d'infos par thème ;
 * dépliée, le rapport complet : une ligne par info importante, les secondaires repliées, sources masquées.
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
  const hidden = useSettings((s) => s.hiddenThemes);
  const importantOnly = useSettings((s) => s.importantOnly);
  // Thèmes masqués retirés ; ceux qui ont une info importante passent devant (ordre conservé sinon)
  const themes = report.themes
    .filter((th) => !hidden.includes(th.key) && (!importantOnly || hasTop(th)))
    .sort((a, b) => Number(hasTop(b)) - Number(hasTop(a)));
  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(!open);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <Pressable {...hoverProps} onPress={toggle} style={styles.headBlock} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={styles.head}>
          <Text style={[styles.hour, { color: t.accent }]}>
            {report.endHour ? 'Nuit · ' : ''}
            {report.hour} h → {(report.endHour ?? report.hour + 1) % 24} h
          </Text>
          <Text style={[styles.count, { color: t.textFaint }]}>
            {report.count} info{report.count > 1 ? 's' : ''}
          </Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={22} color={t.textFaint} />
        </View>
        <Text style={[styles.headline, { color: t.text, fontSize: t.fs(15.5), lineHeight: t.fs(22.5) }]}>{report.headline}</Text>
        {!open ? (
          <View style={styles.chips}>
            {themes.map((th) => (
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
      {open ? themes.map((th) => <Theme key={th.key} theme={th} articles={articles} importantOnly={importantOnly} />) : null}
    </View>
  );
});

/** Heure en cours : les titres arrivent en direct, rédigés en brèves 20 min après la fin de l'heure. */
export function PendingCard({ items, since }: { items: HourArticle[]; since: number | null }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const from = since ? new Date(since).getHours() : null;
  // La nuit (1 h → 6 h) fait l'objet d'un seul rapport, à 6 h 20
  const to = from === null ? null : from >= 1 && from < 6 ? 6 : (from + 1) % 24;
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
          ? `Rapport de ${from} h → ${to} h vers ${to} h 20.`
          : 'Rapport 20 min après la fin de chaque heure.'}
      </Text>
      {shown.map((a) => (
        <SourceRow key={a.id} article={a} />
      ))}
      {items.length > VISIBLE ? (
        <Pressable {...hoverProps}
          onPress={() => {
            tap();
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setAll(!all);
          }}
          hitSlop={6}
          style={styles.more}
        >
          <Text style={[styles.moreText, { color: t.accent }]}>{all ? 'Moins' : `+ ${items.length - VISIBLE} autres`}</Text>
          <Icon name={all ? 'chevron-up' : 'chevron-down'} size={16} color={t.accent} />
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
  headline: { fontWeight: '600', letterSpacing: -0.1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 12.5, fontWeight: '600' },
  pendingHint: { fontSize: 12.5 },
  theme: { gap: 4, marginTop: 6 },
  themeHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  themeBar: { width: 4, height: 14, borderRadius: 2 },
  themeLabel: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, flex: 1 },
  breve: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5, paddingRight: 4, borderRadius: 8 },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  breveText: { flex: 1, fontWeight: '400' },
  sources: { marginLeft: 2, paddingLeft: 12, borderLeftWidth: 2, marginBottom: 4 },
  source: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, paddingVertical: 5, paddingRight: 4, borderRadius: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 6 },
  sourceText: { flex: 1, fontWeight: '500' },
  moreSmall: { fontWeight: '700', fontSize: 12.5 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  moreText: { fontWeight: '700', fontSize: 13 },
});
