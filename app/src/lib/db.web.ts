// Site web : cache des articles en mémoire (rechargé depuis le serveur à chaque visite).
// Même interface que db.ts (SQLite sur le téléphone).

export interface Article {
  url: string;
  /** id serveur (mode Worker) ou URL (mode direct) — sert au curseur de pagination */
  id: string;
  source: string;
  title: string;
  summary: string | null;
  image: string | null;
  author: string | null;
  publishedAt: number;
}

export interface Query {
  sources: string[];
  search?: string;
  after?: Article; // pagination : articles plus anciens que celui-ci
  limit: number;
}

const MAX_CACHED = 2500;
const byUrl = new Map<string, Article>();

// Du plus récent au plus ancien (même ordre que la requête SQLite)
const newestFirst = (a: Article, b: Article) => b.publishedAt - a.publishedAt || (a.url < b.url ? 1 : a.url > b.url ? -1 : 0);

export async function upsertArticles(list: Article[]): Promise<number> {
  let added = 0;
  for (const a of list) {
    const cur = byUrl.get(a.url);
    if (cur) byUrl.set(a.url, { ...cur, id: a.id, image: cur.image ?? a.image, summary: cur.summary ?? a.summary });
    else {
      byUrl.set(a.url, a);
      added++;
    }
  }
  return added;
}

export async function queryArticles(q: Query): Promise<Article[]> {
  if (!q.sources.length) return [];
  const sources = new Set(q.sources);
  const needle = q.search?.trim().toLowerCase();
  const after = q.after;
  return [...byUrl.values()]
    .filter(
      (a) =>
        sources.has(a.source) &&
        (!after || a.publishedAt < after.publishedAt || (a.publishedAt === after.publishedAt && a.url < after.url)) &&
        (!needle || a.title.toLowerCase().includes(needle) || !!a.summary?.toLowerCase().includes(needle)),
    )
    .sort(newestFirst)
    .slice(0, q.limit);
}

export async function countArticles(): Promise<number> {
  return byUrl.size;
}

export async function pruneArticles(): Promise<void> {
  if (byUrl.size <= MAX_CACHED) return;
  const keep = [...byUrl.values()].sort(newestFirst).slice(0, MAX_CACHED);
  byUrl.clear();
  for (const a of keep) byUrl.set(a.url, a);
}

export async function clearArticles(): Promise<void> {
  byUrl.clear();
}
