import { adaptItems, articleId, fetchFeed, fetchOgImage, FeedError } from '../../shared/feed/feed.ts';
import { runAlerts, type AlertEnv } from './alerts.ts';
import { dueEdition, runDigests } from './digest.ts';
import { runHourly } from './hourly.ts';
import { runPoints, runStories } from './stories.ts';
import { SOURCES, type Source } from './sources.ts';

export interface Env extends AlertEnv {
  BATCH_SIZE?: string;
  REFRESH_MINUTES?: string;
  RETENTION_DAYS?: string;
  IMAGE_ENRICH_LIMIT?: string;
  ADMIN_TOKEN?: string;
}

interface StatusRow {
  source_id: string;
  last_fetch: number | null;
  etag: string | null;
  last_modified: string | null;
  consecutive_errors: number;
}

export interface RefreshOutcome {
  source: string;
  ok: boolean;
  status: number;
  items: number;
  inserted: number;
  notModified?: boolean;
  error?: string;
}

const MIN = 60_000;
const FUTURE_TOLERANCE = 10 * MIN;

function num(v: string | undefined, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
}

/** Délai avant la prochaine tentative : normal si OK, back-off exponentiel (max 6 h) en cas d'erreurs. */
function nextDue(row: StatusRow | undefined, refreshMin: number): number {
  if (!row?.last_fetch) return 0;
  const errs = row.consecutive_errors ?? 0;
  const delay = errs === 0 ? refreshMin * MIN : Math.min(refreshMin * MIN * 2 ** (errs - 1), 360 * MIN);
  return row.last_fetch + delay;
}

