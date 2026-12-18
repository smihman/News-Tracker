// Rapports heure par heure servis par le Worker (/hourly).
import { useCallback, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';

import { buildStories, type Story, type StoryMeta } from '../../../shared/stories.ts';
import type { Article } from './db';
import { errorMessage, getJson } from './http';
import { Storage } from './kv';
import { apiBase, useSettings } from './settings';
import { createStore, useStore } from './store';

export { hourLabel, isMajor, type Story, type StoryUpdate } from '../../../shared/stories.ts';

export interface HourArticle {
  id: string;
  url: string;
  title: string;
  source: string;
  image: string | null;
  publishedAt: number;
}

/** Une phrase par événement, avec les articles qu'elle couvre. */
export interface HourBreve {
  text: string;
  articles: string[];
  /** info importante ; false = secondaire (repliée). Absent : rapport d'avant le tri, tout est affiché. */
  top?: boolean;
  /** sujet du jour (vue « Sujets ») */
  s?: string;
}

export interface HourTheme {
  key: string;
  label: string;
  /** ancien format (rapports antérieurs aux brèves) */
  summary: string;
  articles: string[];
  breves?: HourBreve[];
}

export interface HourReport {
  day: string;
  hour: number;
  /** rapport de nuit : fin de la période (1 h → 6 h) */
  endHour?: number;
  generatedAt: number;
  headline: string;
  count: number;
  themes: HourTheme[];
  model: string | null;
}

export interface HourlyPayload {
  day: string;
  today: boolean;
  total: number;
  reports: HourReport[];
  articles: Record<string, HourArticle>;
  pending: HourArticle[];
  pendingSince: number | null;
  /** titre et thème de chaque sujet du jour (absent sur un ancien serveur) */
  stories?: Record<string, StoryMeta>;
}

export type HourlyDay = 'today' | 'hier';

/** Thèmes des rapports horaires, dans l'ordre d'affichage. */
export const THEME_LABELS: [string, string][] = [
  ['politique', 'Politique'],
  ['international', 'International'],
  ['economie', 'Économie'],
  ['societe', 'Société'],
  ['environnement', 'Environnement'],
  ['sciences', 'Sciences & tech'],
  ['culture', 'Culture & sport'],
  ['autre', 'Autres'],
];

export const THEME_COLORS: Record<string, string> = {
  politique: '#6366F1',
  international: '#0EA5E9',
  economie: '#C9922E',
  societe: '#E0524A',
  environnement: '#16A34A',
  sciences: '#8B5CF6',
  culture: '#EC4899',
  autre: '#8C8C98',
};

export const hourArticle = (a: HourArticle): Article => ({ ...a, summary: null, author: null });

const cacheKey = (d: HourlyDay) => `hourly.${d}.v1`;

function readCache(d: HourlyDay): HourlyPayload | null {
  try {
    const raw = Storage.getItemSync(cacheKey(d));
    return raw ? (JSON.parse(raw) as HourlyPayload) : null;
  } catch {
    return null;
  }
}

/** État partagé (L'essentiel, Fil heure par heure, compteur de l'onglet) : données et chargement de chaque journée. */
interface DayState {
  data: HourlyPayload | null;
  loading: boolean;
  error: string | null;
  fetchedAt: number;
}
const initial = (d: HourlyDay): DayState => ({ data: readCache(d), loading: false, error: null, fetchedAt: 0 });
export const hourlyStore = createStore<Record<HourlyDay, DayState>>({ today: initial('today'), hier: initial('hier') });

const setDay = (d: HourlyDay, patch: Partial<DayState>) => hourlyStore.set((s) => ({ [d]: { ...s[d], ...patch } }));
const busy: Record<HourlyDay, boolean> = { today: false, hier: false };

/** Recharge une journée (sans `force` : pas plus d'une fois par minute). */
export async function refreshHourly(which: HourlyDay, force = false): Promise<void> {
  const api = apiBase();
  if (!api || busy[which]) return;
  if (!force && Date.now() - hourlyStore.get()[which].fetchedAt < 60_000) return;
  busy[which] = true;
  setDay(which, { loading: true, error: null });
  try {
    const payload = await getJson<HourlyPayload>(`${api}/hourly${which === 'hier' ? '?day=hier' : ''}`, 20000);
    setDay(which, { data: payload, fetchedAt: Date.now() });
    Storage.setItemSync(cacheKey(which), JSON.stringify(payload));
  } catch (e) {
    setDay(which, { error: errorMessage(e) });
  } finally {
    busy[which] = false;
    setDay(which, { loading: false });
  }
}

/** Rapports du jour (ou de la veille), rafraîchis à l'ouverture, au retour dans l'app et toutes les 5 min. */
export function useHourly(which: HourlyDay) {
  const apiUrl = useSettings((s) => s.apiUrl);
  const st = useStore(hourlyStore, (s) => s[which]);

  useEffect(() => {
    void refreshHourly(which);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refreshHourly(which));
    // Toutes les 5 min, seulement quand l'app est à l'écran (la veille ne change plus : pas de rafraîchissement)
    const id = setInterval(() => which === 'today' && AppState.currentState === 'active' && void refreshHourly(which, true), 5 * 60_000);
    return () => {
      sub.remove();
      clearInterval(id);
    };
  }, [which, apiUrl]);

  const refresh = useCallback(() => refreshHourly(which, true), [which]);
  return { data: st.data, loading: st.loading, error: st.error, refresh, hasApi: !!apiBase() };
}

/** Sujets de la journée (vue « Sujets »), triés par importance puis par nombre de médias. */
export function useStories(data: HourlyPayload | null): Story[] {
  return useMemo(
    () => (data?.stories ? buildStories(data.reports, data.stories, (id) => data.articles[id]?.source) : []),
    [data],
  );
}
