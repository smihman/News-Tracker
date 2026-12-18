import { memo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { articleMenu, openArticle, tap } from '../lib/actions';
import { toArticle, type DigestArticle, type DigestTopic } from '../lib/digest';
import { hourLabel, type HourArticle, type StoryUpdate } from '../lib/hourly';
import { SOURCES_BY_ID, sourceColor } from '../lib/sources';
import { relativeTime } from '../lib/time';
import { articleLinkProps, hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { BreveLine } from './HourCard';
import { Icon } from './Icon';
import { SpectrumBar } from './SpectrumBar';

interface Props {
  index: number;
  topic: DigestTopic;
  articles: Record<string, DigestArticle>;
  showSpectrum: boolean;
  now: number;
  /** « Nouveau » / « Mis à jour » depuis la dernière visite */
  badge?: string | null;
  /** nouveautés du sujet parues après l'édition */
  after?: StoryUpdate[];
  /** articles des rapports horaires (pour les nouveautés) */
  hourArticles?: Record<string, HourArticle>;
}

function ArticleLine({ a, now }: { a: DigestArticle; now: number }) {
  const t = useTheme();
  const src = SOURCES_BY_ID[a.source];
  return (
    <Pressable
      {...articleLinkProps(
        a.url,
        () => void openArticle(toArticle(a), t.surface),
        () => articleMenu(toArticle(a)),
      )}
      android_ripple={{ color: t.border }}
      style={styles.line}
    >
      <View style={[styles.lineDot, { backgroundColor: sourceColor(src) }]} />
      <View style={styles.flex}>
        <Text style={[styles.lineMeta, { color: t.textMuted, fontSize: t.fs(12) }]}>
          {src?.name ?? a.source} · {relativeTime(a.publishedAt, now)}
          {src?.acces === 'payant' ? '  🔒' : ''}
        </Text>
        <Text style={[styles.lineTitle, { color: t.text, fontSize: t.fs(14.5) }]} numberOfLines={3}>
          {a.title}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color={t.textFaint} />
    </Pressable>
  );
}

export const TopicCard = memo(function TopicCard({ index, topic, articles, showSpectrum, now, badge, after, hourArticles }: Props) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const list = topic.articles.map((id) => articles[id]).filter((a): a is DigestArticle => !!a);
  const sourceIds = [...new Set(list.map((a) => a.source))];
  const names = sourceIds.map((id) => SOURCES_BY_ID[id]?.name ?? id);
  const shown = names.slice(0, 3).join(' · ') + (names.length > 3 ? ` +${names.length - 3}` : '');

  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(!open);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <View style={styles.head}>
        <View style={[styles.num, { backgroundColor: t.accentSoft }]}>
          <Text style={[styles.numText, { color: t.accent }]}>{index + 1}</Text>
        </View>
        <Text style={[styles.title, { color: t.text, fontSize: t.fs(17.5), lineHeight: t.fs(23) }]}>{topic.title}</Text>
        {badge ? (
          <View style={[styles.badge, { backgroundColor: t.accentSoft }]}>
            <Text style={[styles.badgeText, { color: t.accent }]}>{badge}</Text>
          </View>
        ) : null}
      </View>

      <Text style={[styles.summary, { color: t.text, fontSize: t.fs(15), lineHeight: t.fs(22) }]}>{topic.summary}</Text>

      {topic.angle ? (
        <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
          <Text style={[styles.noteLabel, { color: t.accent }]}>REGARDS CROISÉS</Text>
          <Text style={[styles.noteText, { color: t.textMuted, fontSize: t.fs(14), lineHeight: t.fs(20) }]}>{topic.angle}</Text>
        </View>
      ) : null}
      {topic.impact ? (
        <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
          <Text style={[styles.noteLabel, { color: '#C9922E' }]}>IMPACT POSSIBLE</Text>
          <Text style={[styles.noteText, { color: t.textMuted, fontSize: t.fs(14), lineHeight: t.fs(20) }]}>{topic.impact}</Text>
        </View>
      ) : null}

      {after?.length ? (
        <View style={[styles.after, { borderLeftColor: t.accent }]}>
          <Text style={[styles.noteLabel, { color: t.accent }]}>DEPUIS L'ÉDITION</Text>
          {after.slice(0, 4).map((u) => (
            <BreveLine key={`${u.hour}-${u.text}`} breve={u} articles={hourArticles ?? {}} color={t.accent} label={hourLabel(u)} />
          ))}
          {after.length > 4 ? (
            <Text style={[styles.afterMore, { color: t.textFaint }]}>
              + {after.length - 4} info{after.length - 4 > 1 ? 's' : ''} plus ancienne{after.length - 4 > 1 ? 's' : ''}
            </Text>
          ) : null}
        </View>
      ) : null}

      {showSpectrum && sourceIds.length > 0 ? <SpectrumBar sourceIds={sourceIds} /> : null}

      {list.length > 0 ? (
        <Pressable {...hoverProps} onPress={toggle} style={[styles.sources, { borderTopColor: t.border }]} hitSlop={6}>
          <View style={styles.dots}>
            {sourceIds.slice(0, 5).map((id) => (
              <View key={id} style={[styles.dot, { backgroundColor: sourceColor(SOURCES_BY_ID[id]), borderColor: t.surface }]} />
            ))}
          </View>
          <Text style={[styles.sourcesText, { color: t.textMuted, fontSize: t.fs(13) }]} numberOfLines={1}>
            {shown}
          </Text>
          <Text style={[styles.more, { color: t.accent }]}>
            {open ? 'Masquer' : `${list.length} article${list.length > 1 ? 's' : ''}`}
          </Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={t.accent} />
        </Pressable>
      ) : null}

      {open ? (
        <View style={styles.lines}>
          {list.map((a) => (
            <ArticleLine key={a.id} a={a} now={now} />
          ))}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 12 },
  head: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { fontWeight: '800', fontSize: 14 },
  title: { flex: 1, fontWeight: '800', letterSpacing: -0.3 },
  badge: { paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', marginTop: 4 },
  badgeText: { fontSize: 11.5, fontWeight: '800' },
  after: { borderLeftWidth: 3, paddingLeft: 10, gap: 2 },
  afterMore: { fontSize: 12.5, fontWeight: '600' },
  summary: {},
  note: { borderRadius: 14, padding: 12, gap: 4 },
  noteLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  noteText: {},
  sources: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  dots: { flexDirection: 'row' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, marginRight: -4 },
  sourcesText: { flex: 1, fontWeight: '600', marginLeft: 6 },
  more: { fontWeight: '700', fontSize: 13 },
  lines: { marginHorizontal: -8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12 },
  lineDot: { width: 8, height: 8, borderRadius: 4 },
  flex: { flex: 1, gap: 2 },
  lineMeta: { fontWeight: '600' },
  lineTitle: { fontWeight: '600', lineHeight: 20 },
});
