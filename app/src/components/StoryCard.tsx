import { useRecyclingState } from '@shopify/flash-list';
import { memo } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { hourLabel, isMajor, THEME_COLORS, THEME_LABELS, type HourArticle, type Story, type StoryUpdate } from '../lib/hourly';
import { SOURCES_BY_ID } from '../lib/sources';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { BreveLine } from './HourCard';
import { Icon } from './Icon';
import { SpectrumBar } from './SpectrumBar';

const themeLabel = (k: string) => THEME_LABELS.find(([x]) => x === k)?.[1] ?? 'Autres';

/** Médias d'un sujet (identifiants), dans l'ordre d'apparition. */
export function sourcesOf(story: Story, articles: Record<string, HourArticle>): string[] {
  return [...new Set(story.articles.map((id) => articles[id]?.source).filter((x): x is string => !!x))];
}

/** « Le Monde · Le Figaro +2 » */
export function mediaNames(ids: string[], max = 2): string {
  const names = ids.map((id) => SOURCES_BY_ID[id]?.name ?? id);
  return names.slice(0, max).join(' · ') + (names.length > max ? ` +${names.length - max}` : '');
}

/**
 * Infos à montrer (et à lire) pour un sujet : mis à jour depuis la dernière visite, les nouvelles infos ;
 * sinon la dernière info et, si ce n'est pas elle, la plus reprise par les médias.
 */
export function storyLines(story: Story, seenAt: number, fresh: boolean): StoryUpdate[] {
  if (fresh && seenAt > 0) {
    const news = story.updates.filter((u) => u.at > seenAt);
    if (news.length) return news.slice(0, 3);
  }
  const latest = story.updates[0];
  const best = story.updates.reduce((a, b) => (b.articles.length > a.articles.length || (b.top && !a.top) ? b : a), latest);
  return best === latest ? [latest] : [latest, best];
}

/** Sujet titré par sa première info (titre de secours) : inutile d'afficher deux fois le même texte. */
export const titleInLines = (story: Story, lines: StoryUpdate[]) => {
  const head = story.title.replace(/…$/, '');
  return lines.some((u) => u.text.startsWith(head));
};

function Toggle({ open, label, onPress }: { open: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...hoverProps}
      onPress={() => {
        tap();
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        onPress();
      }}
      hitSlop={8}
      style={styles.more}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
    >
      <Text style={[styles.moreText, { color: t.textFaint }]}>{open ? 'Masquer' : label}</Text>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={15} color={t.textFaint} />
    </Pressable>
  );
}

/**
 * Un grand sujet : thème, médias qui en parlent (barre gauche ↔ droite), titre, infos clés (ou celles
 * parues depuis la dernière visite), les autres repliées. Toucher une info déplie ses articles.
 */
export const StoryCard = memo(function StoryCard({
  story,
  articles,
  seenAt,
  fresh,
}: {
  story: Story;
  articles: Record<string, HourArticle>;
  /** dernière mise à jour déjà vue (0 : jamais vu) */
  seenAt: number;
  fresh: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useRecyclingState(false, [story.id]);
  const color = THEME_COLORS[story.theme] ?? THEME_COLORS.autre;
  const shown = storyLines(story, seenAt, fresh);
  const rest = story.updates.filter((u) => !shown.includes(u));
  const badge = fresh ? (seenAt === 0 ? 'Nouveau' : 'Mis à jour') : null;
  const showTitle = !titleInLines(story, shown);
  const srcs = sourcesOf(story, articles);
  const line = (u: StoryUpdate, minor?: boolean) => (
    <BreveLine key={`${u.hour}-${u.text}`} breve={u} articles={articles} color={color} minor={minor} label={hourLabel(u)} />
  );

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <View style={styles.head}>
        <View style={[styles.bar, { backgroundColor: color }]} />
        <Text style={[styles.theme, { color }]} numberOfLines={1}>
          {themeLabel(story.theme).toUpperCase()}
        </Text>
        <View style={styles.flex} />
        {badge ? (
          <View style={[styles.badge, { backgroundColor: t.accentSoft }]}>
            <Text style={[styles.badgeText, { color: t.accent }]}>{badge}</Text>
          </View>
        ) : null}
      </View>
      {showTitle ? <Text style={[styles.title, { color: t.text, fontSize: t.fs(17.5), lineHeight: t.fs(23.5) }]}>{story.title}</Text> : null}
      {shown.map((u) => line(u))}
      {open ? rest.map((u) => line(u, true)) : null}
      {rest.length ? (
        <Toggle open={open} label={`${rest.length} info${rest.length > 1 ? 's' : ''} plus tôt`} onPress={() => setOpen(!open)} />
      ) : null}
      {srcs.length ? (
        <View style={[styles.who, { borderTopColor: t.border }]}>
          <Text style={[styles.whoText, { color: t.textMuted, fontSize: t.fs(13) }]} numberOfLines={1}>
            {mediaNames(srcs, 3)}
          </Text>
          {srcs.length > 1 ? <SpectrumBar sourceIds={srcs} /> : null}
        </View>
      ) : null}
    </View>
  );
});

