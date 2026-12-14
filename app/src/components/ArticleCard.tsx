import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Article } from '../lib/db';
import { SOURCES_BY_ID, sourceColor } from '../lib/sources';
import { relativeTime } from '../lib/time';
import { articleLinkProps, WEB } from '../lib/web';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Thumb } from './Thumb';

export type CardVariant = 'large' | 'compact';

interface Props {
  article: Article;
  variant: CardVariant;
  now: number;
  onPress: (a: Article) => void;
  onLongPress: (a: Article) => void;
  onSourcePress?: (sourceId: string) => void;
}

export const ArticleCard = memo(function ArticleCard({ article, variant, now, onPress, onLongPress, onSourcePress }: Props) {
  const t = useTheme();
  const src = SOURCES_BY_ID[article.source];

  const meta = (
    <View style={styles.meta}>
      <Pressable
        // Site : la carte entière est un lien, on n'y imbrique pas un second élément cliquable
        disabled={WEB || !onSourcePress}
        onPress={onSourcePress ? () => onSourcePress(article.source) : undefined}
        hitSlop={10}
        style={styles.sourceBtn}
        accessibilityRole="button"
        accessibilityLabel={`Filtrer sur ${src?.name ?? article.source}`}
      >
        <View style={[styles.dot, { backgroundColor: sourceColor(src) }]} />
        <Text style={[styles.source, { color: t.text, fontSize: t.fs(12.5) }]} numberOfLines={1}>
          {src?.name ?? article.source}
        </Text>
      </Pressable>
      <Text style={{ color: t.textFaint, fontSize: t.fs(12.5) }} numberOfLines={1}>
        {'  ·  '}
        {relativeTime(article.publishedAt, now)}
      </Text>
      <View style={styles.flex} />
      {src?.acces === 'payant' && <Icon name="lock-outline" size={14} color={t.textFaint} style={styles.icon} />}
    </View>
  );

  const titleStyle = [
    styles.title,
    { color: t.text, fontWeight: '700' as const },
  ];

  const link = articleLinkProps(
    article.url,
    () => onPress(article),
    () => onLongPress(article),
  );

  if (variant === 'large') {
    return (
      <Pressable {...link} android_ripple={{ color: t.border, foreground: true }} style={[styles.card, { backgroundColor: t.surface }]}>
        {/* Sans image, pas de grand visuel vide : la carte commence par le texte */}
        {article.image ? <Thumb uri={article.image} sourceId={article.source} style={styles.hero} big /> : null}
        <View style={styles.body}>
          {meta}
          <Text style={[titleStyle, { fontSize: t.fs(19), lineHeight: t.fs(25) }]} numberOfLines={4}>
            {article.title}
          </Text>
          {article.summary ? (
            <Text style={[styles.summary, { color: t.textMuted, fontSize: t.fs(14.5), lineHeight: t.fs(20.5) }]} numberOfLines={3}>
              {article.summary}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable {...link} android_ripple={{ color: t.border, foreground: true }} style={[styles.card, styles.row, { backgroundColor: t.surface }]}>
      <View style={styles.rowText}>
        {meta}
        <Text style={[titleStyle, { fontSize: t.fs(16), lineHeight: t.fs(21.5) }]} numberOfLines={4}>
          {article.title}
        </Text>
      </View>
      <Thumb uri={article.image} sourceId={article.source} style={styles.thumb} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, borderRadius: 20, overflow: 'hidden' },
  hero: { width: '100%', aspectRatio: 16 / 9 },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 14 },
  rowText: { flex: 1, gap: 6 },
  thumb: { width: 92, height: 92, borderRadius: 14 },
  meta: { flexDirection: 'row', alignItems: 'center' },
  sourceBtn: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 7 },
  source: { fontWeight: '700', flexShrink: 1 },
  flex: { flex: 1 },
  icon: { marginLeft: 6 },
  title: { letterSpacing: -0.2 },
  summary: {},
});
