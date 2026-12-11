// « Mes actions » : analyse IA des valeurs suivies, servie par le Worker (/tickers/brief),
// mise en cache sur le téléphone, et alertes quand une action a une actualité importante.
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { notifyNow } from './notifications';
import { apiBase, settingsStore, useSettings } from './settings';

export type Importance = 'haute' | 'moyenne' | 'faible' | 'aucune';

export interface TickerArticle {
  url: string;
  title: string;
  summary: string | null;
  source: string;
  sourceName: string;
  image: string | null;
  publishedAt: number;
}

export interface TickerItem {
  symbol: string;
  name: string;
  summary: string;
  impact: string | null;
  importance: Importance;
  articles: TickerArticle[];
}

export interface TickerBrief {
  generatedAt: number;
  model: string | null;
  overview: string;
  tickers: TickerItem[];
  cached?: boolean;
  stale?: boolean;
}

export const IMPORTANCE_ORDER: Record<Importance, number> = { haute: 0, moyenne: 1, faible: 2, aucune: 3 };
export const IMPORTANCE_LABEL: Record<Importance, string> = {
  haute: 'Important',
  moyenne: 'À suivre',
  faible: 'Calme',
  aucune: 'Rien de neuf',
};

/** Suggestions (valeurs américaines courantes) pour ajouter une action en un geste. */
export const SUGGESTIONS = [
  { symbol: 'NVDA', name: 'Nvidia' },
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'MSFT', name: 'Microsoft' },
  { symbol: 'AMZN', name: 'Amazon' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'AVGO', name: 'Broadcom' },
  { symbol: 'NFLX', name: 'Netflix' },
  { symbol: 'SPY', name: 'S&P 500' },
  { symbol: 'QQQ', name: 'Nasdaq' },
];

export function cleanSymbol(s: string): string {
  return s
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9.\-^=]/g, '')
    .slice(0, 12);
}

const param = (list: { symbol: string; name: string }[]) =>
  list.map((t) => `${t.symbol}:${t.name.replace(/[,:]/g, ' ').trim()}`).join(',');

const CACHE_KEY = 'tickers.brief.v1';
const SEEN_KEY = 'tickers.alerted.v1';

function readCache(p: string): TickerBrief | null {
  try {
    const raw = Storage.getItemSync(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { param: string; brief: TickerBrief };
    return c.param === p ? c.brief : null;
  } catch {
    return null;
  }
}

export async function fetchTickerBrief(): Promise<TickerBrief | null> {
  const api = apiBase();
  const list = settingsStore.get().tickers;
  if (!api || !list.length) return null;
  const p = param(list);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000); // une analyse IA peut prendre ~15 s
  try {
    const res = await fetch(`${api}/tickers/brief?t=${encodeURIComponent(p)}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Serveur : erreur HTTP ${res.status}`);
    const brief = (await res.json()) as TickerBrief;
    Storage.setItemSync(CACHE_KEY, JSON.stringify({ param: p, brief }));
    return brief;
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Analyse trop longue, réessayez dans un instant');
    throw e instanceof Error ? e : new Error(String(e));
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Alertes ----------

const alertKey = (t: TickerItem) => `${t.symbol}|${t.articles[0]?.url ?? t.summary.slice(0, 60)}`;

function seenSet(): Set<string> {
  try {
    return new Set(JSON.parse(Storage.getItemSync(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

function saveSeen(s: Set<string>) {
  Storage.setItemSync(SEEN_KEY, JSON.stringify([...s].slice(-80)));
}

/** Marque comme « déjà signalées » les actus importantes affichées à l'écran (pas de notification en double). */
export function markSeen(brief: TickerBrief) {
  const s = seenSet();
  for (const t of brief.tickers) if (t.importance === 'haute') s.add(alertKey(t));
  saveSeen(s);
}

/** Tâche d'arrière-plan : récupère l'analyse et notifie les actus importantes encore non signalées. */
export async function checkTickerAlerts(): Promise<number> {
  const st = settingsStore.get();
  if (!st.tickerAlerts || !st.tickers.length) return 0;
  const brief = await fetchTickerBrief();
  if (!brief) return 0;
  const seen = seenSet();
  let sent = 0;
  for (const t of brief.tickers) {
    if (t.importance !== 'haute') continue;
    const k = alertKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    const body = t.summary.length > 180 ? `${t.summary.slice(0, 177).replace(/\s+\S*$/, '')}…` : t.summary;
    await notifyNow(`${t.symbol}${t.name ? ` · ${t.name}` : ''} : actu importante`, body, '/finance');
    sent++;
  }
  saveSeen(seen);
  return sent;
}

// ---------- Hook écran ----------

export function useTickerBrief() {
  const tickers = useSettings((s) => s.tickers);
  const apiUrl = useSettings((s) => s.apiUrl);
  const p = param(tickers);
  const [brief, setBrief] = useState<TickerBrief | null>(() => readCache(p));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!tickers.length || !apiBase()) {
      setBrief(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const b = await fetchTickerBrief();
      setBrief(b);
      if (b) markSeen(b);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);

  useEffect(() => {
    setBrief(readCache(p));
    void refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refresh());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, apiUrl]);

  return { brief, loading, error, refresh, count: tickers.length };
}
