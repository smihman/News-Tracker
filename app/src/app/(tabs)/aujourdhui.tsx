import { FlashList, type ViewToken } from '@shopify/flash-list';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { HourCard, PendingCard } from '../../components/HourCard';
import { Icon } from '../../components/Icon';
import { ListenButton, usePlayerInset } from '../../components/Listen';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Segmented } from '../../components/Segmented';
import { EmptyState, Skeleton } from '../../components/States';
import { BriefList, StoryCard, storyLines, titleInLines } from '../../components/StoryCard';
import { ThemeFilter } from '../../components/ThemeFilter';
import { tap } from '../../lib/actions';
import { isMajor, useHourly, useStories, type HourlyDay, type HourReport, type Story } from '../../lib/hourly';
import { firstVisit, isFresh, markSeen, seenSnapshot } from '../../lib/seen';
import { updateSettings, useSettings, type TodayView } from '../../lib/settings';
import type { Track } from '../../lib/speech';
import { syncIfStale } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { hoverProps } from '../../lib/web';
import { useTheme } from '../../theme';

type Item =
  | { kind: 'catchup'; count: number; briefs: number; first: boolean }
  | { kind: 'story'; story: Story; fresh: boolean; seenAt: number }
  | { kind: 'uptodate' }
  | { kind: 'section'; title: string }
  | { kind: 'pending' }
  | { kind: 'briefs'; id: string; title: string; hint?: string; stories: Story[]; initial: number; minor?: boolean }
  | { kind: 'nostories' }
  | { kind: 'unsorted'; hours: number[] }
  | { kind: 'hour'; report: HourReport };

const keyOf = (it: Item): string => {
  switch (it.kind) {
    case 'story':
      return `s-${it.story.id}`;
    case 'hour':
      return `h-${it.report.day}-${it.report.hour}`;
    case 'section':
      return `t-${it.title}`;
    case 'briefs':
      return `b-${it.id}`;
    default:
      return it.kind;
  }
};

const NONE: Record<string, number> = {};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Ce qui est lu : le titre du sujet puis les infos affichées sur sa carte. */
function storyTrack(s: Story, seenAt: number, fresh: boolean): Track {
  const lines = storyLines(s, seenAt, fresh);
  const texts = lines.map((u) => u.text);
  return { label: s.title, text: (titleInLines(s, lines) ? texts : [s.title, ...texts]).join('. ').replace(/\.\./g, '.') };
}

/**
 * Aujourd'hui : l'actualité de la journée, par sujets (ce qui est nouveau depuis la dernière visite
 * en premier) ou heure par heure ; repart à zéro à minuit.
 */
