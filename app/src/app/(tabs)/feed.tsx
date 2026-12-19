import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { ArticleRow } from '../../components/ArticleRow';
import type { CardVariant } from '../../components/ArticleCard';
import { FadeIn } from '../../components/FadeIn';
import { FilterChips } from '../../components/FilterChips';
import { DayPill, RoundButton } from '../../components/HeaderButtons';
import { HourlyTimeline } from '../../components/HourlyTimeline';
import { useXWide } from '../../lib/layout';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { usePlayerInset } from '../../components/Listen';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Segmented } from '../../components/Segmented';
import { EmptyState, Skeleton } from '../../components/States';
import { ThemeFilter } from '../../components/ThemeFilter';
import { tap } from '../../lib/actions';
import type { Article } from '../../lib/db';
import type { HourlyDay } from '../../lib/hourly';
import { updateSettings, useSettings, type FeedView } from '../../lib/settings';
import { SOURCES, sourcesForFilter, type FilterKey } from '../../lib/sources';
import { useStore } from '../../lib/store';
import { syncIfStale, syncNow, syncStore } from '../../lib/sync';
import { longDate, relativeTime, useDebounced, useNow } from '../../lib/time';
import { useArticles } from '../../lib/useArticles';
import { hoverProps } from '../../lib/web';
import { useTheme } from '../../theme';

/**
 * Fil : tout ce qui est sorti, dans l'ordre du temps. « Heure par heure » (par défaut) : la journée
 * résumée heure par heure ; « Articles » : tous les articles, filtres par bord et par média, recherche.
 */
