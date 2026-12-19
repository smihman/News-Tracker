import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useEffect, useState, type ReactElement } from 'react';
import { RefreshControl, StyleSheet } from 'react-native';

import { useHourly, type HourlyDay, type HourReport } from '../lib/hourly';
import { useXWide } from '../lib/layout';
import { useTheme } from '../theme';
import { HourCard, PendingCard } from './HourCard';
import { usePlayerInset } from './Listen';
import { EmptyState, Skeleton } from './States';

type Item = { kind: 'pending' } | { kind: 'hour'; report: HourReport };

const keyOf = (it: Item) => (it.kind === 'pending' ? 'pending' : `${it.report.day}-${it.report.hour}`);

/**
 * Fil · « Heure par heure » : la journée dans l'ordre chronologique (synthèse et une ligne par info
 * pour chaque heure, la nuit en un seul rapport) ; en tête, les titres de l'heure en cours, en direct.
 */
export function HourlyTimeline({ day, header }: { day: HourlyDay; header: ReactElement }) {
  const t = useTheme();
  const inset = usePlayerInset();
  // Très grand écran : les heures sur deux colonnes, dans l'ordre (gauche puis droite)
  const xwide = useXWide();
  const { data, loading, error, refresh, hasApi } = useHourly(day);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    if (!loading) setPulling(false);
  }, [loading]);

  const items: Item[] = [];
  if (data?.today && data.pending.length) items.push({ kind: 'pending' });
  // Les heures sans aucune info sont masquées
  for (const r of data?.reports ?? []) if (r.count > 0) items.push({ kind: 'hour', report: r });
  // Seule la dernière heure analysée est dépliée
  const firstHour = items.find((it) => it.kind === 'hour');
  const openKey = firstHour ? keyOf(firstHour) : null;

  const empty = (() => {
    if (!hasApi)
      return (
        <EmptyState
          icon="server-network"
          title="Ce suivi a besoin du serveur"
          message="Renseignez l'adresse du serveur dans les réglages."
          action={{ label: 'Ouvrir les réglages', onPress: () => router.navigate('/settings') }}
        />
      );
    if (loading && !data) return <Skeleton />;
    if (error && !data) return <EmptyState icon="wifi-off" title="Pas de connexion" message={error} action={{ label: 'Réessayer', onPress: refresh }} />;
    return (
      <EmptyState
        icon="clock-outline"
        title="La journée commence"
        message="Les premières infos apparaissent ici au fil de l'eau ; la nuit (1 h → 6 h) est résumée à 6 h 20."
      />
    );
  })();

  return (
    <FlashList
      key={`${day}-${xwide ? 2 : 1}`}
      data={items}
      numColumns={xwide ? 2 : 1}
      masonry={xwide}
      optimizeItemArrangement={false}
      keyExtractor={keyOf}
      getItemType={(it) => it.kind}
      renderItem={({ item }) =>
        item.kind === 'pending' ? (
          <PendingCard items={data?.pending ?? []} since={data?.pendingSince ?? null} />
        ) : (
          <HourCard report={item.report} articles={data?.articles ?? {}} defaultOpen={keyOf(item) === openKey} />
        )
      }
      extraData={data}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      contentContainerStyle={[styles.list, { paddingBottom: 24 + inset }]}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void refresh();
          }}
          colors={[t.accent]}
          progressBackgroundColor={t.surface}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 0 },
});
