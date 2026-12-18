import { memo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { THEME_COLORS, THEME_LABELS, type HourArticle, type Story, type StoryUpdate } from '../lib/hourly';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { BreveLine } from './HourCard';
import { Icon } from './Icon';

const themeLabel = (k: string) => THEME_LABELS.find(([x]) => x === k)?.[1] ?? 'Autres';
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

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

/**
 * Un sujet du jour : son titre, ses infos clés (ou celles parues depuis la dernière visite),
 * les autres repliées. Toucher une info déplie ses articles.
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
  const [open, setOpen] = useState(false);
  const color = THEME_COLORS[story.theme] ?? THEME_COLORS.autre;
  const shown = storyLines(story, seenAt, fresh);
  const rest = story.updates.filter((u) => !shown.includes(u));
  const badge = fresh ? (seenAt === 0 ? 'Nouveau' : 'Mis à jour') : null;
  const showTitle = !titleInLines(story, shown);
  const line = (u: StoryUpdate, minor?: boolean) => (
    <BreveLine key={`${u.hour}-${u.text}`} breve={u} articles={articles} color={color} minor={minor} label={`${u.hour} h`} />
  );

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <View style={styles.head}>
        <View style={[styles.bar, { backgroundColor: color }]} />
        <Text style={[styles.theme, { color }]} numberOfLines={1}>
          {themeLabel(story.theme).toUpperCase()}
        </Text>
        <Text style={[styles.meta, { color: t.textFaint }]}>{plural(story.sources, 'média', 'médias')}</Text>
        {badge ? (
          <View style={[styles.badge, { backgroundColor: t.accentSoft }]}>
            <Text style={[styles.badgeText, { color: t.accent }]}>{badge}</Text>
          </View>
        ) : null}
      </View>
      {showTitle ? <Text style={[styles.title, { color: t.text, fontSize: t.fs(17.5), lineHeight: t.fs(23.5) }]}>{story.title}</Text> : null}
      {shown.map((u) => line(u))}
      {open ? rest.map((u) => line(u, true)) : null}
      {rest.length ? <Toggle open={open} label={plural(rest.length, 'info plus tôt', 'infos plus tôt')} onPress={() => setOpen(!open)} /> : null}
    </View>
  );
});

/**
 * Liste compacte, une ligne par sujet (la plus récente d'abord) : infos importantes reprises par un seul
 * média, ou sujets secondaires (repliés). `initial` : lignes visibles avant « + N autres ».
 */
export function BriefList({
  title,
  hint,
  stories,
  articles,
  initial = 0,
  minor,
}: {
  title: string;
  hint?: string;
  stories: Story[];
  articles: Record<string, HourArticle>;
  initial?: number;
  minor?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  if (!stories.length) return null;
  const list = [...stories].sort((a, b) => b.lastAt - a.lastAt);
  const shown = open ? list : list.slice(0, initial);
  const more = list.length - initial;
  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <Text style={[styles.othersTitle, { color: minor ? t.textMuted : t.text }]}>{title}</Text>
      {hint ? <Text style={[styles.othersHint, { color: t.textFaint }]}>{hint}</Text> : null}
      {shown.map((s) => (
        <BreveLine
          key={s.id}
          breve={s.updates[0]}
          articles={articles}
          color={THEME_COLORS[s.theme] ?? THEME_COLORS.autre}
          minor={minor}
          label={`${s.updates[0].hour} h`}
        />
      ))}
      {more > 0 ? (
        <Toggle open={open} label={initial ? `+ ${more} autre${more > 1 ? 's' : ''}` : 'Afficher'} onPress={() => setOpen(!open)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 10, borderRadius: 22, padding: 16, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bar: { width: 4, height: 14, borderRadius: 2 },
  theme: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, flexShrink: 1 },
  meta: { fontSize: 12, fontWeight: '700', flex: 1 },
  badge: { paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center' },
  badgeText: { fontSize: 11.5, fontWeight: '800' },
  title: { fontWeight: '800', letterSpacing: -0.2, marginTop: 2, marginBottom: 2 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  moreText: { fontWeight: '700', fontSize: 12.5 },
  othersTitle: { fontSize: 15, fontWeight: '800' },
  othersHint: { fontSize: 12.5, marginBottom: 2 },
});
