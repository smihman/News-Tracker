import { FlashList } from '@shopify/flash-list';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { ArticleRow } from '../../components/ArticleRow';
import { DigestBody, EditionChips } from '../../components/DigestBody';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState, Skeleton } from '../../components/States';
import { TickersSection } from '../../components/TickerCard';
import { useDigest } from '../../lib/digest';
import { useTickerBrief } from '../../lib/tickers';
import { useSettings } from '../../lib/settings';
import { FINANCE_SOURCE_IDS } from '../../lib/sources';
import { useStore } from '../../lib/store';
import { syncIfStale, syncNow, syncStore } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { useArticles } from '../../lib/useArticles';
import { useTheme } from '../../theme';

/** Finance : analyse IA (marchés, taux, entreprises) + fil des sources économiques. */
export default function FinanceScreen() {
  const t = useTheme();
  const now = useNow();
  const digest = useDigest('finance');
  const tickers = useTickerBrief();
  const disabled = useSettings((s) => s.disabledSources);
  const sources = useMemo(() => FINANCE_SOURCE_IDS.filter((id) => !disabled.includes(id)), [disabled]);
  const { items, initialLoading, loadingMore, end, reload, loadMore } = useArticles(sources, '');
  const syncId = useStore(syncStore, (s) => s.syncId);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    syncIfStale();
  }, []);

  useEffect(() => {
    if (syncId === 0) return;
    setPulling(false);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncId]);

  const header = (
    <View>
      <ScreenHeader title="Finance" subtitle={longDate(now)} />
      {/* « Mes actions » : propre à l'app (pas sur le site web) */}
      {Platform.OS !== 'web' ? (
        <TickersSection brief={tickers.brief} loading={tickers.loading} error={tickers.error} count={tickers.count} now={now} />
      ) : null}
      <Text style={[styles.section, { color: t.textMuted }]}>MARCHÉS · ANALYSE GLOBALE</Text>
      <EditionChips list={digest.list} currentId={digest.data?.digest.id} onSelect={digest.select} now={now} />
      {digest.data ? (
        <DigestBody payload={digest.data} now={now} label="Analyse" />
      ) : digest.loading ? (
        <Skeleton />
      ) : digest.hasApi ? (
        <EmptyState icon="chart-line" title="Analyse en préparation" message="Elle est rédigée chaque jour à 7 h, 12 h et 18 h." />
      ) : null}
      <Text style={[styles.section, { color: t.textMuted }]}>DERNIÈRES INFOS ÉCO</Text>
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <FlashList
        data={items}
        keyExtractor={(a) => a.url}
        renderItem={({ item }) => <ArticleRow article={item} variant="compact" now={now} />}
        extraData={now}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              void digest.refresh();
              void tickers.refresh();
              void syncNow();
            }}
            colors={[t.accent]}
            progressBackgroundColor={t.surface}
          />
        }
        ListEmptyComponent={initialLoading ? <ActivityIndicator color={t.accent} style={styles.spinner} /> : null}
        ListFooterComponent={
          loadingMore ? <ActivityIndicator color={t.accent} style={styles.spinner} /> : end && items.length ? <View style={styles.spacer} /> : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingBottom: 24 },
  section: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8, marginHorizontal: 24, marginTop: 8, marginBottom: 10 },
  spinner: { marginVertical: 24 },
  spacer: { height: 24 },
});
