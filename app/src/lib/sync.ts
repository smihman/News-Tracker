// Synchronisation : depuis le Worker Cloudflare si une URL est configurée,
// sinon lecture directe des flux RSS depuis le téléphone (même parseur que le Worker).
import Storage from 'expo-sqlite/kv-store';

import { adaptItems, fetchFeed } from '../../../shared/feed/feed.ts';
import { pruneArticles, upsertArticles, type Article } from './db';
import { apiBase, enabledSourceIds, settingsStore } from './settings';
import { SOURCES, SOURCES_BY_ID } from './sources';
import { createStore } from './store';

export interface SourceStatus {
  ok: boolean;
  error?: string | null;
  /** flux bloqué pour le serveur mais lu directement depuis le téléphone */
  viaPhone?: boolean;
}

interface SyncState {
  syncing: boolean;
  lastSync: number | null;
  lastError: string | null;
  lastAdded: number;
  /** incrémenté à chaque synchro terminée */
  syncId: number;
  sourceStatus: Record<string, SourceStatus>;
  /** dernière synchro faite en lecture directe car le serveur ne répondait pas */
  serverDown: boolean;
}

const LAST_SYNC_KEY = 'lastSync';

export const syncStore = createStore<SyncState>({
  syncing: false,
  lastSync: Number(Storage.getItemSync(LAST_SYNC_KEY)) || null,
  lastError: null,
  lastAdded: 0,
  syncId: 0,
  sourceStatus: {},
  serverDown: false,
});

let running: Promise<void> | null = null;

export function syncNow(): Promise<void> {
  running ??= doSync().finally(() => {
    running = null;
  });
  return running;
}

/** Synchronise si la dernière mise à jour date de plus de `maxAgeMs`. */
export function syncIfStale(maxAgeMs = 5 * 60_000): void {
  const last = syncStore.get().lastSync;
  if (!last || Date.now() - last > maxAgeMs) void syncNow();
}

async function doSync(): Promise<void> {
  syncStore.set({ syncing: true, lastError: null });
  try {
    const s = settingsStore.get();
    const api = apiBase(s);
    const enabled = enabledSourceIds(s);
    let added: number;
    let serverDown = false;
    if (api) {
      try {
        added = await syncFromApi(api, enabled);
      } catch {
        // Serveur Cloudflare injoignable : on lit les flux directement depuis le téléphone
        serverDown = true;
        added = await syncDirect(enabled);
      }
    } else {
      added = await syncDirect(enabled);
    }
    await pruneArticles();
    const now = Date.now();
    Storage.setItemSync(LAST_SYNC_KEY, String(now));
    syncStore.set((st) => ({ syncing: false, serverDown, lastSync: now, lastAdded: added, syncId: st.syncId + 1 }));
  } catch (e) {
    syncStore.set((st) => ({
      syncing: false,
      lastError: e instanceof Error ? e.message : String(e),
      lastAdded: 0,
      syncId: st.syncId + 1,
    }));
  }
}

// ---------- Mode Worker ----------

interface ApiArticle {
  id: string;
  source: string;
  url: string;
  title: string;
  summary: string | null;
  image: string | null;
  author: string | null;
  publishedAt: number;
}

async function getJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Serveur : erreur HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Serveur injoignable (délai dépassé)');
    throw e instanceof Error && e.message.startsWith('Serveur') ? e : new Error('Serveur injoignable');
  } finally {
    clearTimeout(t);
  }
}

const fromApi = (a: ApiArticle): Article => ({
  url: a.url,
  id: a.id,
  source: a.source,
  title: a.title,
  summary: a.summary,
  image: a.image,
  author: a.author,
  publishedAt: a.publishedAt,
});

function sourcesParam(sources: string[]): string {
  return sources.length === SOURCES.length ? '' : `&sources=${encodeURIComponent(sources.join(','))}`;
}

