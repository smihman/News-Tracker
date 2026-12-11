import { FlashList } from '@shopify/flash-list';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { ArticleRow } from '../../components/ArticleRow';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState } from '../../components/States';
import { useSavedMap } from '../../lib/library';
import { useNow } from '../../lib/time';
import { useTheme } from '../../theme';

export default function SavedScreen() {
  const t = useTheme();
  const now = useNow();
  const saved = useSavedMap();
  const items = useMemo(() => [...saved.values()].sort((a, b) => b.at - a.at).map((x) => x.article), [saved]);

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <ScreenHeader
        title="À lire"
        subtitle={items.length ? `${items.length} article${items.length > 1 ? 's' : ''} gardé${items.length > 1 ? 's' : ''} pour plus tard` : undefined}
      />
      <FlashList
        data={items}
        keyExtractor={(a) => a.url}
        renderItem={({ item }) => <ArticleRow article={item} variant="compact" now={now} />}
        extraData={now}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="bookmark-outline"
            title="Rien à lire pour l'instant"
            message="Balayez un article vers la droite pour le garder ici, même hors connexion."
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingTop: 6, paddingBottom: 24 },
});
