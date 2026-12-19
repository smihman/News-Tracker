import { geminiBudget, recentAiErrors, workersAiToday, type AiResult } from './ai.ts';
import { ALERT_CHANNEL, listAlerts, runAlerts } from './alerts.ts';
import { registerDevice, sendPush, unregisterDevice, validToken, type DevicePrefs } from './push.ts';
import { currentEdition, generateDigest, listDigests, listTrials, readDigest, usageReport, type DigestKind, type Edition } from './digest.ts';
import { refreshNow, runScheduled, type Env } from './refresh.ts';
import { parseTickers, tickerBrief } from './tickers.ts';
import { generateHour, readHourly, THEMES } from './hourly.ts';
import { dayStories, pointContent, previewStories, repairStories, runStories } from './stories.ts';
import { hourStart, parisDay, parisHour, previousDay } from './util.ts';
import { SOURCES, SOURCES_BY_ID } from './sources.ts';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

// L'API ne sert que du JSON : rien à exécuter ni à afficher dans une page
const SECURITY: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

function respond(body: string, status: number, extra: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...SECURITY, ...extra },
  });
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return respond(JSON.stringify(data), status, extra);
}

/**
 * Petit cache en mémoire (par instance du Worker) pour les lectures publiques les plus demandées :
 * avec le site web, plusieurs visiteurs lisent les mêmes données ; la base n'est relue qu'à l'expiration.
 * (L'API de cache de Cloudflare n'est pas disponible sur les adresses workers.dev.)
 */
const memo = new Map<string, { at: number; body: string }>();
const MEMO_MAX = 32;

async function cachedJson(
  key: string,
  ttlMs: number,
  headers: Record<string, string>,
  load: () => Promise<unknown | null>,
): Promise<Response> {
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && now - hit.at < ttlMs) return respond(hit.body, 200, headers);
  const data = await load();
  if (data === null) return json({ error: 'introuvable' }, 404);
  const body = JSON.stringify(data);
  memo.delete(key);
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value!);
  if (body.length < 2_000_000) memo.set(key, { at: now, body });
  return respond(body, 200, headers);
}

/** Jeton d'administration comparé en temps constant (via empreintes SHA-256 de même longueur). */
async function isAdmin(req: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_TOKEN) return false;
  const enc = new TextEncoder();
  const [given, expected] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(req.headers.get('Authorization') ?? '')),
    crypto.subtle.digest('SHA-256', enc.encode(`Bearer ${env.ADMIN_TOKEN}`)),
  ]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

const THEME_KEYS = new Set(THEMES.map(([k]) => k));

