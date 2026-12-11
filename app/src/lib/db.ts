import * as SQLite from 'expo-sqlite';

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

interface Row {
  url: string;
  id: string;
  source: string;
  title: string;
  summary: string | null;
  image: string | null;
  author: string | null;
  published_at: number;
}

const MAX_CACHED = 2500;

export const db = SQLite.openDatabaseSync('kiosque.db');

db.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS articles (
    url TEXT PRIMARY KEY NOT NULL,
    id TEXT NOT NULL,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT,
    image TEXT,
    author TEXT,
    published_at INTEGER NOT NULL,
    added_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles (published_at DESC, url DESC);
  CREATE TABLE IF NOT EXISTS read (url TEXT PRIMARY KEY NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS saved (url TEXT PRIMARY KEY NOT NULL, at INTEGER NOT NULL, article TEXT NOT NULL);
`);

const toArticle = (r: Row): Article => ({
  url: r.url,
  id: r.id,
  source: r.source,
  title: r.title,
  summary: r.summary,
  image: r.image,
  author: r.author,
  publishedAt: r.published_at,
});

/** Insère ou complète (image/résumé arrivés plus tard). Renvoie le nombre de nouveaux articles. */
export async function upsertArticles(list: Article[]): Promise<number> {
  if (!list.length) return 0;
  const now = Date.now();
  const before = (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM articles'))?.n ?? 0;
  await db.withTransactionAsync(async () => {
    for (const a of list) {
      await db.runAsync(
        `INSERT INTO articles (url, id, source, title, summary, image, author, published_at, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET
           id = excluded.id,
           image = COALESCE(articles.image, excluded.image),
           summary = COALESCE(articles.summary, excluded.summary)`,
        [a.url, a.id, a.source, a.title, a.summary, a.image, a.author, a.publishedAt, now],
      );
    }
  });
  const after = (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM articles'))?.n ?? 0;
  return after - before;
}

export interface Query {
  sources: string[];
  search?: string;
  hideRead?: boolean;
  after?: Article; // pagination : articles plus anciens que celui-ci
  limit: number;
}

export async function queryArticles(q: Query): Promise<Article[]> {
  if (!q.sources.length) return [];
  const where = [`source IN (${q.sources.map(() => '?').join(',')})`];
  const params: (string | number)[] = [...q.sources];
  if (q.after) {
    where.push('(published_at < ? OR (published_at = ? AND url < ?))');
    params.push(q.after.publishedAt, q.after.publishedAt, q.after.url);
  }
  if (q.search?.trim()) {
    where.push('(title LIKE ? OR summary LIKE ?)');
    const like = `%${q.search.trim()}%`;
    params.push(like, like);
  }
  if (q.hideRead) where.push('url NOT IN (SELECT url FROM read)');
  const rows = await db.getAllAsync<Row>(
    `SELECT url, id, source, title, summary, image, author, published_at FROM articles
     WHERE ${where.join(' AND ')} ORDER BY published_at DESC, url DESC LIMIT ?`,
    [...params, q.limit],
  );
  return rows.map(toArticle);
}

export async function countArticles(): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM articles'))?.n ?? 0;
}

export async function pruneArticles(): Promise<void> {
  await db.runAsync(
    `DELETE FROM articles WHERE url NOT IN (SELECT url FROM articles ORDER BY published_at DESC LIMIT ?)`,
    [MAX_CACHED],
  );
  await db.runAsync('DELETE FROM read WHERE at < ?', [Date.now() - 120 * 24 * 3600_000]);
}

export async function clearArticles(): Promise<void> {
  await db.runAsync('DELETE FROM articles');
}