export default function FeedScreen() {
  const t = useTheme();
  const now = useNow();
  const view = useSettings((s) => s.feedView);
  const params = useLocalSearchParams<{ vue?: string }>();
  const [day, setDay] = useState<HourlyDay>('today');
  const [filterOpen, setFilterOpen] = useState(false);
  const hidden = useSettings((s) => s.hiddenThemes);
  const importantOnly = useSettings((s) => s.importantOnly);
  const inset = usePlayerInset();
  const xwide = useXWide();

  // Lien « /feed?vue=heures » (ancien onglet Aujourd'hui, notifications)
  // (appliqué une fois par valeur, sans toucher aux paramètres : la navigation n'est pas encore prête au démarrage)
  useEffect(() => {
    if (params.vue === 'heures' || params.vue === 'articles') updateSettings({ feedView: params.vue });
  }, [params.vue]);

  // --- Filtres & recherche
  const [filter, setFilter] = useState<FilterKey>('tout');
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 250);
  const disabled = useSettings((s) => s.disabledSources);
  const cardStyle = useSettings((s) => s.cardStyle);
  const enabled = useMemo(() => SOURCES.filter((s) => !disabled.includes(s.id)).map((s) => s.id), [disabled]);
  const sources = useMemo(() => sourcesForFilter(filter, enabled), [filter, enabled]);

  // Un média masqué ne doit plus rester sélectionné
  useEffect(() => {
    if (filter.startsWith('source:') && !enabled.includes(filter.slice(7))) setFilter('tout');
  }, [enabled, filter]);

  const { items, initialLoading, loadingMore, end, reload, loadMore } = useArticles(sources, debounced);

  // --- Synchronisation
  const syncing = useStore(syncStore, (s) => s.syncing);
  const lastSync = useStore(syncStore, (s) => s.lastSync);
  const lastError = useStore(syncStore, (s) => s.lastError);
  const syncId = useStore(syncStore, (s) => s.syncId);
  const serverDown = useStore(syncStore, (s) => s.serverDown);
  const [pulling, setPulling] = useState(false);
  const [pendingNew, setPendingNew] = useState(0);
  const listRef = useRef<FlashListRef<Article>>(null);
  const offset = useRef(0);
  const [headerH, setHeaderH] = useState(180);

  useEffect(() => {
    syncIfStale();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && syncIfStale());
    return () => sub.remove();
  }, []);

  // Fin de synchro : on recharge, sauf si l'utilisateur lit plus bas (bulle « nouveaux articles »)
  useEffect(() => {
    if (syncId === 0) return;
    setPulling(false);
    const added = syncStore.get().lastAdded;
    if (offset.current > 600 && added > 0) setPendingNew((n) => n + added);
    else void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncId]);

  const onRefresh = useCallback(() => {
    setPulling(true);
    void syncNow();
  }, []);

  const showNew = useCallback(() => {
    tap();
    setPendingNew(0);
    void reload();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [reload]);

  const onSourcePress = useCallback((id: string) => {
    tap();
    setFilter(`source:${id}`);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);

  // --- Rendu
  const variantFor = useCallback(
    (a: Article, index: number): CardVariant => {
      if (cardStyle === 'grandes') return 'large';
      if (cardStyle === 'compactes') return 'compact';
      // Mixte : une grande carte de temps en temps, seulement si l'article a une image
      return a.image && index % 7 === 0 ? 'large' : 'compact';
    },
    [cardStyle],
  );

  const status = syncing
    ? 'Mise à jour…'
    : lastError
      ? `Hors ligne${lastSync ? ` · ${relativeTime(lastSync, now)}` : ''}`
      : lastSync
        ? `Mis à jour ${relativeTime(lastSync, now)}${serverDown ? ' (serveur injoignable, lecture directe)' : ''}`
        : '';

  const empty = (() => {
    if (initialLoading || (syncing && items.length === 0)) return <Skeleton />;
    if (debounced) return <EmptyState icon="magnify" title="Aucun résultat" message={`Rien ne correspond à « ${debounced} ».`} />;
    if (enabled.length === 0)
      return (
        <EmptyState
          icon="playlist-check"
          title="Aucun média suivi"
          message="Choisissez les journaux que vous voulez suivre."
          action={{ label: 'Choisir mes médias', onPress: () => router.navigate('/sources') }}
        />
      );
    if (lastError)
      return (
        <EmptyState icon="wifi-off" title="Pas de connexion" message={lastError} action={{ label: 'Réessayer', onPress: onRefresh }} />
      );
    return <EmptyState icon="newspaper-variant-outline" title="Rien pour l'instant" action={{ label: 'Actualiser', onPress: onRefresh }} />;
  })();

  const switcher = (
    <Segmented<FeedView>
      items={[
        { key: 'heures', label: 'Heure par heure' },
        { key: 'articles', label: 'Articles' },
      ]}
      value={view}
      onChange={(v) => updateSettings({ feedView: v })}
    />
  );

  if (view === 'heures')
    return (
      <View style={[styles.screen, { backgroundColor: t.bg }]}>
        <HourlyTimeline
          day={day}
          header={
            <View>
              <ScreenHeader
                title={day === 'today' ? 'Fil' : 'Hier'}
                subtitle={day === 'today' ? longDate(now) : 'La journée d’hier, heure par heure'}
                right={
                  <View style={styles.actions}>
                    <DayPill day={day} onChange={setDay} />
                    <RoundButton
                      icon="tune-variant"
                      label="Filtrer les thèmes"
                      active={filterOpen || hidden.length > 0 || importantOnly}
                      onPress={() => setFilterOpen(!filterOpen)}
                    />
                    <RoundButton
                      icon="magnify"
                      label="Rechercher"
                      onPress={() => {
                        updateSettings({ feedView: 'articles' });
                        setSearchOpen(true);
                      }}
                    />
                  </View>
                }
              >
                {switcher}
              </ScreenHeader>
              {filterOpen ? <ThemeFilter /> : null}
              <View style={styles.gap} />
            </View>
          }
        />
      </View>
    );

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
      <ScreenHeader
        title={searchOpen ? 'Recherche' : 'Fil'}
        subtitle={searchOpen ? undefined : `${longDate(now)}${status ? `  ·  ${status}` : ''}`}
        right={
          <IconButton
            icon={searchOpen ? 'close' : 'magnify'}
            label={searchOpen ? 'Fermer la recherche' : 'Rechercher'}
            onPress={() => {
              tap();
              if (searchOpen) setSearch('');
              setSearchOpen(!searchOpen);
            }}
          />
        }
      >
        {searchOpen ? null : <View style={styles.switcher}>{switcher}</View>}
        {searchOpen ? (
          <View style={[styles.search, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="magnify" size={20} color={t.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              autoFocus
              placeholder="Un mot, un nom… (90 derniers jours)"
              placeholderTextColor={t.textFaint}
              style={[styles.searchInput, { color: t.text, fontSize: t.fs(16) }]}
              returnKeyType="search"
              selectionColor={t.accent}
            />
          </View>
        ) : null}
        <FilterChips value={filter} onChange={setFilter} enabled={enabled} />
      </ScreenHeader>
      </View>

      <FlashList
        ref={listRef}
        // Très grand écran : les articles sur deux colonnes
        key={xwide ? 'cols-2' : 'cols-1'}
        numColumns={xwide ? 2 : 1}
        masonry={xwide}
        optimizeItemArrangement={false}
        data={items}
        keyExtractor={(a) => a.url}
        getItemType={(a, i) => variantFor(a, i)}
        renderItem={({ item, index }) => (
          <ArticleRow article={item} variant={variantFor(item, index)} now={now} onSourcePress={onSourcePress} />
        )}
        extraData={`${now}|${cardStyle}`}
        contentContainerStyle={[styles.listContent, { paddingBottom: 24 + inset }]}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={100}
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={pulling} onRefresh={onRefresh} colors={[t.accent]} progressBackgroundColor={t.surface} />
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator color={t.accent} style={styles.footer} />
          ) : end && items.length > 0 ? (
            <Text style={[styles.endText, { color: t.textFaint }]}>Vous avez tout vu ✓</Text>
          ) : null
        }
      />

      {pendingNew > 0 ? (
        <FadeIn style={[styles.pillWrap, { top: headerH + 8 }]} pointerEvents="box-none">
          <Pressable {...hoverProps} onPress={showNew} style={[styles.pill, { backgroundColor: t.accent }]}>
            <Icon name="arrow-up" size={18} color={t.onAccent} />
            <Text style={[styles.pillText, { color: t.onAccent }]}>
              {pendingNew} nouvel{pendingNew > 1 ? 's' : ''} article{pendingNew > 1 ? 's' : ''}
            </Text>
          </Pressable>
        </FadeIn>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  gap: { height: 10 },
  switcher: { marginBottom: 10 },
  listContent: { paddingTop: 6, paddingBottom: 24 },
  search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginBottom: 10, paddingHorizontal: 14, height: 48, borderRadius: 24, gap: 8 },
  searchInput: { flex: 1, height: 48 },
  footer: { marginVertical: 24 },
  endText: { textAlign: 'center', marginVertical: 24, fontSize: 13.5, fontWeight: '600' },
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 40, borderRadius: 20, elevation: 6 },
  pillText: { fontWeight: '700', fontSize: 14 },
});
