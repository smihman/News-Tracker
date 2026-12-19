import { FlashList, type ViewToken } from '@shopify/flash-list';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { AlertsPrompt, NotificationPrompt, UpdateBanner } from '../../components/Banners';
import { DigestHero } from '../../components/DigestBody';
import { RoundButton } from '../../components/HeaderButtons';
import { PendingCard } from '../../components/HourCard';
import { Icon } from '../../components/Icon';
import { ListenButton, usePlayerInset } from '../../components/Listen';
import { ASIDE, COL_GAP, CONTENT_MAX, useXWide } from '../../lib/layout';
import { ScreenHeader } from '../../components/ScreenHeader';
import { EmptyState, Skeleton } from '../../components/States';
import { StoryCard, storyLines, StoryRow, titleInLines } from '../../components/StoryCard';
import { ThemeFilter } from '../../components/ThemeFilter';
import { TopicCard } from '../../components/TopicCard';
import { tap } from '../../lib/actions';
import { useDigest, type DigestListItem, type Edition } from '../../lib/digest';
import { EDITION_HOURS, editionBlocks, groupByTheme, inWindow, type Block } from '../../lib/essentiel';
import { hourlyStore, isMajor, refreshHourly, THEME_COLORS, useHourly, useStories, type Story } from '../../lib/hourly';
import { editionsStore, firstVisit, isFresh, markEditionOpened, markSeen, seenSnapshot } from '../../lib/seen';
import { useSettings } from '../../lib/settings';
import type { Track } from '../../lib/speech';
import { useStore } from '../../lib/store';
import { syncIfStale } from '../../lib/sync';
import { longDate, useNow } from '../../lib/time';
import { checkForUpdate } from '../../lib/updates';
import { hoverProps } from '../../lib/web';
import { useTheme } from '../../theme';

const EDITIONS: { edition: Edition; label: string; at: string }[] = [
  { edition: 'matin', label: 'Matin', at: '7 h' },
  { edition: 'midi', label: 'Midi', at: '12 h' },
  { edition: 'soir', label: 'Soir', at: '18 h' },
];
type PeriodKey = Edition | 'live';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const NONE: Record<string, number> = {};
/** Lignes affichées d'emblée par thème (les plus reprises) ; le reste se déplie d'un toucher, compte visible. */
const ROW_LIMIT = 5;

type Item =
  | { kind: 'hero' }
  | { kind: 'loading' }
  | { kind: 'catchup'; count: number; first: boolean }
  | { kind: 'section'; id: string; title: string; hint?: string }
  | { kind: 'block'; block: Block; fresh: boolean; seenAt: number }
  | { kind: 'watch' }
  | { kind: 'card'; story: Story; fresh: boolean; seenAt: number }
  | { kind: 'pending' }
  | { kind: 'theme'; key: string; label: string; count: number }
  | { kind: 'row'; story: Story; fresh: boolean; last: boolean }
  | { kind: 'more'; key: string; open: boolean; rest: number; restFresh: number }
  | { kind: 'note'; id: string; text: string }
  | { kind: 'footer'; text: string };

const keyOf = (it: Item): string => {
  switch (it.kind) {
    case 'section':
    case 'note':
      return `${it.kind}-${it.id}`;
    case 'block':
      return `b-${it.block.index}`;
    case 'card':
      return `c-${it.story.id}`;
    case 'row':
      return `r-${it.story.id}`;
    case 'theme':
      return `t-${it.key}`;
    case 'more':
      return `m-${it.key}`;
    default:
      return it.kind;
  }
};

/** Ce qui est lu pour un sujet : son titre puis ses infos clés. */
function storyTrack(s: Story, seenAt = 0, fresh = false): Track {
  const lines = storyLines(s, seenAt, fresh);
  const texts = lines.map((u) => u.text);
  return { label: s.title, text: (titleInLines(s, lines) ? texts : [s.title, ...texts]).join('. ').replace(/\.\./g, '.') };
}

