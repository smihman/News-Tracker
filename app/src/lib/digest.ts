// Digests IA servis par le Worker : « L'essentiel » (general) et « Finance » (finance).
// État partagé par type : L'essentiel, l'encart « En bref » du Fil et Finance réutilisent les mêmes
// données (une seule requête à la fois, pas de rechargement si elles ont moins d'une minute).
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import type { Article } from './db';
import { errorMessage, getJson, HttpError } from './http';
import { apiBase, useSettings } from './settings';
import { createStore, useStore, type Store } from './store';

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
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(date, new Date(now))) return d.edition === 'matin' ? 'Ce matin' : d.edition === 'midi' ? 'Ce midi' : 'Ce soir';
  if (same(date, new Date(now - 86_400_000))) return `Hier ${d.edition}`;
  const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  return `${date.getDate()} ${months[date.getMonth()]} ${d.edition}`;
}

// ---------- État partagé ----------

interface DigestState {
  /** dernière édition publiée (mise en cache sur le téléphone) */
  latest: DigestPayload | null;
  /** édition plus ancienne choisie par l'utilisateur, sinon null */
  viewed: DigestPayload | null;
  list: DigestListItem[];
  loading: boolean;
  error: string | null;
  lastFetch: number;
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

const stores: Record<DigestKind, Store<DigestState>> = {
  general: createStore<DigestState>({ latest: readCache('general'), viewed: null, list: [], loading: false, error: null, lastFetch: 0 }),
  finance: createStore<DigestState>({ latest: readCache('finance'), viewed: null, list: [], loading: false, error: null, lastFetch: 0 }),
};
const inflight = new Map<string, Promise<void>>();

const FRESH_MS = 60_000;

/** Recharge la dernière édition et la liste (dédoublonné ; ignoré si les données sont fraîches sauf `force`). */
export function loadLatest(kind: DigestKind, force = false): Promise<void> {
  const store = stores[kind];
  const api = apiBase();
  if (!api) return Promise.resolve();
  if (!force && Date.now() - store.get().lastFetch < FRESH_MS) return Promise.resolve();
  const key = `${kind}:latest`;
  const existing = inflight.get(key);
  if (existing) return existing;

  const p = (async () => {
    store.set({ loading: true, error: null });
    try {
      const [latest, list] = await Promise.all([
        getJson<DigestPayload>(`${api}/digest?kind=${kind}`).catch((e) => {
          if (e instanceof HttpError && e.status === 404) return null; // aucun digest encore
          throw e;
        }),
        getJson<{ digests: DigestListItem[] }>(`${api}/digests?kind=${kind}&limit=9`),
      ]);
      if (latest) Storage.setItemSync(cacheKey(kind), JSON.stringify(latest));
      store.set((s) => ({ latest: latest ?? s.latest, list: list.digests, lastFetch: Date.now() }));
    } catch (e) {
      store.set({ error: errorMessage(e) });
    } finally {
      store.set({ loading: false });
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

/** Affiche une édition précise (ou revient à la dernière si `id` est la dernière ou null). */
async function selectEdition(kind: DigestKind, id: string | null): Promise<void> {
  const store = stores[kind];
  const api = apiBase();
  if (!id || id === store.get().latest?.digest.id || !api) {
    store.set({ viewed: null });
    return;
  }
  store.set({ loading: true, error: null });
  try {
    const d = await getJson<DigestPayload>(`${api}/digest?kind=${kind}&id=${encodeURIComponent(id)}`);
    store.set({ viewed: d });
  } catch (e) {
    store.set({ error: errorMessage(e) });
  } finally {
    store.set({ loading: false });
  }
}

/** Digest affiché + liste des éditions ; rafraîchi à l'ouverture et au retour dans l'app. */
export function useDigest(kind: DigestKind) {
  const apiUrl = useSettings((s) => s.apiUrl);
  const s = useStore(stores[kind], (x) => x);

  useEffect(() => {
    void loadLatest(kind);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void loadLatest(kind));
    return () => sub.remove();
  }, [kind, apiUrl]);

  const select = useCallback((id: string | null) => void selectEdition(kind, id), [kind]);
  const refresh = useCallback(() => loadLatest(kind, true), [kind]);

  return {
    data: s.viewed ?? s.latest,
    latest: s.latest,
    list: s.list,
    select,
    loading: s.loading,
    error: s.error,
    refresh,
    hasApi: !!apiBase(),
  };
}
