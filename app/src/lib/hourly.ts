// Onglet « Aujourd'hui » : rapports heure par heure servis par le Worker (/hourly).
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Article } from './db';
import { errorMessage, getJson } from './http';
import { apiBase, useSettings } from './settings';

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
}

export type HourlyDay = 'today' | 'hier';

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

/** Rapports du jour (ou de la veille), rafraîchis à l'ouverture, au retour dans l'app et toutes les 5 min. */
export function useHourly(which: HourlyDay) {
  const apiUrl = useSettings((s) => s.apiUrl);
  const [data, setData] = useState<HourlyPayload | null>(() => readCache(which));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    const api = apiBase();
    if (!api || busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const payload = await getJson<HourlyPayload>(`${api}/hourly${which === 'hier' ? '?day=hier' : ''}`, 20000);
      setData(payload);
      Storage.setItemSync(cacheKey(which), JSON.stringify(payload));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [which]);

  useEffect(() => {
    setData(readCache(which));
    void refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refresh());
    // Toutes les 5 min, seulement quand l'app est à l'écran (la veille ne change plus : pas de rafraîchissement)
    const id = setInterval(() => which === 'today' && AppState.currentState === 'active' && void refresh(), 5 * 60_000);
    return () => {
      sub.remove();
      clearInterval(id);
    };
  }, [which, apiUrl, refresh]);

  return { data, loading, error, refresh, hasApi: !!apiBase() };
}