/**
 * L'essentiel (accueil) : les sujets du jour par période. Chaque édition (7 h, 12 h, 18 h) présente
 * ses sujets en blocs (résumé, qui en parle, regards croisés) qui se complètent des nouveautés parues
 * ensuite ; « En cours » montre tout ce qui est arrivé depuis la dernière édition. Sous les blocs,
 * tous les autres sujets de la période, une ligne chacun, par thème : rien n'est masqué.
 */
export default function EssentielScreen() {
  const t = useTheme();
  const now = useNow();
  const inset = usePlayerInset();
  const xwide = useXWide();
  const digest = useDigest('general');
  const today = useHourly('today');
  const hierData = useStore(hourlyStore, (s) => s.hier.data);
  const opened = useStore(editionsStore, (s) => s.ids);
  const hidden = useSettings((s) => s.hiddenThemes);
  const importantOnly = useSettings((s) => s.importantOnly);
  const [filterOpen, setFilterOpen] = useState(false);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    syncIfStale(); // prépare le Fil en arrière-plan
    void checkForUpdate();
  }, []);

  useEffect(() => {
    if (!digest.loading && !today.loading) setPulling(false);
  }, [digest.loading, today.loading]);

  // Éditions du jour ; avant la première, celles de la veille
  const todayKey = ymd(now);
  const { dayItems, editionsToday } = useMemo(() => {
    const mine = digest.list.filter((d) => ymd(d.createdAt) === todayKey);
    if (mine.length) return { dayItems: mine, editionsToday: true };
    const latest = digest.list[0];
    return { dayItems: latest ? digest.list.filter((d) => ymd(d.createdAt) === ymd(latest.createdAt)) : [], editionsToday: false };
  }, [digest.list, todayKey]);
  const byEdition = (e: Edition): DigestListItem | undefined => dayItems.find((d) => d.edition === e);
  const latestItem = [...EDITIONS].reverse().map((e) => byEdition(e.edition)).find(Boolean);
  const liveFrom = editionsToday && latestItem ? EDITION_HOURS[latestItem.edition][1] : 0;

  // Période affichée : la dernière édition tant qu'elle n'a pas été ouverte, sinon « En cours »
  const [period, setPeriod] = useState<PeriodKey | null>(null);
  const [openThemes, setOpenThemes] = useState<string[]>([]);
  const autoPeriod: PeriodKey = latestItem && !opened.includes(latestItem.id) ? latestItem.edition : 'live';
  const current: PeriodKey = period && (period === 'live' || byEdition(period)) ? period : autoPeriod;
  const item = current === 'live' ? undefined : byEdition(current);

  useEffect(() => {
    if (item) digest.select(item.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- select est stable
  }, [item?.id]);
  const payload = item && digest.data?.digest.id === item.id ? digest.data : null;
  useEffect(() => {
    if (payload) markEditionOpened(payload.digest.id);
  }, [payload]);

  // Sujets de la journée de la période (la veille pour les éditions d'hier)
  const editionDay = item ? ymd(item.createdAt) : todayKey;
  const dayData = today.data && today.data.day === editionDay ? today.data : hierData?.day === editionDay ? hierData : null;
  useEffect(() => {
    if (item && today.data && today.data.day !== editionDay) void refreshHourly('hier');
  }, [item, today.data, editionDay]);
  const allStories = useStories(dayData);
  const todayStories = useStories(today.data?.today ? today.data : null);
  const articles = dayData?.articles ?? {};

  // Ce qui était déjà vu à l'arrivée : l'affichage reste stable pendant la lecture
  const seenDay = today.data?.today ? today.data.day : '';
  const [snap, setSnap] = useState({ day: '', seen: {} as Record<string, number>, first: true });
  const takeSnapshot = useCallback(() => {
    if (seenDay) setSnap({ day: seenDay, seen: seenSnapshot(seenDay), first: firstVisit(seenDay) });
  }, [seenDay]);
  useEffect(takeSnapshot, [takeSnapshot]);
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
  const seen = snap.day === seenDay ? snap.seen : NONE;
  const fresh = useCallback((s: Story) => editionDay === seenDay && isFresh(s, seen), [editionDay, seenDay, seen]);

  // Grands sujets nouveaux ou mis à jour depuis la dernière visite (toute la journée)
  const freshMajors = useMemo(
    () => todayStories.filter((s) => isMajor(s) && !hidden.includes(s.theme) && isFresh(s, seen)),
    [todayStories, hidden, seen],
  );
  const freshIn = (a: number, b: number) => freshMajors.some((s) => inWindow(s, a, b));

  // ---------- Contenu de la période ----------
  const visible = useMemo(() => allStories.filter((s) => !hidden.includes(s.theme)), [allStories, hidden]);
  const blocks = useMemo(() => (payload ? editionBlocks(payload, allStories) : []), [payload, allStories]);
  const [winA, winB] = current === 'live' ? [liveFrom, 24] : EDITION_HOURS[current];
  const liveMajors = useMemo(
    () =>
      current === 'live'
        ? visible
            .filter((s) => isMajor(s) && inWindow(s, winA, winB))
            .sort((a, b) => Number(fresh(b)) - Number(fresh(a)) || b.sources - a.sources)
        : [],
    [current, visible, winA, winB, fresh],
  );
  const others = useMemo(() => {
    const linked = new Set(blocks.map((b) => b.story?.id).filter(Boolean));
    const majors = new Set(liveMajors.map((s) => s.id));
    return visible.filter((s) => inWindow(s, winA, winB) && !linked.has(s.id) && !majors.has(s.id) && (!importantOnly || s.top));
  }, [visible, blocks, liveMajors, winA, winB, importantOnly]);
  const groups = useMemo(() => groupByTheme(others), [others]);

  const items: Item[] = [];
  if (freshMajors.length) items.push({ kind: 'catchup', count: freshMajors.length, first: snap.first });
  if (current === 'live') {
    if (liveMajors.length) {
      items.push({
        kind: 'section',
        id: 'live',
        title: liveFrom ? `Grands sujets depuis ${liveFrom} h` : "Grands sujets aujourd'hui",
        hint: 'Repris par plusieurs médias ou suivis sur plusieurs heures',
      });
      for (const s of liveMajors) items.push({ kind: 'card', story: s, fresh: fresh(s), seenAt: seen[s.id] ?? 0 });
    }
    // Dernière heure, pas encore résumée : après les grands sujets pour ne rien rater sans noyer l'essentiel
    if (today.data?.pending.length) items.push({ kind: 'pending' });
  } else if (payload) {
    items.push({ kind: 'hero' });
    items.push({ kind: 'section', id: 'blocks', title: `Les ${blocks.length} sujets de l'édition`, hint: 'Résumés, qui en parle, regards croisés' });
    for (const b of blocks) items.push({ kind: 'block', block: b, fresh: !!b.story && fresh(b.story), seenAt: b.story ? (seen[b.story.id] ?? 0) : 0 });
    if (payload.digest.watch.length) items.push({ kind: 'watch' });
  } else if (item) items.push({ kind: 'loading' });

  if (groups.length) {
    const n = others.length;
    items.push({
      kind: 'section',
      id: 'others',
      title: `${current === 'live' ? 'Toutes les autres infos' : 'Les autres sujets de la période'} · ${n}`,
      hint: `${winA === 0 ? 'Depuis minuit' : `De ${winA} h`}${winB < 24 ? ` à ${winB} h` : " jusqu'à maintenant"}, par thème · toucher pour le détail`,
    });
    for (const g of groups) {
      items.push({ kind: 'theme', key: g.key, label: g.label, count: g.stories.length });
      const openKey = `${current}:${g.key}`;
      const foldable = g.stories.length > ROW_LIMIT + 2;
      const open = !foldable || openThemes.includes(openKey);
      const shown = open ? g.stories : g.stories.slice(0, ROW_LIMIT);
      shown.forEach((s, i) => items.push({ kind: 'row', story: s, fresh: fresh(s), last: !foldable && i === shown.length - 1 }));
      if (foldable) {
        const rest = g.stories.slice(ROW_LIMIT);
        items.push({ kind: 'more', key: openKey, open, rest: rest.length, restFresh: rest.filter(fresh).length });
      }
    }
  }
  if (current === 'live' && !liveMajors.length && !groups.length && dayData)
    items.push({
      kind: 'note',
      id: 'quiet',
      text: liveFrom
        ? `Rien de nouveau depuis l'édition de ${liveFrom} h pour l'instant : les infos arrivent ici au fil des heures.`
        : 'Les premières infos de la journée arrivent ici au fil des heures.',
    });
  if (items.length) items.push({ kind: 'footer', text: current === 'live' ? 'live' : 'edition' });

  // ---------- Lecture à voix haute ----------
  const periodTracks = useMemo<Track[]>(() => {
    // En cours : les sujets nouveaux d'abord, en ne lisant que ce qui a changé depuis la dernière visite
    if (current === 'live')
      return [...liveMajors]
        .sort((a, b) => Number(fresh(b)) - Number(fresh(a)))
        .slice(0, 12)
        .map((s) => storyTrack(s, seen[s.id] ?? 0, fresh(s)));
    if (!payload) return [];
    const d = payload.digest;
    return [
      { label: 'Résumé global', text: [d.headline, d.intro].filter(Boolean).join('. ') },
      ...blocks.map((b) => ({
        label: b.topic.title,
        text: [b.topic.title, b.topic.summary, b.topic.angle ? `Regards croisés : ${b.topic.angle}` : '', ...b.after.slice(0, 2).map((u) => u.text)]
          .filter(Boolean)
          .join('. '),
      })),
    ];
  }, [current, liveMajors, payload, blocks, seen, fresh]);

  // ---------- Vu / pas vu ----------
  const markRef = useRef<(list: Item[]) => void>(() => {});
  markRef.current = (list) => {
    if (!seenDay || editionDay !== seenDay || !focused.current || AppState.currentState !== 'active') return;
    markSeen(
      seenDay,
      list.flatMap((it) => (it.kind === 'card' || it.kind === 'row' ? [it.story] : it.kind === 'block' && it.block.story ? [it.block.story] : [])),
    );
  };
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Item>[] }) =>
    markRef.current(viewableItems.map((v) => v.item)),
  ).current;
  const markAll = () => {
    tap();
    if (seenDay) markSeen(seenDay, freshMajors);
    takeSnapshot();
  };

  // ---------- Rendu ----------
  const periodLabel = current === 'live' ? (liveFrom ? `Depuis ${liveFrom} h` : "Aujourd'hui") : EDITIONS.find((e) => e.edition === current)?.label;
  const tabs = (
    <View style={[styles.segment, { backgroundColor: t.surfaceAlt }]} accessibilityRole="tablist">
      {[
        ...EDITIONS.map((e) => {
          const it = byEdition(e.edition);
          const [a, b] = EDITION_HOURS[e.edition];
          return {
            key: e.edition as PeriodKey,
            label: e.label,
            sub: it ? (editionsToday ? e.at : 'hier') : `à ${e.at}`,
            enabled: !!it,
            dot: !!it && (!opened.includes(it.id) || (editionsToday && freshIn(a, b))),
          };
        }),
        { key: 'live' as PeriodKey, label: 'En cours', sub: liveFrom ? `depuis ${liveFrom} h` : 'depuis 0 h', enabled: true, dot: freshIn(liveFrom, 24) },
      ].map((p) => {
        const active = p.key === current;
        return (
          <Pressable
            {...hoverProps}
            key={p.key}
            disabled={!p.enabled}
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: !p.enabled }}
            onPress={() => {
              tap();
              setPeriod(p.key);
            }}
            style={[styles.segItem, active && { backgroundColor: t.surface, elevation: 2 }]}
          >
            <View style={styles.segRow}>
              <Text style={[styles.segText, { color: active ? t.text : p.enabled ? t.textMuted : t.textFaint }]}>{p.label}</Text>
              {p.dot ? <View style={[styles.segDot, { backgroundColor: t.accent }]} /> : null}
            </View>
            <Text style={[styles.segSub, { color: t.textFaint }]}>{p.sub}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  const header = (
    <View>
      <ScreenHeader
        title="L'essentiel"
        subtitle={editionsToday || !dayItems.length ? longDate(now) : "Éditions d'hier · la première du jour arrive à 7 h"}
        right={
          <View style={styles.actions}>
            <RoundButton
              icon="tune-variant"
              label="Filtrer les thèmes"
              active={filterOpen || hidden.length > 0 || importantOnly}
              onPress={() => setFilterOpen(!filterOpen)}
            />
          </View>
        }
      >
        {tabs}
        {periodTracks.length ? (
          <ListenButton title={`L'essentiel · ${periodLabel?.toLowerCase() ?? ''}`} tracks={periodTracks} style={styles.listen} />
        ) : null}
      </ScreenHeader>
      {filterOpen ? <ThemeFilter /> : null}
      <UpdateBanner />
      {digest.hasApi ? <NotificationPrompt /> : null}
      {digest.hasApi ? <AlertsPrompt /> : null}
      <View style={styles.gap} />
    </View>
  );

  const empty = (() => {
    if (!digest.hasApi)
      return (
        <EmptyState
          icon="server-network"
          title="L'essentiel a besoin du serveur"
          message="Renseignez l'adresse du serveur dans les réglages."
          action={{ label: 'Ouvrir les réglages', onPress: () => router.navigate('/settings') }}
        />
      );
    if ((digest.loading || today.loading) && !today.data) return <Skeleton />;
    if (digest.error && !today.data)
      return <EmptyState icon="wifi-off" title="Pas de connexion" message={digest.error} action={{ label: 'Réessayer', onPress: digest.refresh }} />;
    return <EmptyState icon="creation-outline" title="La journée commence" message="Les sujets du jour apparaissent ici au fil des heures." />;
  })();

  const renderItem = ({ item: it }: { item: Item }) => {
    switch (it.kind) {
      case 'hero':
        return payload ? <DigestHero payload={payload} label="Résumé global" /> : null;
      case 'loading':
        return <Skeleton />;
      case 'catchup':
        return (
          <View style={[styles.banner, { backgroundColor: t.accentSoft }]}>
            <Text style={[styles.bannerTitle, { color: t.text, fontSize: t.fs(16.5) }]}>
              {it.first ? 'Les grands sujets du jour' : 'Depuis votre dernière visite'}
            </Text>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>
              {it.first
                ? `${plural(it.count, 'grand sujet', 'grands sujets')} à découvrir ; ils sont notés « vus » quand vous les parcourez. Un point bleu signale les périodes concernées.`
                : `${plural(it.count, 'grand sujet nouveau ou mis à jour', 'grands sujets nouveaux ou mis à jour')}. Un point bleu signale les périodes concernées.`}
            </Text>
            <View style={styles.bannerActions}>
              <Pressable {...hoverProps} onPress={markAll} hitSlop={8} accessibilityRole="button" style={styles.markAll}>
                <Text style={[styles.markAllText, { color: t.accent }]}>Tout marquer comme vu</Text>
              </Pressable>
            </View>
          </View>
        );
      case 'section':
        return (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: t.textMuted }]}>{it.title.toUpperCase()}</Text>
            {it.hint ? <Text style={[styles.sectionHint, { color: t.textFaint }]}>{it.hint}</Text> : null}
          </View>
        );
      case 'block':
        return payload ? (
          <TopicCard
            index={it.block.index}
            topic={it.block.topic}
            articles={payload.articles}
            showSpectrum
            now={now}
            badge={it.fresh ? (it.seenAt ? 'Mis à jour' : 'Nouveau') : null}
            after={it.block.after}
            hourArticles={articles}
          />
        ) : null;
      case 'watch':
        return payload ? (
          <View style={[styles.box, { backgroundColor: t.surface }]}>
            <Text style={[styles.boxTitle, { color: t.text }]}>À surveiller</Text>
            {payload.digest.watch.map((w, i) => (
              <View key={i} style={styles.watch}>
                <Icon name="eye-outline" size={17} color="#C9922E" style={styles.watchIcon} />
                <Text style={[styles.watchText, { color: t.text, fontSize: t.fs(14.5), lineHeight: t.fs(21) }]}>{w}</Text>
              </View>
            ))}
          </View>
        ) : null;
      case 'card':
        return <StoryCard story={it.story} articles={articles} seenAt={it.seenAt} fresh={it.fresh} />;
      case 'pending':
        return <PendingCard items={today.data?.pending ?? []} since={today.data?.pendingSince ?? null} />;
      case 'theme':
        return (
          <View style={[styles.themeHead, { backgroundColor: t.surface }]}>
            <View style={[styles.themeBar, { backgroundColor: THEME_COLORS[it.key] ?? THEME_COLORS.autre }]} />
            <Text style={[styles.themeLabel, { color: THEME_COLORS[it.key] ?? THEME_COLORS.autre }]}>{it.label.toUpperCase()}</Text>
            <Text style={[styles.themeCount, { color: t.textFaint }]}>{it.count}</Text>
          </View>
        );
      case 'row':
        return <StoryRow story={it.story} articles={articles} fresh={it.fresh} last={it.last} />;
      case 'more':
        return (
          <Pressable
            {...hoverProps}
            accessibilityRole="button"
            accessibilityState={{ expanded: it.open }}
            onPress={() => {
              tap();
              setOpenThemes((l) => (l.includes(it.key) ? l.filter((k) => k !== it.key) : [...l, it.key]));
            }}
            style={[styles.more, { backgroundColor: t.surface, borderTopColor: t.border }]}
          >
            <Text style={[styles.moreText, { color: t.accent }]}>
              {it.open ? 'Réduire' : `Voir ${plural(it.rest, 'autre sujet', 'autres sujets')}`}
              {!it.open && it.restFresh ? <Text style={{ color: t.textMuted }}>{` · dont ${it.restFresh} nouveau${it.restFresh > 1 ? 'x' : ''}`}</Text> : null}
            </Text>
            <Icon name={it.open ? 'chevron-up' : 'chevron-down'} size={16} color={t.accent} />
          </Pressable>
        );
      case 'note':
        return (
          <View style={[styles.note, { borderColor: t.border }]}>
            <Text style={[styles.bannerText, { color: t.textMuted }]}>{it.text}</Text>
          </View>
        );
      case 'footer':
        return (
          <View style={styles.footer}>
            <Icon name="creation-outline" size={15} color={t.textFaint} />
            <Text style={[styles.footerText, { color: t.textFaint }]}>
              {it.text === 'edition'
                ? `Édition rédigée par une IA à partir de ${payload?.digest.articleCount ?? 0} articles ; sujets regroupés automatiquement chaque heure. Vérifiez les informations importantes dans les articles sources.`
                : 'Sujets regroupés automatiquement chaque heure par une IA. Vérifiez les informations importantes dans les articles sources.'}
            </Text>
          </View>
        );
    }
  };

  // Très grand écran : les autres sujets de la période dans une colonne à droite, visibles d'un coup d'œil
  const inAside = (it: Item) => it.kind === 'theme' || it.kind === 'row' || it.kind === 'more' || (it.kind === 'section' && it.id === 'others');
  const aside = xwide ? items.filter(inAside) : [];
  const main = aside.length ? items.filter((it) => !inAside(it)) : items;

  return (
    <View style={[styles.screen, { backgroundColor: t.bg }, xwide && styles.columns]}>
      <View style={[styles.screen, xwide && styles.mainCol]}>
      <FlashList
        key={current}
        data={main}
        keyExtractor={keyOf}
        getItemType={(it) => it.kind}
        renderItem={renderItem}
        extraData={[payload, dayData, seen, now]}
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
              void digest.refresh();
              void refreshHourly('today', true);
            }}
            colors={[t.accent]}
            progressBackgroundColor={t.surface}
          />
        }
      />
      </View>
      {xwide ? (
        <View style={[styles.asideCol, { borderLeftColor: t.border }]}>
          {aside.length ? (
            <FlashList
              key={`aside-${current}`}
              data={aside}
              keyExtractor={keyOf}
              getItemType={(it) => it.kind}
              renderItem={renderItem}
              extraData={[dayData, seen, now]}
              contentContainerStyle={{ paddingTop: 12, paddingBottom: 24 + inset }}
              viewabilityConfig={{ itemVisiblePercentThreshold: 50, minimumViewTime: 1000 }}
              onViewableItemsChanged={onViewable}
            />
          ) : (
            <View style={styles.asideEmpty}>
              {renderItem({
                item: { kind: 'section', id: 'others', title: 'Les autres sujets de la période', hint: "Rien d'autre pour l'instant : ils s'ajoutent ici au fil des heures." },
              })}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  columns: { flexDirection: 'row', gap: COL_GAP },
  mainCol: { flex: 1, maxWidth: CONTENT_MAX },
  asideCol: { width: ASIDE, borderLeftWidth: StyleSheet.hairlineWidth },
  asideEmpty: { paddingTop: 12 },
  gap: { height: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  segment: { flexDirection: 'row', borderRadius: 16, padding: 4, marginHorizontal: 12, marginTop: 2 },
  segItem: { flex: 1, height: 50, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  segRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  segText: { fontSize: 14.5, fontWeight: '800' },
  segDot: { width: 7, height: 7, borderRadius: 4 },
  segSub: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  listen: { marginHorizontal: 12, marginTop: 12 },
  banner: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 6 },
  bannerTitle: { fontWeight: '900', letterSpacing: -0.2 },
  bannerText: { fontSize: 13.5, lineHeight: 19 },
  bannerActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginTop: 6 },
  markAll: { paddingVertical: 6 },
  markAllText: { fontSize: 14, fontWeight: '800' },
  section: { marginHorizontal: 24, marginTop: 6, marginBottom: 8, gap: 2 },
  sectionTitle: { fontSize: 12.5, fontWeight: '800', letterSpacing: 0.8 },
  sectionHint: { fontSize: 12.5 },
  box: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 10 },
  boxTitle: { fontSize: 17, fontWeight: '800' },
  watch: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  watchIcon: { marginTop: 2 },
  watchText: { flex: 1 },
  themeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 4,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  themeBar: { width: 4, height: 14, borderRadius: 2 },
  themeLabel: { flex: 1, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8 },
  themeCount: { fontSize: 12.5, fontWeight: '700' },
  more: {
    marginHorizontal: 12,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  moreText: { fontSize: 13.5, fontWeight: '700' },
  note: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, borderWidth: 1, borderStyle: 'dashed' },
  footer: { flexDirection: 'row', gap: 6, marginHorizontal: 20, marginTop: 4, marginBottom: 20 },
  footerText: { flex: 1, fontSize: 12, lineHeight: 17 },
});
