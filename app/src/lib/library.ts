// État « lu » et « à lire » : persistés en SQLite, gardés en mémoire pour un rendu instantané.
import { db, type Article } from './db';
import { createStore, useStore } from './store';

interface LibraryState {
  read: Set<string>;
  saved: Map<string, { at: number; article: Article }>;
}

function loadInitial(): LibraryState {
  const read = new Set(db.getAllSync<{ url: string }>('SELECT url FROM read').map((r) => r.url));
  const saved = new Map<string, { at: number; article: Article }>();
  for (const r of db.getAllSync<{ url: string; at: number; article: string }>('SELECT url, at, article FROM saved')) {
    try {
      saved.set(r.url, { at: r.at, article: JSON.parse(r.article) as Article });
    } catch {
      /* ligne corrompue ignorée */
    }
  }
  return { read, saved };
}

export const libraryStore = createStore<LibraryState>(loadInitial());

export const useIsRead = (url: string) => useStore(libraryStore, (s) => s.read.has(url));
export const useIsSaved = (url: string) => useStore(libraryStore, (s) => s.saved.has(url));
export const useSavedMap = () => useStore(libraryStore, (s) => s.saved);
export const useSavedCount = () => useStore(libraryStore, (s) => s.saved.size);

export function setRead(url: string, read: boolean) {
  const cur = libraryStore.get().read;
  if (cur.has(url) === read) return;
  const next = new Set(cur);
  if (read) {
    next.add(url);
    db.runAsync('INSERT OR REPLACE INTO read (url, at) VALUES (?, ?)', [url, Date.now()]);
  } else {
    next.delete(url);
    db.runAsync('DELETE FROM read WHERE url = ?', [url]);
  }
  libraryStore.set({ read: next });
}

export function toggleRead(url: string) {
  setRead(url, !libraryStore.get().read.has(url));
}

export function setSaved(article: Article, saved: boolean) {
  const cur = libraryStore.get().saved;
  if (cur.has(article.url) === saved) return;
  const next = new Map(cur);
  if (saved) {
    const at = Date.now();
    next.set(article.url, { at, article });
    db.runAsync('INSERT OR REPLACE INTO saved (url, at, article) VALUES (?, ?, ?)', [article.url, at, JSON.stringify(article)]);
  } else {
    next.delete(article.url);
    db.runAsync('DELETE FROM saved WHERE url = ?', [article.url]);
  }
  libraryStore.set({ saved: next });
}

export function toggleSaved(article: Article) {
  setSaved(article, !libraryStore.get().saved.has(article.url));
}

export async function markAllRead() {
  const now = Date.now();
  await db.runAsync('INSERT OR IGNORE INTO read (url, at) SELECT url, ? FROM articles', [now]);
  const read = new Set(db.getAllSync<{ url: string }>('SELECT url FROM read').map((r) => r.url));
  libraryStore.set({ read });
}
