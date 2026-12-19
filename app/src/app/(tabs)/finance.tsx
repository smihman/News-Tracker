import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { ArticleRow } from '../../components/ArticleRow';
import { DigestBody, EditionChips } from '../../components/DigestBody';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Segmented } from '../../components/Segmented';
import { EmptyState, Skeleton } from '../../components/States';
import { TickersSection } from '../../components/TickerCard';
import { useDigest } from '../../lib/digest';
import { updateSettings, useSettings, type FinanceView } from '../../lib/settings';
import { FINANCE_SOURCE_IDS } from '../../lib/sources';
import { useStore } from '../../lib/store';
import { syncIfStale, syncNow, syncStore } from '../../lib/sync';
import { useTickerBrief } from '../../lib/tickers';
import { longDate, useNow } from '../../lib/time';
import { useArticles } from '../../lib/useArticles';
import { CONTENT_MAX, useXWide } from '../../lib/layout';
import { WEB } from '../../lib/web';
import { useTheme } from '../../theme';

/**
 * Finance, en deux sous-pages choisies en haut de l'écran :
 * - Marchés : analyse IA globale (matin, midi, soir), taux BCE et fil des sources économiques ;
 * - Mon portefeuille (app seulement) : analyse IA de l'actualité de mes actions.
 * La dernière sous-page ouverte est retenue ; une alerte « Mes actions » ouvre directement le portefeuille.
 */
export default function FinanceScreen() {
  const t = useTheme();
  const xwide = useXWide();
  const now = useNow();
  const saved = useSettings((s) => s.financeView);
  const view: FinanceView = WEB ? 'marches' : saved;
  const { vue } = useLocalSearchParams<{ vue?: string }>();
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

  // Ouverture depuis une notification (/finance?vue=portefeuille) : on affiche la sous-page demandée
  useEffect(() => {
    if (vue !== 'marches' && vue !== 'portefeuille') return;
    updateSettings({ financeView: vue });
    router.setParams({ vue: undefined } as never);
  }, [vue]);

  useEffect(() => {
    if (syncId === 0) return;
    setPulling(false);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncId]);

  // Pastille sur « Mon portefeuille » quand une de mes actions a une actualité importante
  const hot = tickers.brief?.tickers.some((x) => x.importance === 'haute') ? (t.dark ? '#FF9A6B' : '#C2410C') : undefined;
  const portfolio = view === 'portefeuille';

  const header = (
    <View>
      <ScreenHeader title="Finance" subtitle={longDate(now)}>
        {/* « Mon portefeuille » : propre à l'app (pas sur le site web) */}
        {WEB ? null : (
          <Segmented<FinanceView>
            items={[
              { key: 'marches', label: 'Marchés' },
              { key: 'portefeuille', label: 'Mon portefeuille', dot: hot },
            ]}
            value={view}
            onChange={(v) => updateSettings({ financeView: v })}
          />
        )}
      </ScreenHeader>
      {portfolio ? (
        <View style={styles.portfolio}>
          <TickersSection brief={tickers.brief} loading={tickers.loading} error={tickers.error} count={tickers.count} now={now} />
        </View>
      ) : (
        <View>
          <Text style={[styles.section, styles.first, { color: t.textMuted }]}>ANALYSE DES MARCHÉS</Text>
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
      )}
    </View>
  );

  return (
    // Très grand écran : une colonne de lecture centrée (les longues lignes se lisent mal)
    <View style={[styles.screen, { backgroundColor: t.bg }, xwide && styles.reading]}>
      <FlashList
        // Changer de sous-page repart du haut de l'écran
        key={view}
        data={portfolio ? [] : items}
        keyExtractor={(a) => a.url}
        renderItem={({ item }) => <ArticleRow article={item} variant="compact" now={now} />}
        extraData={now}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        onEndReached={portfolio ? undefined : loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              if (portfolio) {
                void tickers.refresh().finally(() => setPulling(false));
                return;
              }
              void digest.refresh();
              void syncNow();
            }}
            colors={[t.accent]}
            progressBackgroundColor={t.surface}
          />
        }
        ListEmptyComponent={!portfolio && initialLoading ? <ActivityIndicator color={t.accent} style={styles.spinner} /> : null}
        ListFooterComponent={
          portfolio ? null : loadingMore ? (
            <ActivityIndicator color={t.accent} style={styles.spinner} />
          ) : end && items.length ? (
            <View style={styles.spacer} />
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  reading: { width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' },
  list: { paddingBottom: 24 },
  portfolio: { paddingTop: 12 },
  section: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8, marginHorizontal: 24, marginTop: 8, marginBottom: 10 },
  first: { marginTop: 14 },
  spinner: { marginVertical: 24 },
  spacer: { height: 24 },
});
