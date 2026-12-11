import { memo, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { articleMenu, openArticle } from '../lib/actions';
import type { Article } from '../lib/db';
import { useTheme } from '../theme';
import { ArticleCard, type CardVariant } from './ArticleCard';

interface Props {
  article: Article;
  variant: CardVariant;
  now: number;
  onSourcePress?: (sourceId: string) => void;
}

/** Une carte d'article dans une liste : toucher = lire, appui long = menu (partager, masquer le média). */
export const ArticleRow = memo(function ArticleRow({ article, variant, now, onSourcePress }: Props) {
  const t = useTheme();
  const onPress = useCallback((a: Article) => void openArticle(a, t.surface), [t.surface]);
  return (
    <View style={styles.row}>
      <ArticleCard article={article} variant={variant} now={now} onPress={onPress} onLongPress={articleMenu} onSourcePress={onSourcePress} />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { marginBottom: 10 },
});
