import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { NotificationPrompt, UpdateBanner } from '../../components/Banners';
import { HourCard, PendingCard } from '../../components/HourCard';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState, Skeleton } from '../../components/States';
import { tap } from '../../lib/actions';
import { useHourly, type HourlyDay, type HourReport } from '../../lib/hourly';
import { syncIfStale } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { checkForUpdate } from '../../lib/updates';
import { useTheme } from '../../theme';

type Item = { kind: 'pending' } | { kind: 'hour'; report: HourReport };

/** Aujourd'hui : toute l'actualité de la journée, heure par heure et par thème ; repart à zéro à minuit. */
export default function TodayScreen() {
  const t = useTheme();
  const now = useNow();
  const [day, setDay] = useState<HourlyDay>('today');
  const { data, loading, error, refresh, hasApi } = useHourly(day);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    syncIfStale(); // prépare aussi le Fil
    void checkForUpdate();
  }, []);

  useEffect(() => {
    if (!loading) setPulling(false);
  }, [loading]);

  const items: Item[] = [];
  if (data?.today && data.pending.length) items.push({ kind: 'pending' });
  // Les heures sans aucune info (la nuit) sont masquées
  for (const r of data?.reports ?? []) if (r.count > 0) items.push({ kind: 'hour', report: r });
  // Seule la dernière heure analysée est dépliée ; les précédentes restent repliées (synthèse + thèmes)
  const firstHour = items.find((it) => it.kind === 'hour');
  const openKey = firstHour?.kind === 'hour' ? `${firstHour.report.day}-${firstHour.report.hour}` : null;

  const subtitle = data
    ? `${day === 'today' ? longDate(now) : 'Hier'} · ${data.total} info${data.total > 1 ? 's' : ''}${day === 'today' ? ' depuis minuit' : ''}`
    : longDate(now);

  const header = (
    <View>
      <ScreenHeader title={day === 'today' ? "Aujourd'hui" : 'Hier'} subtitle={subtitle}>
        <View style={[styles.switch, { backgroundColor: t.surfaceAlt }]}>
          {(['today', 'hier'] as HourlyDay[]).map((d) => (
            <Pressable
              key={d}
              onPress={() => {
                tap();
                setDay(d);
              }}
              style={[styles.switchItem, day === d && { backgroundColor: t.surface, elevation: 2 }]}
            >
              <Text style={[styles.switchText, { color: day === d ? t.text : t.textMuted }]}>{d === 'today' ? "Aujourd'hui" : 'Hier'}</Text>
            </Pressable>
          ))}
        </View>
      </ScreenHeader>
      <UpdateBanner />
      {hasApi ? <NotificationPrompt /> : null}
    </View>
  );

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
        message="Les premières infos de la nuit apparaissent ici au fil de l'eau, puis sont classées par thème chaque heure."
      />
    );
  })();

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <FlashList
        data={items}
        keyExtractor={(it) => (it.kind === 'pending' ? 'pending' : `${it.report.day}-${it.report.hour}`)}
        getItemType={(it) => it.kind}
        renderItem={({ item }) =>
          item.kind === 'pending' ? (
            <PendingCard items={data?.pending ?? []} since={data?.pendingSince ?? null} />
          ) : (
            <HourCard
              report={item.report}
              articles={data?.articles ?? {}}
              defaultOpen={`${item.report.day}-${item.report.hour}` === openKey}
            />
          )
        }
        extraData={data}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.list}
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingBottom: 24 },
  switch: { flexDirection: 'row', borderRadius: 14, padding: 4, marginHorizontal: 12, marginTop: 2 },
  switchItem: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  switchText: { fontSize: 14, fontWeight: '700' },
});
