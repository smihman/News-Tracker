import { geminiBudget } from './ai.ts';
import { ALERT_CHANNEL, listAlerts, runAlerts } from './alerts.ts';
import { registerDevice, sendPush, unregisterDevice, validToken } from './push.ts';
import { currentEdition, generateDigest, listDigests, readDigest, usageReport, type DigestKind, type Edition } from './digest.ts';
import { refreshNow, runScheduled, type Env } from './refresh.ts';
import { parseTickers, tickerBrief } from './tickers.ts';
import { generateHour, readHourly } from './hourly.ts';
import { parisDay, previousDay } from './util.ts';
import { SOURCES, SOURCES_BY_ID } from './sources.ts';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra },
  });
}

interface ArticleRow {
  id: string;
  source_id: string;
  url: string;
  title: string;
  summary: string | null;
  image: string | null;
  author: string | null;
  published_at: number;
}

interface StatusRow {
  source_id: string;
  last_fetch: number | null;
  last_ok: number | null;
  last_status: number | null;
  last_error: string | null;
  item_count: number | null;
  new_count: number | null;
  consecutive_errors: number | null;
}

async function listArticles(env: Env, url: URL): Promise<Response> {
  const p = url.searchParams;
  const where: string[] = [];
  const params: (string | number)[] = [];

  const sources = (p.get('sources') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => SOURCES_BY_ID.has(s));
  if (sources.length) {
    where.push(`source_id IN (${sources.map(() => '?').join(',')})`);
    params.push(...sources);
  }

  // Pagination par curseur « <published_at>_<id> » (stable même à date égale)
  const cursor = p.get('cursor');
  if (cursor) {
    const [ts, id] = cursor.split('_');
    const t = Number(ts);
    if (Number.isFinite(t) && id) {
      where.push('(published_at < ? OR (published_at = ? AND id < ?))');
      params.push(t, t, id);
    }
  }

  // Nouveautés depuis un instant donné (rafraîchissement incrémental côté app)
  const since = Number(p.get('since'));
  if (Number.isFinite(since) && since > 0) {
    where.push('fetched_at > ?');
    params.push(since);
  }

  const q = p.get('q')?.trim();
  if (q) {
    where.push('(title LIKE ? OR summary LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const limit = Math.min(Math.max(Number(p.get('limit')) || 50, 1), 100);
  const sql = `SELECT id, source_id, url, title, summary, image, author, published_at FROM articles
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY published_at DESC, id DESC LIMIT ?`;
  const { results } = await env.DB.prepare(sql)
    .bind(...params, limit)
    .all<ArticleRow>();

  const articles = results.map((r) => ({
    id: r.id,
    source: r.source_id,
    url: r.url,
    title: r.title,
    summary: r.summary,
    image: r.image,
    author: r.author,
    publishedAt: r.published_at,
  }));
  const last = results[results.length - 1];
  const nextCursor = results.length === limit && last ? `${last.published_at}_${last.id}` : null;
  return json({ articles, nextCursor }, 200, { 'Cache-Control': 'public, max-age=60' });
}

async function listSources(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT source_id, last_fetch, last_ok, last_status, last_error, item_count, new_count, consecutive_errors FROM feed_status`,
  ).all<StatusRow>();
  const st = new Map(results.map((r) => [r.source_id, r]));
  const sources = SOURCES.map((s) => {
    const r = st.get(s.id);
    return {
      ...s,
      status: r
        ? {
            ok: (r.consecutive_errors ?? 0) === 0,
            lastFetch: r.last_fetch,
            lastOk: r.last_ok,
            httpStatus: r.last_status,
            error: r.last_error,
            itemCount: r.item_count,
            newCount: r.new_count,
            consecutiveErrors: r.consecutive_errors,
          }
        : null,
    };
  });
  return json({ sources }, 200, { 'Cache-Control': 'public, max-age=300' });
}

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return json({ name: 'news-worker', endpoints: ['/sources', '/articles', '/digest?kind=general|finance', '/digests', '/usage?days=7', '/tickers/brief?t=NVDA:Nvidia', '/hourly?day=hier', '/alerts'] });
      }
      if (req.method === 'GET' && url.pathname === '/sources') return await listSources(env);
      if (req.method === 'GET' && url.pathname === '/articles') return await listArticles(env, url);

      const kind: DigestKind = url.searchParams.get('kind') === 'finance' ? 'finance' : 'general';
      if (req.method === 'GET' && url.pathname === '/digest') {
        const d = await readDigest(env, kind, url.searchParams.get('id'));
        return d ? json(d, 200, { 'Cache-Control': 'public, max-age=120' }) : json({ error: 'aucun digest' }, 404);
      }
      // Onglet « Aujourd'hui » : ?day=AAAA-MM-JJ (défaut : aujourd'hui, heure de Paris) ou ?day=hier
      if (req.method === 'GET' && url.pathname === '/hourly') {
        const now = Date.now();
        const p = url.searchParams.get('day');
        const day = p === 'hier' ? previousDay(parisDay(now)) : p && /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : parisDay(now);
        return json(await readHourly(env, day, now), 200, { 'Cache-Control': 'public, max-age=60' });
      }
      if (req.method === 'POST' && url.pathname === '/admin/hour') {
        if (!env.ADMIN_TOKEN || req.headers.get('Authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: 'unauthorized' }, 401);
        const now = Date.now();
        const day = url.searchParams.get('day') ?? parisDay(now);
        const hour = Number(url.searchParams.get('hour'));
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) return json({ error: 'hour 0..23' }, 400);
        return json(await generateHour(env, day, hour, now));
      }
      if (req.method === 'GET' && url.pathname === '/usage') {
        const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 7, 1), 90);
        const [report, gemini] = await Promise.all([usageReport(env, days), geminiBudget(env)]);
        return json({ gemini, ...report });
      }
      if (req.method === 'GET' && url.pathname === '/digests') {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 9, 1), 30);
        return json({ digests: await listDigests(env, kind, limit) }, 200, { 'Cache-Control': 'public, max-age=120' });
      }

      // Alertes info urgentes : dernières alertes, et inscription du téléphone (jeton Firebase)
      if (req.method === 'GET' && url.pathname === '/alerts') {
        return json({ alerts: await listAlerts(env, Date.now()) }, 200, { 'Cache-Control': 'public, max-age=60' });
      }
      if (req.method === 'POST' && (url.pathname === '/push/register' || url.pathname === '/push/unregister')) {
        const body = (await req.json().catch(() => ({}))) as { token?: unknown };
        if (!validToken(body.token)) return json({ error: 'jeton invalide' }, 400);
        if (url.pathname === '/push/register') await registerDevice(env, body.token, Date.now());
        else await unregisterDevice(env, body.token);
        return json({ ok: true });
      }

      // « Mes actions » : t=NVDA:Nvidia,AAPL:Apple (12 max)
      if (req.method === 'GET' && url.pathname === '/tickers/brief') {
        const tickers = parseTickers(url.searchParams.get('t'));
        return json(await tickerBrief(env, tickers, Date.now()), 200, { 'Cache-Control': 'private, max-age=60' });
      }

      const authorized = !!env.ADMIN_TOKEN && req.headers.get('Authorization') === `Bearer ${env.ADMIN_TOKEN}`;
      if (req.method === 'POST' && url.pathname === '/admin/tickers') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        return json(await tickerBrief(env, parseTickers(url.searchParams.get('t')), Date.now(), true));
      }
      // Examen des sujets en cours sans rien envoyer (?dry=0 pour envoyer pour de vrai)
      if (req.method === 'POST' && url.pathname === '/admin/alerts') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const hours = Math.min(Number(url.searchParams.get('hours')) || 0, 24);
        return json(await runAlerts(env, Date.now(), { dry: url.searchParams.get('dry') !== '0', windowMs: hours * 3_600_000 }));
      }
      // Notification d'essai vers tous les téléphones inscrits
      if (req.method === 'POST' && url.pathname === '/admin/push-test') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        return json(
          await sendPush(env, {
            title: 'Kiosque : alertes activées',
            body: 'Vous recevrez ici les informations urgentes et les grandes annonces.',
            channelId: ALERT_CHANNEL,
            data: { url: '/aujourdhui' },
          }),
        );
      }
      if (req.method === 'POST' && url.pathname === '/admin/refresh') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const source = url.searchParams.get('source') ?? undefined;
        return json({ outcomes: await refreshNow(env, Date.now(), source) });
      }
      if (req.method === 'POST' && url.pathname === '/admin/digest') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const now = Date.now();
        const edition = (url.searchParams.get('edition') as Edition | null) ?? currentEdition(now, env.DIGEST_TIMES);
        const t0 = Date.now();
        // ?model= : essai d'un autre modèle Workers AI ; ?provider=gemini|workers : forcer un fournisseur
        const model = url.searchParams.get('model');
        const provider = url.searchParams.get('provider');
        const testEnv = model
          ? { ...env, AI_MODEL: model, AI_FORCE: 'workers' as const }
          : provider === 'gemini' || provider === 'workers'
            ? { ...env, AI_FORCE: provider as 'gemini' | 'workers' }
            : env;
        const d = await generateDigest(testEnv, kind, edition, now);
        return json({ ok: true, id: d.id, model: d.model, topics: d.topics.length, articles: d.articleCount, lines: d.promptLines, usage: d.usage, ms: Date.now() - t0 });
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'internal error', detail: e instanceof Error ? e.message.slice(0, 300) : undefined }, 500);
    }
  },

  async scheduled(controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runScheduled(env, controller.scheduledTime).then((outcomes) => {
        for (const o of outcomes) {
          if (o.ok) console.log(`[${o.source}] ${o.notModified ? '304' : `${o.items} items, ${o.inserted} nouveaux`}`);
          else console.warn(`[${o.source}] ERREUR ${o.error}`);
        }
      }),
    );
  },
} satisfies ExportedHandler<Env>;
