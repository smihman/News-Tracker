// Digests IA servis par le Worker : « L'essentiel » (general) et « Finance » (finance).
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Article } from './db';
import { apiBase, useSettings } from './settings';

export type DigestKind = 'general' | 'finance';
export type Edition = 'matin' | 'midi' | 'soir';

export interface DigestArticle {
  id: string;
  url: string;
  title: string;
  source: string;
  image: string | null;
  publishedAt: number;
}

export interface DigestTopic {
  title: string;
  summary: string;
  angle?: string | null;
  impact?: string | null;
  articles: string[];
}

export interface Digest {
  id: string;
  kind: DigestKind;
  edition: Edition;
  createdAt: number;
  headline: string;
  intro: string;
  topics: DigestTopic[];
  briefs: string[];
  watch: string[];
  fx: { date: string; rates: Record<string, number> } | null;
  model: string;
  articleCount: number;
}

export interface DigestPayload {
  digest: Digest;
  articles: Record<string, DigestArticle>;
}

export interface DigestListItem {
  id: string;
  edition: Edition;
  createdAt: number;
  headline: string;
}

export const toArticle = (a: DigestArticle): Article => ({ ...a, summary: null, author: null });

const EDITION_LABEL: Record<Edition, string> = { matin: 'du matin', midi: 'de midi', soir: 'du soir' };

export function editionTitle(d: { edition: Edition; createdAt: number }): string {
  const date = new Date(d.createdAt);
  const h = `${date.getHours()} h ${String(date.getMinutes()).padStart(2, '0')}`;
  return `Édition ${EDITION_LABEL[d.edition]} · ${h}`;
}

/** Libellé court d'une édition : « Ce matin », « Hier soir », « 9 déc. midi ». */
export function editionShort(d: { edition: Edition; createdAt: number }, now = Date.now()): string {
  const date = new Date(d.createdAt);
  const today = new Date(now);
  const yesterday = new Date(now - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(date, today)) return d.edition === 'matin' ? 'Ce matin' : d.edition === 'midi' ? 'Ce midi' : 'Ce soir';
  if (same(date, yesterday)) return `Hier ${d.edition}`;
  const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  return `${date.getDate()} ${months[date.getMonth()]} ${d.edition}`;
}

async function getJson<T>(url: string): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Serveur : erreur HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Serveur injoignable (délai dépassé)');
    throw e instanceof Error && e.message.startsWith('Serveur') ? e : new Error('Serveur injoignable');
  } finally {
    clearTimeout(t);
  }
}

const cacheKey = (kind: DigestKind) => `digest.${kind}.v1`;

function readCache(kind: DigestKind): DigestPayload | null {
  try {
    const raw = Storage.getItemSync(cacheKey(kind));
    return raw ? (JSON.parse(raw) as DigestPayload) : null;
  } catch {
    return null;
  }
}

/** Digest le plus récent (ou une édition précise), avec cache hors connexion. */
export function useDigest(kind: DigestKind) {
  const apiUrl = useSettings((s) => s.apiUrl);
  const [data, setData] = useState<DigestPayload | null>(() => readCache(kind));
  const [list, setList] = useState<DigestListItem[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetch = useRef(0);

  const load = useCallback(
    async (id: string | null = selected) => {
      const api = apiBase();
      if (!api) return;
      setLoading(true);
      setError(null);
      try {
        const [d, l] = await Promise.all([
          getJson<DigestPayload>(`${api}/digest?kind=${kind}${id ? `&id=${encodeURIComponent(id)}` : ''}`),
          getJson<{ digests: DigestListItem[] }>(`${api}/digests?kind=${kind}&limit=9`),
        ]);
        if (d) {
          setData(d);
          if (!id) Storage.setItemSync(cacheKey(kind), JSON.stringify(d));
        }
        if (l) setList(l.digests);
        lastFetch.current = Date.now();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [kind, selected],
  );

  useEffect(() => {
    void load(null);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && Date.now() - lastFetch.current > 10 * 60_000) void load(null);
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, apiUrl]);

  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      void load(id);
    },
    [load],
  );

  return { data, list, selected, select, loading, error, refresh: () => load(selected), hasApi: !!apiBase() };
}
