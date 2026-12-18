import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AlertsPrompt, NotificationPrompt, UpdateBanner } from '../../components/Banners';
import { DigestBody } from '../../components/DigestBody';
import { ListenButton, usePlayerInset } from '../../components/Listen';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState, Skeleton } from '../../components/States';
import { tap } from '../../lib/actions';
import { useDigest, type DigestListItem, type DigestPayload, type Edition } from '../../lib/digest';
import type { Track } from '../../lib/speech';
import { syncIfStale } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { checkForUpdate } from '../../lib/updates';
import { hoverProps } from '../../lib/web';
import { useTheme } from '../../theme';

const PERIODS: { edition: Edition; label: string; at: string }[] = [
  { edition: 'matin', label: 'Matin', at: '7 h' },
  { edition: 'midi', label: 'Midi', at: '12 h' },
  { edition: 'soir', label: 'Soir', at: '18 h' },
];

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** « Écouter » : le résumé global, puis chaque sujet (titre, résumé, regards croisés). */
function digestTracks(p: DigestPayload): Track[] {
  const d = p.digest;
  return [
    { label: 'Résumé global', text: [d.headline, d.intro].filter(Boolean).join('. ') },
    ...d.topics.map((tp) => ({
      label: tp.title,
      text: [tp.title, tp.summary, tp.angle ? `Regards croisés : ${tp.angle}` : ''].filter(Boolean).join('. '),
    })),
  ];
}

/** L'essentiel (écran d'accueil) : les « must see » du matin, du midi et du soir, avec un résumé global par période. */
export default function EssentielScreen() {
  const t = useTheme();
  const now = useNow();
  const { data, list, select, loading, error, refresh, hasApi } = useDigest('general');
  const [pulling, setPulling] = useState(false);
  const inset = usePlayerInset();
  const tracks = useMemo(() => (data ? digestTracks(data) : []), [data]);
  const period = PERIODS.find((p) => p.edition === data?.digest.edition);

  useEffect(() => {
    syncIfStale(); // prépare le Fil en arrière-plan
    void checkForUpdate();
  }, []);

  useEffect(() => {
    if (!loading) setPulling(false);
  }, [loading]);

  // Éditions du jour ; avant 7 h, celles de la veille
  const { dayItems, isToday } = useMemo(() => {
    const today = list.filter((d) => sameDay(d.createdAt, now));
    if (today.length) return { dayItems: today, isToday: true };
    const latest = list[0];
    return { dayItems: latest ? list.filter((d) => sameDay(d.createdAt, latest.createdAt)) : [], isToday: false };
  }, [list, now]);

  const byEdition = (e: Edition): DigestListItem | undefined => dayItems.find((d) => d.edition === e);
  const current = data?.digest.edition;

  const body = (() => {
    if (!hasApi)
      return (
        <EmptyState
          icon="server-network"
          title="L'essentiel a besoin du serveur"
          message="Renseignez l'adresse du serveur dans les réglages."
          action={{ label: 'Ouvrir les réglages', onPress: () => router.navigate('/settings') }}
        />
      );
    if (data) return <DigestBody payload={data} now={now} label="Résumé global" topicsTitle="Must see" />;
    if (loading) return <Skeleton />;
    if (error) return <EmptyState icon="wifi-off" title="Pas de connexion" message={error} action={{ label: 'Réessayer', onPress: refresh }} />;
    return <EmptyState icon="creation-outline" title="Premier résumé en préparation" message="Il est rédigé à 7 h, 12 h et 18 h." />;
  })();

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[styles.content, { paddingBottom: 24 + inset }]}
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
    >
      <ScreenHeader title="L'essentiel" subtitle={isToday || !dayItems.length ? longDate(now) : "Éditions d'hier · le résumé du matin arrive à 7 h"}>
        <View style={[styles.segment, { backgroundColor: t.surfaceAlt }]}>
          {PERIODS.map((p) => {
            const item = byEdition(p.edition);
            const active = !!item && current === p.edition && !!data && item.id === data.digest.id;
            return (
              <Pressable {...hoverProps}
                key={p.edition}
                disabled={!item}
                onPress={() => {
                  tap();
                  if (item) select(item.id);
                }}
                style={[styles.segItem, active && { backgroundColor: t.surface, elevation: 2 }]}
              >
                <Text style={[styles.segText, { color: active ? t.text : item ? t.textMuted : t.textFaint }]}>{p.label}</Text>
                <Text style={[styles.segSub, { color: item ? t.textFaint : t.textFaint }]}>{item ? p.at : `à ${p.at}`}</Text>
              </Pressable>
            );
          })}
        </View>
        {data ? (
          <ListenButton
            title={`L'essentiel${period ? ` · ${period.label.toLowerCase()}` : ''}`}
            tracks={tracks}
            style={styles.listen}
          />
        ) : null}
      </ScreenHeader>
      <UpdateBanner />
      {hasApi ? <NotificationPrompt /> : null}
      {hasApi ? <AlertsPrompt /> : null}
      <View>{body}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  segment: { flexDirection: 'row', borderRadius: 16, padding: 4, marginHorizontal: 12, marginTop: 2 },
  segItem: { flex: 1, height: 50, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 15, fontWeight: '800' },
  segSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  listen: { marginHorizontal: 12, marginTop: 12 },
});
