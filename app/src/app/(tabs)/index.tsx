import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { NotificationPrompt, UpdateBanner } from '../../components/Banners';
import { DigestBody, EditionChips } from '../../components/DigestBody';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState, Skeleton } from '../../components/States';
import { useDigest } from '../../lib/digest';
import { syncIfStale } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { checkForUpdate } from '../../lib/updates';
import { useTheme } from '../../theme';

/** Accueil : le digest IA de l'actualité (3 éditions par jour). */
export default function EssentielScreen() {
  const t = useTheme();
  const now = useNow();
  const { data, list, select, loading, error, refresh, hasApi } = useDigest('general');
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    syncIfStale(); // prépare aussi le Fil en arrière-plan
    void checkForUpdate();
  }, []);

  useEffect(() => {
    if (!loading) setPulling(false);
  }, [loading]);

  const body = (() => {
    if (!hasApi)
      return (
        <EmptyState
          icon="server-network"
          title="Le digest a besoin du serveur"
          message="Renseignez l'adresse du serveur Cloudflare dans les réglages pour recevoir le résumé IA du matin, de midi et du soir."
          action={{ label: 'Ouvrir les réglages', onPress: () => router.navigate('/settings') }}
        />
      );
    if (data) return <DigestBody payload={data} now={now} label="L'essentiel" />;
    if (loading) return <Skeleton />;
    if (error) return <EmptyState icon="wifi-off" title="Pas de connexion" message={error} action={{ label: 'Réessayer', onPress: refresh }} />;
    return (
      <EmptyState
        icon="creation-outline"
        title="Premier digest en préparation"
        message="Le résumé est rédigé chaque jour à 7 h, 12 h et 18 h. En attendant, le Fil contient déjà toute l'actualité."
        action={{ label: 'Voir le Fil', onPress: () => router.navigate('/feed') }}
      />
    );
  })();

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={styles.content}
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
      <ScreenHeader title="L'essentiel" subtitle={longDate(now)}>
        <EditionChips list={list} currentId={data?.digest.id} onSelect={select} now={now} />
      </ScreenHeader>
      <UpdateBanner />
      {hasApi ? <NotificationPrompt /> : null}
      <View>{body}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
});