/** Préférences envoyées par l'app à l'inscription (absentes des anciennes versions : alertes seulement). */
function devicePrefs(body: { alerts?: unknown; points?: unknown; hide?: unknown }): DevicePrefs | undefined {
  if (body.alerts === undefined && body.points === undefined) return undefined;
  const points = Array.isArray(body.points)
    ? [...new Set(body.points.filter((h): h is number => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b).slice(0, 4)
    : [];
  const hide = Array.isArray(body.hide) ? [...new Set(body.hide.filter((k): k is string => typeof k === 'string' && THEME_KEYS.has(k)))] : [];
  return { alerts: body.alerts !== false, points, hide };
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

async function listArticles(env: Env, url: URL) {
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

  // Recherche : 80 caractères au plus ; % et _ perdent leur rôle de joker
  const q = p.get('q')?.trim().slice(0, 80).replace(/[%_\\]/g, (c) => `\\${c}`);
  if (q) {
    where.push("(title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\')");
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
  return { articles, nextCursor };
}

async function listSources(env: Env) {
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
  return { sources };
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return json({ name: 'news-worker', endpoints: ['/sources', '/articles', '/digest?kind=general|finance', '/digests', '/usage?days=7', '/tickers/brief?t=NVDA:Nvidia', '/hourly?day=hier', '/alerts'] });
      }
      if (req.method === 'GET' && url.pathname === '/sources') {
        return await cachedJson('sources', 60_000, { 'Cache-Control': 'public, max-age=300' }, () => listSources(env));
      }
      if (req.method === 'GET' && url.pathname === '/articles') {
        return await cachedJson(`articles${url.search}`, 30_000, { 'Cache-Control': 'public, max-age=60' }, () => listArticles(env, url));
      }

      const kind: DigestKind = url.searchParams.get('kind') === 'finance' ? 'finance' : 'general';
      if (req.method === 'GET' && url.pathname === '/digest') {
        const id = url.searchParams.get('id');
        return await cachedJson(`digest:${kind}:${id ?? ''}`, 60_000, { 'Cache-Control': 'public, max-age=120' }, () =>
          readDigest(env, kind, id),
        );
      }
      // Onglet « Aujourd'hui » : ?day=AAAA-MM-JJ (défaut : aujourd'hui, heure de Paris) ou ?day=hier
      if (req.method === 'GET' && url.pathname === '/hourly') {
        const now = Date.now();
        const p = url.searchParams.get('day');
        const day = p === 'hier' ? previousDay(parisDay(now)) : p && /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : parisDay(now);
        // Journée en cours : 30 s (rapport et infos en direct) ; jour passé : 10 min
        const today = day === parisDay(now);
        return await cachedJson(`hourly:${day}`, today ? 30_000 : 600_000, { 'Cache-Control': `public, max-age=${today ? 60 : 600}` }, () =>
          readHourly(env, day, now),
        );
      }
      const authorized = url.pathname.startsWith('/admin/') && (await isAdmin(req, env));
      if (req.method === 'POST' && url.pathname === '/admin/hour') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const now = Date.now();
        const day = url.searchParams.get('day') ?? parisDay(now);
        const hour = Number(url.searchParams.get('hour'));
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) return json({ error: 'hour 0..23' }, 400);
        return json(await generateHour(env, day, hour, now));
      }
      if (req.method === 'GET' && url.pathname === '/usage') {
        const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 7, 1), 90);
        const [report, gemini, workersAi, recentErrors] = await Promise.all([
          usageReport(env, days),
          geminiBudget(env),
          workersAiToday(env),
          recentAiErrors(env),
        ]);
        return json({ gemini, workersAi, ...report, recentErrors });
      }
      if (req.method === 'GET' && url.pathname === '/digests') {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 9, 1), 30);
        return await cachedJson(`digests:${kind}:${limit}`, 60_000, { 'Cache-Control': 'public, max-age=120' }, async () => ({
          digests: await listDigests(env, kind, limit),
        }));
      }

      // Alertes info urgentes : dernières alertes, et inscription du téléphone (jeton Firebase)
      if (req.method === 'GET' && url.pathname === '/alerts') {
        return await cachedJson('alerts', 30_000, { 'Cache-Control': 'public, max-age=60' }, async () => ({
          alerts: await listAlerts(env, Date.now()),
        }));
      }
      if (req.method === 'POST' && (url.pathname === '/push/register' || url.pathname === '/push/unregister')) {
        const body = (await req.json().catch(() => ({}))) as { token?: unknown; alerts?: unknown; points?: unknown; hide?: unknown };
        if (!validToken(body.token)) return json({ error: 'jeton invalide' }, 400);
        if (url.pathname === '/push/unregister') await unregisterDevice(env, body.token);
        else if (!(await registerDevice(env, body.token, Date.now(), devicePrefs(body)))) return json({ error: 'jeton refusé' }, 403);
        return json({ ok: true });
      }

      // « Mes actions » : t=NVDA:Nvidia,AAPL:Apple (12 max)
      if (req.method === 'GET' && url.pathname === '/tickers/brief') {
        const tickers = parseTickers(url.searchParams.get('t'));
        return json(await tickerBrief(env, tickers, Date.now()), 200, { 'Cache-Control': 'private, max-age=60' });
      }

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
      // Vue « Sujets » : ?day=AAAA-MM-JJ|hier ; &dry=1 : essai à blanc de toute la journée (rien n'est enregistré)
      // Réparation sans IA des sujets d'une journée (garde-fou « au moins un mot commun »)
      if (req.method === 'POST' && url.pathname === '/admin/stories/repair') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const day = url.searchParams.get('day') || parisDay(Date.now());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'jour invalide' }, 400);
        return json({ line: await repairStories(env, day, Date.now()) });
      }

      if (req.method === 'POST' && url.pathname === '/admin/stories') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const now = Date.now();
        const p = url.searchParams.get('day');
        const day = p === 'hier' ? previousDay(parisDay(now)) : p && /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : parisDay(now);
        if (url.searchParams.get('dry') === '1') {
          const { lines, stories } = await previewStories(env, day, now);
          return json({
            lines,
            count: stories.length,
            top: stories.filter((s) => s.top).length,
            stories: stories.map((s) => ({ id: s.id, title: s.title, theme: s.theme, top: s.top, updates: s.updates.map((u) => `${u.hour} h · ${u.text}`) })),
          });
        }
        const max = Math.min(Math.max(Number(url.searchParams.get('max')) || 4, 1), 24);
        return json({ lines: await runStories(env, now, max, day) });
      }
      // « Le point » : envoi immédiat à tous les téléphones qui l'ont activé (essai)
      if (req.method === 'POST' && url.pathname === '/admin/point-test') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const now = Date.now();
        const { results } = await env.DB.prepare("SELECT token FROM push_devices WHERE points != '[]'").all<{ token: string }>();
        const content = pointContent(await dayStories(env, parisDay(now)), hourStart(parisDay(now), 5), [], parisHour(now));
        if (!content) return json({ error: 'aucun sujet important aujourd’hui' }, 404);
        if (!results.length) return json({ devices: 0, content });
        const r = await sendPush(env, { ...content, title: `${content.title} (essai)`, channelId: 'point', data: { url: '/' } }, results.map((x) => x.token));
        return json({ ...r, content });
      }
      if (req.method === 'POST' && url.pathname === '/admin/push-test') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        return json(
          await sendPush(env, {
            title: 'Kiosque : test des alertes',
            // Heure d'envoi : permet de reconnaître ce test parmi d'éventuels précédents
            body: `Envoyé à ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date())}. Les informations urgentes et les grandes annonces arriveront ici.`,
            channelId: ALERT_CHANNEL,
            data: { url: '/' },
          }),
        );
      }
      if (req.method === 'POST' && url.pathname === '/admin/refresh') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const source = url.searchParams.get('source') ?? undefined;
        return json({ outcomes: await refreshNow(env, Date.now(), source) });
      }
      // Comparaison de modèles Workers AI, à blanc (rien n'est enregistré ni montré dans l'app) :
      // ?task=hour&hour=10[&day=…] ou ?task=digest&kind=general|finance[&edition=…], &model=@cf/…
      if (req.method === 'POST' && url.pathname === '/admin/compare') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        const model = url.searchParams.get('model') ?? '';
        if (!model.startsWith('@cf/')) return json({ error: 'model @cf/… requis' }, 400);
        // ?task=raw : réponse brute du modèle sur une consigne courte (format de sortie, champs)
        if (url.searchParams.get('task') === 'raw') {
          const extra = JSON.parse(url.searchParams.get('extra') ?? '{}') as Record<string, unknown>;
          const raw = await env.AI.run(model as Parameters<Ai['run']>[0], {
            messages: [
              { role: 'system', content: 'Tu réponds uniquement en JSON.' },
              { role: 'user', content: 'Résume en une phrase : « Le Sénat adopte le budget 2027 après une nuit de débats. » Réponds avec {"t":"…"}' },
            ],
            max_tokens: 300,
            ...extra,
          } as never);
          return json({ model, raw });
        }
        const now = Date.now();
        const trace: AiResult[] = [];
        const testEnv = { ...env, AI_MODEL: model, AI_FALLBACK_MODEL: model, AI_FORCE: 'workers' as const, TRACE: trace };
        const t0 = Date.now();
        let output: unknown;
        try {
          if (url.searchParams.get('task') === 'digest') {
            const edition = (url.searchParams.get('edition') as Edition | null) ?? currentEdition(now, env.DIGEST_TIMES);
            output = await generateDigest(testEnv, kind, edition, now, false);
          } else {
            const day = url.searchParams.get('day') ?? parisDay(now);
            output = await generateHour(testEnv, day, Number(url.searchParams.get('hour') ?? 0), now, false);
          }
        } catch (e) {
          output = { error: e instanceof Error ? e.message : String(e) };
        }
        const sum = (f: (r: AiResult) => number) => trace.reduce((a, r) => a + f(r), 0);
        return json({
          model,
          ms: Date.now() - t0,
          calls: trace.length,
          tokensIn: sum((r) => r.usage?.tokensIn ?? 0),
          tokensOut: sum((r) => r.usage?.tokensOut ?? 0),
          output,
        });
      }
      // Essais de modèle sur les résumés (jamais publiés) face aux résumés publiés
      if (req.method === 'GET' && url.pathname === '/admin/digest-trials') {
        if (!authorized) return json({ error: 'unauthorized' }, 401);
        return json({ trials: await listTrials(env, Math.min(Number(url.searchParams.get('limit')) || 12, 50)) });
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
