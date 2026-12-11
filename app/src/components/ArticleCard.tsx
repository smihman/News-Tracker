import { MaterialCommunityIcons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Article } from '../lib/db';
import { useIsRead, useIsSaved } from '../lib/library';
import { SOURCES_BY_ID, spectreColor } from '../lib/sources';
import { relativeTime } from '../lib/time';
import { useTheme } from '../theme';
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
  const read = useIsRead(article.url);
  const saved = useIsSaved(article.url);
  const src = SOURCES_BY_ID[article.source];

  const meta = (
    <View style={styles.meta}>
      <Pressable
        onPress={onSourcePress ? () => onSourcePress(article.source) : undefined}
        hitSlop={10}
        style={styles.sourceBtn}
        accessibilityRole="button"
        accessibilityLabel={`Filtrer sur ${src?.name ?? article.source}`}
      >
        <View style={[styles.dot, { backgroundColor: spectreColor(src?.spectre) }]} />
        <Text style={[styles.source, { color: t.text, fontSize: t.fs(12.5) }]} numberOfLines={1}>
          {src?.name ?? article.source}
        </Text>
      </Pressable>
      <Text style={{ color: t.textFaint, fontSize: t.fs(12.5) }} numberOfLines={1}>
        {'  ·  '}
        {relativeTime(article.publishedAt, now)}
      </Text>
      <View style={styles.flex} />
      {src?.acces === 'payant' && <MaterialCommunityIcons name="lock-outline" size={14} color={t.textFaint} style={styles.icon} />}
      {saved && <MaterialCommunityIcons name="bookmark" size={15} color={t.accent} style={styles.icon} />}
    </View>
  );

  const titleStyle = [
    styles.title,
    { color: read ? t.textFaint : t.text, fontWeight: read ? ('500' as const) : ('700' as const) },
  ];

  if (variant === 'large') {
    return (
      <Pressable
        onPress={() => onPress(article)}
        onLongPress={() => onLongPress(article)}
        delayLongPress={350}
        android_ripple={{ color: t.border, foreground: true }}
        style={[styles.card, { backgroundColor: t.surface }]}
      >
        <Thumb uri={article.image} sourceId={article.source} style={styles.hero} dimmed={read} big />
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
    <Pressable
      onPress={() => onPress(article)}
      onLongPress={() => onLongPress(article)}
      delayLongPress={350}
      android_ripple={{ color: t.border, foreground: true }}
      style={[styles.card, styles.row, { backgroundColor: t.surface }]}
    >
      <View style={styles.rowText}>
        {meta}
        <Text style={[titleStyle, { fontSize: t.fs(16), lineHeight: t.fs(21.5) }]} numberOfLines={4}>
          {article.title}
        </Text>
      </View>
      <Thumb uri={article.image} sourceId={article.source} style={styles.thumb} dimmed={read} />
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