async function syncFromApi(api: string, enabled: string[]): Promise<number> {
  let cursor: string | null = null;
  let total = 0;
  // On remonte jusqu'à rejoindre des articles déjà connus (max 4 pages de 100).
  for (let page = 0; page < 4; page++) {
    const data: { articles: ApiArticle[]; nextCursor: string | null } = await getJson(
      `${api}/articles?limit=100${sourcesParam(enabled)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const added = await upsertArticles(data.articles.map(fromApi));
    total += added;
    if (!data.nextCursor || added < data.articles.length) break;
    cursor = data.nextCursor;
  }
  try {
    const { sources } = await getJson<{ sources: { id: string; status: { ok: boolean; error: string | null } | null }[] }>(
      `${api}/sources`,
    );
    const sourceStatus: Record<string, SourceStatus> = {};
    for (const s of sources) if (s.status) sourceStatus[s.id] = { ok: s.status.ok, error: s.status.error };

    // Secours : les flux que le serveur ne peut pas lire sont lus depuis le téléphone
    const blocked = enabled.filter((id) => sourceStatus[id] && !sourceStatus[id].ok);
    if (blocked.length) {
      const direct = await fetchDirect(blocked);
      total += await upsertArticles(direct.articles);
      for (const id of blocked) if (direct.status[id]?.ok) sourceStatus[id] = { ok: true, viaPhone: true };
    }
    syncStore.set({ sourceStatus });
  } catch {
    /* statut facultatif */
  }
  return total;
}

/** Charge des articles plus anciens depuis le Worker (défilement infini). */
export async function fetchOlder(sources: string[], after: Article): Promise<number> {
  const api = apiBase();
  if (!api || !/^[0-9a-f]{16,}$/.test(after.id)) return 0;
  const data = await getJson<{ articles: ApiArticle[] }>(
    `${api}/articles?limit=60${sourcesParam(sources)}&cursor=${encodeURIComponent(`${after.publishedAt}_${after.id}`)}`,
  );
  return upsertArticles(data.articles.map(fromApi));
}

/** Vérifie qu'une URL de Worker répond. */
export async function testApi(url: string): Promise<string> {
  const base = url.trim().replace(/\/+$/, '');
  const { sources } = await getJson<{ sources: { status: { ok: boolean } | null }[] }>(`${base}/sources`, 10000);
  const ok = sources.filter((s) => s.status?.ok).length;
  return `${ok}/${sources.length} flux opérationnels`;
}

// ---------- Mode direct ----------

async function fetchDirect(enabled: string[]): Promise<{ articles: Article[]; status: Record<string, SourceStatus> }> {
  const now = Date.now();
  const results = await Promise.allSettled(
    enabled.map(async (id) => {
      const src = SOURCES_BY_ID[id];
      const r = await fetchFeed(src.feed, { preferText: true, timeoutMs: 20000 });
      adaptItems(r.items, src);
      return r.items.map<Article>((it) => ({
        url: it.url,
        id: it.url,
        source: id,
        title: it.title,
        summary: it.summary,
        image: it.image,
        author: it.author,
        publishedAt: it.publishedAt && it.publishedAt <= now + 10 * 60_000 ? it.publishedAt : now,
      }));
    }),
  );

  const sourceStatus: Record<string, SourceStatus> = {};
  const all: Article[] = [];
  results.forEach((r, i) => {
    const id = enabled[i];
    if (r.status === 'fulfilled') {
      sourceStatus[id] = { ok: true };
      all.push(...r.value);
    } else {
      sourceStatus[id] = { ok: false, error: r.reason instanceof Error ? r.reason.message : String(r.reason) };
    }
  });
  return { articles: all, status: sourceStatus };
}

async function syncDirect(enabled: string[]): Promise<number> {
  const { articles, status } = await fetchDirect(enabled);
  syncStore.set({ sourceStatus: status });
  if (enabled.length > 0 && articles.length === 0) throw new Error('Pas de connexion ?');
  return upsertArticles(articles);
}

/** Recherche dans tout l'historique du serveur (90 jours) ; les résultats rejoignent le cache local. */
export async function searchRemote(q: string, sources: string[]): Promise<number> {
  const api = apiBase();
  if (!api || q.trim().length < 2) return 0;
  const data = await getJson<{ articles: ApiArticle[] }>(
    `${api}/articles?limit=80&q=${encodeURIComponent(q.trim())}${sourcesParam(sources)}`,
  );
  return upsertArticles(data.articles.map(fromApi));
}