export async function refreshSource(env: Env, src: Source, now: number, row?: StatusRow): Promise<RefreshOutcome> {
  try {
    const r = await fetchFeed(src.feed, { etag: row?.etag, lastModified: row?.last_modified });
    adaptItems(r.items, src);
    if (!r.notModified && r.items.length === 0) throw new FeedError('Flux vide (accès filtré ?)', r.status);
    let inserted = 0;
    if (!r.notModified && r.items.length > 0) {
      const stmt = env.DB.prepare(
        `INSERT OR IGNORE INTO articles (id, source_id, url, title, summary, image, author, published_at, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const bound = await Promise.all(
        r.items.map(async (it) => {
          const pub = it.publishedAt && it.publishedAt <= now + FUTURE_TOLERANCE ? it.publishedAt : now;
          return stmt.bind(await articleId(it.url), src.id, it.url, it.title, it.summary, it.image, it.author, pub, now);
        }),
      );
      const results = await env.DB.batch(bound);
      inserted = results.reduce((n, x) => n + (x.meta?.changes ?? 0), 0);
    }
    await env.DB.prepare(
      `INSERT INTO feed_status (source_id, last_fetch, last_ok, last_status, last_error, etag, last_modified, item_count, new_count, consecutive_errors)
       VALUES (?1, ?2, ?2, ?3, NULL, ?4, ?5, ?6, ?7, 0)
       ON CONFLICT(source_id) DO UPDATE SET
         last_fetch = ?2, last_ok = ?2, last_status = ?3, last_error = NULL,
         etag = COALESCE(?4, feed_status.etag), last_modified = COALESCE(?5, feed_status.last_modified),
         item_count = CASE WHEN ?8 THEN feed_status.item_count ELSE ?6 END,
         new_count = ?7, consecutive_errors = 0`,
    )
      .bind(src.id, now, r.status, r.etag, r.lastModified, r.items.length, inserted, r.notModified ? 1 : 0)
      .run();
    return { source: src.id, ok: true, status: r.status, items: r.items.length, inserted, notModified: r.notModified };
  } catch (e) {
    const status = e instanceof FeedError ? e.status : 0;
    const error = e instanceof Error ? e.message : String(e);
    await env.DB.prepare(
      `INSERT INTO feed_status (source_id, last_fetch, last_status, last_error, consecutive_errors)
       VALUES (?1, ?2, ?3, ?4, 1)
       ON CONFLICT(source_id) DO UPDATE SET
         last_fetch = ?2, last_status = ?3, last_error = ?4,
         consecutive_errors = feed_status.consecutive_errors + 1`,
    )
      .bind(src.id, now, status, error.slice(0, 500))
      .run();
    return { source: src.id, ok: false, status, items: 0, inserted: 0, error };
  }
}

async function statusRows(env: Env): Promise<Map<string, StatusRow>> {
  const { results } = await env.DB.prepare(
    'SELECT source_id, last_fetch, etag, last_modified, consecutive_errors FROM feed_status',
  ).all<StatusRow>();
  return new Map(results.map((r) => [r.source_id, r]));
}

/** Rafraîchit un lot de sources (celles dont l'échéance est passée, les plus anciennes d'abord). */
export async function runScheduled(env: Env, now: number): Promise<RefreshOutcome[]> {
  // Aux heures d'édition (7 h, 12 h, 18 h à Paris), ce passage est consacré aux digests IA
  const edition = dueEdition(now, env.DIGEST_TIMES);
  if (edition) {
    for (const line of await runDigests(env, now, edition)) console.log('[digest] ' + line);
    return [];
  }

  const batch = num(env.BATCH_SIZE, 5);
  const refreshMin = num(env.REFRESH_MINUTES, 15);
  const rows = await statusRows(env);

  const due = SOURCES.map((s) => ({ s, row: rows.get(s.id), at: nextDue(rows.get(s.id), refreshMin) }))
    .filter((x) => x.at <= now)
    .sort((a, b) => a.at - b.at)
    .slice(0, batch);

  const outcomes = await Promise.all(due.map(({ s, row }) => refreshSource(env, s, now, row)));

  await enrichImages(env, now, num(env.IMAGE_ENRICH_LIMIT, 6));

  // Onglet « Aujourd'hui » : analyse d'une heure terminée (au plus une par passage)
  try {
    const line = await runHourly(env, now);
    if (line) console.log('[heure] ' + line);
  } catch (e) {
    console.warn('[heure] ERREUR ' + (e instanceof Error ? e.message : e));
  }

  // Vue « Sujets » : rangement des brèves des heures analysées (au plus 2 heures par passage)
  try {
    for (const line of await runStories(env, now)) console.log('[sujets] ' + line);
  } catch (e) {
    console.warn('[sujets] ERREUR ' + (e instanceof Error ? e.message : e));
  }

  // « Le point » aux heures choisies par chaque téléphone (sans appel IA)
  try {
    const line = await runPoints(env, now);
    if (line) console.log('[point] ' + line);
  } catch (e) {
    console.warn('[point] ERREUR ' + (e instanceof Error ? e.message : e));
  }

  // Alertes info urgentes (rien sans téléphone inscrit ; l'IA n'est appelée que pour un sujet candidat)
  try {
    const run = await runAlerts(env, now);
    if (run?.candidates) console.log(`[alerte] ${run.candidates} sujet(s) examiné(s), ${run.decided.length} retenu(s)`);
  } catch (e) {
    console.warn('[alerte] ERREUR ' + (e instanceof Error ? e.message : e));
  }

  // Purge quotidienne (vers 3 h UTC)
  const d = new Date(now);
  if (d.getUTCHours() === 3 && d.getUTCMinutes() < 5) {
    const keepMs = num(env.RETENTION_DAYS, 90) * 24 * 60 * MIN;
    await env.DB.prepare('DELETE FROM articles WHERE published_at < ?').bind(now - keepMs).run();
  }
  return outcomes;
}

/** Sources agrégées (Google News) : leurs liens sont des redirections, pas de page à analyser. */
const NO_OG = SOURCES.filter((s) => s.feed.includes('news.google.com')).map((s) => s.id);

/** Complète l'image des articles récents qui n'en ont pas, via l'og:image de leur page. */
export async function enrichImages(env: Env, now: number, limit: number): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT id, url FROM articles WHERE image IS NULL AND image_checked = 0 AND published_at > ?
       AND source_id NOT IN (${NO_OG.map(() => '?').join(',') || "''"})
     ORDER BY published_at DESC LIMIT ?`,
  )
    .bind(now - 2 * 24 * 60 * MIN, ...NO_OG, limit)
    .all<{ id: string; url: string }>();
  if (!results.length) return 0;
  const found = await Promise.all(results.map((r) => fetchOgImage(r.url)));
  const stmt = env.DB.prepare('UPDATE articles SET image = ?, image_checked = 1 WHERE id = ?');
  await env.DB.batch(results.map((r, i) => stmt.bind(found[i], r.id)));
  return found.filter(Boolean).length;
}

/** Rafraîchissement manuel (admin) : une source ou toutes. */
export async function refreshNow(env: Env, now: number, sourceId?: string): Promise<RefreshOutcome[]> {
  const rows = await statusRows(env);
  const list = sourceId ? SOURCES.filter((s) => s.id === sourceId) : SOURCES;
  return Promise.all(list.map((s) => refreshSource(env, s, now, rows.get(s.id))));
}