/**
 * Un sujet en une ligne (titre et dernière info, médias, heure) : rien n'est masqué, rien ne déborde.
 * Toucher la ligne déplie toutes ses infos (puis toucher une info déplie ses articles).
 */
export const StoryRow = memo(function StoryRow({
  story,
  articles,
  fresh,
  last,
}: {
  story: Story;
  articles: Record<string, HourArticle>;
  fresh: boolean;
  last?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useRecyclingState(false, [story.id]);
  const major = isMajor(story);
  const minor = !story.top;
  const color = THEME_COLORS[story.theme] ?? THEME_COLORS.autre;
  const lines = storyLines(story, 0, false);
  const text = titleInLines(story, lines) ? lines[0].text : null;
  const srcs = sourcesOf(story, articles);
  const meta = [srcs.length ? mediaNames(srcs) : '', hourLabel(story.updates[0])].filter(Boolean).join(' · ');

  return (
    <View style={[styles.rowWrap, { backgroundColor: t.surface }, last && styles.rowLast]}>
      <Pressable
        {...hoverProps}
        onPress={() => {
          tap();
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setOpen(!open);
        }}
        android_ripple={{ color: t.border }}
        style={styles.row}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={[styles.rowDot, { backgroundColor: fresh ? t.accent : minor ? t.border : color }]} />
        <View style={styles.flex}>
          <Text
            style={{ color: minor ? t.textMuted : t.text, fontSize: t.fs(minor ? 14 : 14.5), lineHeight: t.fs(20) }}
            numberOfLines={open ? undefined : 2}
          >
            {text ?? (
              <Text style={{ fontWeight: major ? '800' : '700' }}>
                {story.title}
                <Text style={{ fontWeight: '400' }}>{` — ${lines[0].text}`}</Text>
              </Text>
            )}
          </Text>
          <Text style={[styles.rowMeta, { color: fresh ? t.accent : t.textFaint }]} numberOfLines={1}>
            {fresh ? `Nouveau · ${meta}` : meta}
          </Text>
        </View>
      </Pressable>
      {open ? (
        <View style={styles.rowOpen}>
          {story.updates.map((u) => (
            <BreveLine key={`${u.hour}-${u.text}`} breve={u} articles={articles} color={color} minor={!u.top} label={hourLabel(u)} />
          ))}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 10, borderRadius: 22, padding: 16, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bar: { width: 4, height: 14, borderRadius: 2 },
  theme: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, flexShrink: 1 },
  flex: { flex: 1 },
  badge: { paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center' },
  badgeText: { fontSize: 11.5, fontWeight: '800' },
  title: { fontWeight: '800', letterSpacing: -0.2, marginTop: 2, marginBottom: 2 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  moreText: { fontWeight: '700', fontSize: 12.5 },
  who: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 4, gap: 8 },
  whoText: { fontWeight: '600' },
  rowWrap: { marginHorizontal: 12, paddingHorizontal: 14 },
  rowLast: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, paddingBottom: 6, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  rowDot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  rowMeta: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  rowOpen: { paddingLeft: 17, paddingBottom: 8 },
});
