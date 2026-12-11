import { memo, useCallback } from 'react';

import { articleMenu, openArticle } from '../lib/actions';
import type { Article } from '../lib/db';
import { toggleRead, toggleSaved, useIsRead, useIsSaved } from '../lib/library';
import { useTheme } from '../theme';
import { ArticleCard, type CardVariant } from './ArticleCard';
import { SwipeableRow } from './SwipeableRow';

interface Props {
  article: Article;
  variant: CardVariant;
  now: number;
  onSourcePress?: (sourceId: string) => void;
}

/** Carte + gestes : → garder « À lire », ← marquer lu / non lu, appui long = menu. */
export const ArticleRow = memo(function ArticleRow({ article, variant, now, onSourcePress }: Props) {
  const t = useTheme();
  const read = useIsRead(article.url);
  const saved = useIsSaved(article.url);
  const onPress = useCallback((a: Article) => void openArticle(a, t.surface), [t.surface]);

  return (
    <SwipeableRow
      right={{
        label: saved ? 'Retirer' : 'À lire',
        icon: saved ? 'bookmark-remove-outline' : 'bookmark-plus-outline',
        color: t.accent,
        textColor: t.onAccent,
        onTrigger: () => toggleSaved(article),
      }}
      left={{
        label: read ? 'Non lu' : 'Lu',
        icon: read ? 'email-mark-as-unread' : 'check',
        color: t.success,
        textColor: t.dark ? '#0B2A1C' : '#FFFFFF',
        onTrigger: () => toggleRead(article.url),
      }}
    >
      <ArticleCard
        article={article}
        variant={variant}
        now={now}
        onPress={onPress}
        onLongPress={articleMenu}
        onSourcePress={onSourcePress}
      />
    </SwipeableRow>
  );
});