export default function TodayScreen() {
  const t = useTheme();
  const now = useNow();
  const [day, setDay] = useState<HourlyDay>('today');
  const view = useSettings((s) => s.todayView);
  const hidden = useSettings((s) => s.hiddenThemes);
  const importantOnly = useSettings((s) => s.importantOnly);
  const { data, loading, error, refresh, hasApi } = useHourly(day);
  const allStories = useStories(data);
  const [pulling, setPulling] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const inset = usePlayerInset();
  const isToday = day === 'today' && !!data?.today;
  const dayKey = data?.day ?? '';

  useEffect(() => {
    syncIfStale(); // prépare aussi le Fil
  }, []);

  useEffect(() => {
    if (!loading) setPulling(false);
  }, [loading]);

  // Ce qui était déjà vu à l'arrivée sur l'écran : l'affichage reste stable pendant la lecture
  const [snap, setSnap] = useState({ day: '', seen: {} as Record<string, number>, first: true });
  const takeSnapshot = useCallback(() => {
    if (dayKey) setSnap({ day: dayKey, seen: seenSnapshot(dayKey), first: firstVisit(dayKey) });
  }, [dayKey]);
  useEffect(takeSnapshot, [takeSnapshot]);
  // Écran affiché (onglet actif, app au premier plan) : seuls les sujets réellement vus sont notés
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      takeSnapshot();
      return () => {
        focused.current = false;
      };
    }, [takeSnapshot]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && focused.current && takeSnapshot());
    return () => sub.remove();
  }, [takeSnapshot]);
  const seen = snap.day === dayKey ? snap.seen : NONE;
  const first = snap.day === dayKey ? snap.first : true;

  const stories = useMemo(() => allStories.filter((s) => !hidden.includes(s.theme)), [allStories, hidden]);
  // Grands sujets (cartes), autres infos importantes (une ligne chacune), sujets secondaires (repliés)
  const g = useMemo(() => {
    const major = stories.filter(isMajor);
    const briefs = stories.filter((s) => s.top && !isMajor(s));
    const fresh = (l: Story[]) => (isToday ? l.filter((s) => isFresh(s, seen)) : []);
    const old = (l: Story[]) => (isToday ? l.filter((s) => !isFresh(s, seen)) : l);
    return {
      major,
      minor: importantOnly ? [] : stories.filter((s) => !s.top),
      freshMajor: fresh(major),
      freshBriefs: fresh(briefs),
      oldMajor: old(major),
      oldBriefs: old(briefs),
    };
  }, [stories, importantOnly, isToday, seen]);
  const anyFresh = g.freshMajor.length + g.freshBriefs.length > 0;

  const freshTracks = useMemo(() => g.freshMajor.map((s) => storyTrack(s, seen[s.id] ?? 0, true)), [g, seen]);
  const topTracks = useMemo(() => g.major.slice(0, 12).map((s) => storyTrack(s, 0, false)), [g]);

  const items: Item[] = [];
  if (view === 'sujets' && stories.length) {
    const importantTitle = (n: number) => plural(n, 'autre info importante', 'autres infos importantes');
    const importantHint = 'Reprises par un seul média pour l’instant';
    if (anyFresh) {
      items.push({ kind: 'catchup', count: g.freshMajor.length, briefs: g.freshBriefs.length, first });
      for (const s of g.freshMajor) items.push({ kind: 'story', story: s, fresh: true, seenAt: seen[s.id] ?? 0 });
      if (g.freshBriefs.length)
        items.push({ kind: 'briefs', id: 'new', title: importantTitle(g.freshBriefs.length), hint: importantHint, stories: g.freshBriefs, initial: 8 });
    }
    if (isToday) items.push({ kind: 'uptodate' });
    if (isToday && data?.pending.length) items.push({ kind: 'pending' });
    if (isToday && g.oldMajor.length + g.oldBriefs.length)
      items.push({ kind: 'section', title: anyFresh ? "Déjà vus aujourd'hui" : 'Les sujets du jour' });
    for (const s of g.oldMajor) items.push({ kind: 'story', story: s, fresh: false, seenAt: seen[s.id] ?? 0 });
    if (g.oldBriefs.length)
      items.push({ kind: 'briefs', id: 'old', title: importantTitle(g.oldBriefs.length), hint: importantHint, stories: g.oldBriefs, initial: isToday ? 3 : 8 });
    if (g.minor.length)
      items.push({
        kind: 'briefs',
        id: 'minor',
        title: plural(g.minor.length, 'sujet secondaire', 'sujets secondaires'),
        hint: 'Faits locaux, portraits, opinions, sport…',
        stories: g.minor,
        initial: 0,
        minor: true,
      });
    // Heures analysées pas encore rangées par sujet (quelques minutes, ou journée d'avant la vue Sujets) : rien n'est perdu
    const unsorted = (data?.reports ?? []).filter((r) => r.count > 0 && !r.themes.some((th) => th.breves?.some((b) => b.s)));
    if (unsorted.length) items.push({ kind: 'unsorted', hours: unsorted.map((r) => r.hour).sort((a, b) => a - b) });
  } else {
    if (view === 'sujets' && data?.reports.some((r) => r.count > 0)) items.push({ kind: 'nostories' });
    if (data?.today && data.pending.length) items.push({ kind: 'pending' });
    // Les heures sans aucune info (la nuit) sont masquées
    for (const r of data?.reports ?? []) if (r.count > 0) items.push({ kind: 'hour', report: r });
  }
  // Heure par heure : seule la dernière heure analysée est dépliée
  const firstHour = items.find((it) => it.kind === 'hour');
  const openKey = firstHour ? keyOf(firstHour) : null;

  // Un sujet resté au moins une seconde à l'écran est noté vu (le compteur de l'onglet baisse)
  const markRef = useRef<(list: Item[]) => void>(() => {});
  markRef.current = (list) => {
    if (!isToday || !dayKey || !focused.current || AppState.currentState !== 'active') return;
    markSeen(
      dayKey,
      list.flatMap((it) => (it.kind === 'story' ? [it.story] : it.kind === 'briefs' && !it.minor ? it.stories : [])),
    );
  };
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Item>[] }) =>
    markRef.current(viewableItems.map((v) => v.item)),
  ).current;

  const markAll = () => {
    tap();
    if (dayKey) markSeen(dayKey, [...g.freshMajor, ...g.freshBriefs]);
    takeSnapshot();
  };

  const filtered = hidden.length > 0 || importantOnly;
  const subtitle = data
    ? `${day === 'today' ? longDate(now) : 'Hier'} · ${
        view === 'sujets' && stories.length ? plural(g.major.length, 'grand sujet', 'grands sujets') : plural(data.total, 'info', 'infos')
      }`
    : longDate(now);

  const header = (
    <View>
      <ScreenHeader
        title={day === 'today' ? "Aujourd'hui" : 'Hier'}
        subtitle={subtitle}
        right={
          <View style={styles.actions}>
            <Pressable
              {...hoverProps}
              onPress={() => {
                tap();
                setDay(day === 'today' ? 'hier' : 'today');
              }}
              accessibilityRole="button"
              style={[styles.pill, { backgroundColor: t.surfaceAlt }]}
            >
              <Icon name={day === 'today' ? 'history' : 'clock-time-four-outline'} size={17} color={t.text} />
              <Text style={[styles.pillText, { color: t.text }]}>{day === 'today' ? 'Hier' : "Aujourd'hui"}</Text>
            </Pressable>
            <Pressable
              {...hoverProps}
              onPress={() => {
                tap();
                setFilterOpen(!filterOpen);
              }}
              accessibilityRole="button"
              accessibilityLabel="Filtrer les thèmes"
              accessibilityState={{ expanded: filterOpen }}
              style={[styles.round, { backgroundColor: filtered || filterOpen ? t.accentSoft : t.surfaceAlt }]}
            >
              <Icon name="tune-variant" size={21} color={filtered || filterOpen ? t.accent : t.text} />
            </Pressable>
          </View>
        }
      >
        <Segmented<TodayView>
          items={[
            { key: 'sujets', label: 'Sujets' },
            { key: 'heures', label: 'Heure par heure' },
          ]}
          value={view}
          onChange={(v) => updateSettings({ todayView: v })}
        />
      </ScreenHeader>
      {filterOpen ? <ThemeFilter /> : null}
      <View style={styles.gap} />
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
        message="Les premières infos de la nuit apparaissent ici au fil de l'eau, puis sont classées par sujet chaque heure."
      />
    );
  })();

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.kind) {
      case 'catchup':
        return (
          <View style={[styles.banner, { backgroundColor: t.accentSoft }]}>
            <Text style={[styles.bannerTitle, { color: t.text, fontSize: t.fs(17) }]}>
              {item.first ? 'Les sujets du jour' : 'Depuis votre dernière visite'}
            </Text>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>
              {[
                item.count
                  ? item.first
                    ? plural(item.count, 'grand sujet', 'grands sujets')
                    : plural(item.count, 'grand sujet nouveau ou mis à jour', 'grands sujets nouveaux ou mis à jour')
                  : '',
                item.briefs ? plural(item.briefs, 'autre info importante en bref', 'autres infos importantes en bref') : '',
              ]
                .filter(Boolean)
                .join(', puis ')}
              {item.first ? '. Ils sont notés « vus » à mesure que vous les parcourez.' : '.'}
            </Text>
            <View style={styles.bannerActions}>
              <ListenButton title="Depuis votre dernière visite" tracks={freshTracks} onSoft />
              <Pressable {...hoverProps} onPress={markAll} hitSlop={8} accessibilityRole="button" style={styles.markAll}>
                <Text style={[styles.markAllText, { color: t.accent }]}>Tout marquer comme vu</Text>
              </Pressable>
            </View>
          </View>
        );
      case 'story':
        return <StoryCard story={item.story} articles={data?.articles ?? {}} seenAt={item.seenAt} fresh={item.fresh} />;
      case 'uptodate':
        return (
          <View style={[styles.uptodate, { borderColor: t.border }]}>
            <View style={styles.uptodateHead}>
              <Icon name="check-circle" size={22} color={t.success} />
              <Text style={[styles.uptodateTitle, { color: t.text }]}>Vous êtes à jour</Text>
            </View>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>
              {anyFresh
                ? 'Les nouveaux sujets s’afficheront en haut de cette page.'
                : 'Rien de nouveau depuis votre dernière visite. Les nouveaux sujets s’afficheront ici.'}
            </Text>
            {!anyFresh ? <ListenButton title="Les sujets du jour" tracks={topTracks} style={styles.listenGap} /> : null}
          </View>
        );
      case 'section':
        return <Text style={[styles.section, { color: t.textMuted }]}>{item.title.toUpperCase()}</Text>;
      case 'pending':
        return <PendingCard items={data?.pending ?? []} since={data?.pendingSince ?? null} />;
      case 'briefs':
        return (
          <BriefList
            title={item.title}
            hint={item.hint}
            stories={item.stories}
            articles={data?.articles ?? {}}
            initial={item.initial}
            minor={item.minor}
          />
        );
      case 'nostories':
        return (
          <View style={[styles.uptodate, { borderColor: t.border }]}>
            <Text style={[styles.uptodateTitle, { color: t.text }]}>Sujets en préparation</Text>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>
              Les infos sont regroupées par sujet quelques minutes après chaque heure.
            </Text>
            <Pressable {...hoverProps} onPress={() => updateSettings({ todayView: 'heures' })} hitSlop={8} style={styles.markAll}>
              <Text style={[styles.markAllText, { color: t.accent }]}>Voir heure par heure</Text>
            </Pressable>
          </View>
        );
      case 'unsorted':
        return (
          <Pressable {...hoverProps} onPress={() => updateSettings({ todayView: 'heures' })} style={[styles.uptodate, { borderColor: t.border }]}>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>
              {item.hours.length > 3
                ? `${item.hours.length} heures (${item.hours[0]} h → ${item.hours[item.hours.length - 1]} h) ne sont pas classées par sujet.`
                : `${item.hours.map((h) => `${h} h`).join(', ')} : pas encore classé${item.hours.length > 1 ? 'es' : ''} par sujet.`}
            </Text>
            <Text style={[styles.markAllText, { color: t.accent }]}>Voir heure par heure</Text>
          </Pressable>
        );
      case 'hour':
        return <HourCard report={item.report} articles={data?.articles ?? {}} defaultOpen={keyOf(item) === openKey} />;
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      <FlashList
        key={`${view}-${day}`}
        data={items}
        keyExtractor={keyOf}
        getItemType={(it) => it.kind}
        renderItem={renderItem}
        extraData={[data, seen, freshTracks, topTracks]}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: 24 + inset }}
        viewabilityConfig={{ itemVisiblePercentThreshold: 50, minimumViewTime: 1000 }}
        onViewableItemsChanged={onViewable}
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
  gap: { height: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20 },
  pillText: { fontSize: 14, fontWeight: '700' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  banner: { marginHorizontal: 12, marginBottom: 10, borderRadius: 22, padding: 16, gap: 6 },
  bannerTitle: { fontWeight: '900', letterSpacing: -0.2 },
  bannerText: { fontSize: 13.5, lineHeight: 19 },
  bannerActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginTop: 6 },
  markAll: { paddingVertical: 6 },
  markAllText: { fontSize: 14, fontWeight: '800' },
  uptodate: { marginHorizontal: 12, marginTop: 4, marginBottom: 12, borderRadius: 22, padding: 16, gap: 6, borderWidth: 1, borderStyle: 'dashed' },
  uptodateHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uptodateTitle: { fontSize: 16, fontWeight: '800' },
  listenGap: { marginTop: 6 },
  section: { fontSize: 12.5, fontWeight: '800', letterSpacing: 0.8, marginHorizontal: 24, marginTop: 6, marginBottom: 8 },
});
