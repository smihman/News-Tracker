// « Mes actions » : analyse IA des valeurs suivies par l'utilisateur.
// Articles = nos sources (titres qui citent le nom ou le ticker) + flux par ticker Yahoo Finance / Seeking Alpha.
// Un seul appel IA pour toutes les actions, mis en cache 2 h, et aucun appel si aucune actu nouvelle.
import { fetchFeed } from '../../shared/feed/feed.ts';
import { generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import { SOURCES_BY_ID } from './sources.ts';

export interface TickerEnv extends DigestEnv {
  /** nombre maximum d'analyses générées par l'IA par jour (toutes listes confondues) */
  TICKER_BRIEFS_PER_DAY?: string;
}

export interface Ticker {
  symbol: string;
  name: string;
}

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

const HOUR = 3_600_000;
const CACHE_MS = 2 * HOUR;
const WINDOW_MS = 36 * HOUR;
const MAX_TICKERS = 12;
const PER_TICKER = 10;

/** « NVDA:Nvidia,AAPL:Apple » → liste propre et dédoublonnée. */
export function parseTickers(param: string | null): Ticker[] {
  const seen = new Set<string>();
  const out: Ticker[] = [];
  for (const part of (param ?? '').split(',')) {
    const [rawSym, ...rest] = part.split(':');
    const symbol = (rawSym ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9.\-^=]/g, '')
      .slice(0, 12);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push({ symbol, name: rest.join(':').trim().slice(0, 40) });
    if (out.length >= MAX_TICKERS) break;
  }
  return out;
}

async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d).subarray(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Row {
  url: string;
  title: string;
  summary: string | null;
  source_id: string;
  image: string | null;
  published_at: number;
}

async function gather(env: TickerEnv, t: Ticker, since: number): Promise<TickerArticle[]> {
  const found: TickerArticle[] = [];

  // 1. Nos sources : titre qui cite le nom (insensible à la casse) ou le ticker (sensible à la casse)
  const conds: string[] = [];
  const params: (string | number)[] = [since];
  if (t.name.length >= 3) {
    conds.push('title LIKE ?');
    params.push(`%${t.name}%`);
  }
  if (t.symbol.length >= 3) {
    conds.push('title GLOB ?');
    params.push(`*${t.symbol}*`);
  }
  if (conds.length) {
    const { results } = await env.DB.prepare(
      `SELECT url, title, summary, source_id, image, published_at FROM articles
       WHERE published_at > ? AND (${conds.join(' OR ')}) ORDER BY published_at DESC LIMIT 8`,
    )
      .bind(...params)
      .all<Row>();
    for (const r of results) {
      found.push({
        url: r.url,
        title: r.title,
        summary: r.summary,
        source: r.source_id,
        sourceName: SOURCES_BY_ID.get(r.source_id)?.name ?? r.source_id,
        image: r.image,
        publishedAt: r.published_at,
      });
    }
  }

  // 2. Flux dédiés au ticker
  const feeds: [string, string, string][] = [
    ['yahoo', 'Yahoo Finance', `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(t.symbol)}&region=US&lang=en-US`],
    ['seekingalpha', 'Seeking Alpha', `https://seekingalpha.com/api/sa/combined/${encodeURIComponent(t.symbol)}.xml`],
  ];
  const results = await Promise.allSettled(feeds.map(([, , u]) => fetchFeed(u, { timeoutMs: 8000 })));
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const [source, sourceName] = feeds[i];
    for (const it of r.value.items.slice(0, 8)) {
      if (!it.publishedAt || it.publishedAt < since) continue;
      found.push({ url: it.url, title: it.title, summary: it.summary, source, sourceName, image: it.image, publishedAt: it.publishedAt });
    }
  });

  const byUrl = new Map<string, TickerArticle>();
  for (const a of found) if (!byUrl.has(a.url)) byUrl.set(a.url, a);
  return [...byUrl.values()].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, PER_TICKER);
}

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');
const str = (v: unknown, max: number) => (typeof v === 'string' ? clip(v.trim(), max) : '');
const IMPORTANCE: Importance[] = ['haute', 'moyenne', 'faible', 'aucune'];

const SYSTEM =
  "Tu es un analyste financier qui suit le portefeuille d'un particulier français, surtout investi sur les marchés américains. " +
  "Tu écris en français (traduis les sources en anglais), de façon claire et factuelle. Tu t'appuies UNIQUEMENT sur les articles fournis : " +
  "n'invente aucun chiffre, cours, objectif ni événement. Tu ne donnes jamais de conseil d'achat ou de vente. " +
  'Tu réponds uniquement avec un objet JSON valide.';

function prompt(blocks: string): string {
  return `Voici, pour chaque action suivie, les articles des 36 dernières heures (identifiant | source | titre — résumé) :

${blocks}

Pour CHAQUE action, rédige :
- "summary" : 2 à 3 phrases sur ce qui s'est passé pour l'entreprise (ou « Pas d'actualité notable. » s'il n'y a rien de significatif) ;
- "impact" : une phrase prudente, au conditionnel, sur l'effet possible pour l'action, ou null ;
- "importance" : "haute" seulement pour un événement susceptible de faire bouger nettement le cours (résultats ou prévisions, fusion-acquisition, enquête ou décision réglementaire, procès majeur, changement de dirigeant, forte hausse ou baisse rapportée, révision marquée d'analystes) ; "moyenne" pour une actualité notable ; "faible" pour du bruit ou des articles génériques ; "aucune" sans article pertinent ;
- "articles" : identifiants des articles réellement utiles.
Ajoute "overview" : 1 à 2 phrases sur l'ensemble du portefeuille.

Réponds avec ce JSON exact :
{"overview":"…","tickers":[{"symbol":"NVDA","summary":"…","impact":null,"importance":"moyenne","articles":["a1"]}]}`;
}

/** Analyse des actions (cache 2 h, réutilisation si aucune actu nouvelle, plafond quotidien d'appels IA). */
export async function tickerBrief(env: TickerEnv, tickers: Ticker[], now: number, force = false): Promise<TickerBrief> {
  if (!tickers.length) return { generatedAt: now, model: null, overview: '', tickers: [] };
  const key = await sha(
    tickers
      .map((t) => `${t.symbol}:${t.name.toLowerCase()}`)
      .sort()
      .join(','),
  );
  const last = await env.DB.prepare('SELECT created_at, fingerprint, data FROM ticker_briefs WHERE key = ? ORDER BY created_at DESC LIMIT 1')
    .bind(key)
    .first<{ created_at: number; fingerprint: string; data: string }>();
  if (last && !force && now - last.created_at < CACHE_MS) return { ...(JSON.parse(last.data) as TickerBrief), cached: true };

  const lists = await Promise.all(tickers.map((t) => gather(env, t, now - WINDOW_MS)));
  const fingerprint = await sha(lists.flat().map((a) => a.url).sort().join('|'));

  // Aucune actu nouvelle depuis la dernière analyse : on la réutilise, sans appel IA
  if (last && last.fingerprint === fingerprint && !force) {
    const reused = { ...(JSON.parse(last.data) as TickerBrief), generatedAt: now };
    await env.DB.prepare('INSERT OR REPLACE INTO ticker_briefs (key, created_at, fingerprint, ai, data) VALUES (?, ?, ?, 0, ?)')
      .bind(key, now, fingerprint, JSON.stringify(reused))
      .run();
    return { ...reused, cached: true };
  }

  // Aucun article du tout : pas besoin d'IA
  if (lists.every((l) => l.length === 0)) {
    return {
      generatedAt: now,
      model: null,
      overview: 'Aucune actualité sur vos actions ces dernières 36 heures.',
      tickers: tickers.map((t) => ({ ...t, summary: "Pas d'actualité notable.", impact: null, importance: 'aucune', articles: [] })),
    };
  }

  // Plafond quotidien d'analyses générées par l'IA
  const dayStart = now - (now % (24 * HOUR));
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM ticker_briefs WHERE ai = 1 AND created_at > ?').bind(dayStart).first<{ n: number }>();
  const cap = Number(env.TICKER_BRIEFS_PER_DAY) || 24;
  if ((count?.n ?? 0) >= cap) {
    if (last) return { ...(JSON.parse(last.data) as TickerBrief), stale: true };
    throw new Error(`Plafond de ${cap} analyses par jour atteint`);
  }

  // Un seul appel pour toutes les actions (identifiants courts a1, a2…)
  const ids = new Map<string, TickerArticle>();
  let n = 0;
  const blocks = tickers
    .map((t, i) => {
      const lines = lists[i].map((a) => {
        const id = `a${++n}`;
        ids.set(id, a);
        return `${id} | ${a.sourceName} | ${a.title}${a.summary ? ` — ${clip(a.summary, 160)}` : ''}`;
      });
      return `### ${t.symbol}${t.name ? ` (${t.name})` : ''}\n${lines.length ? lines.join('\n') : '(aucun article)'}`;
    })
    .join('\n\n');

  const { text, model } = await generate(env, SYSTEM, prompt(blocks), 2500);
  const raw = parseJsonLoose<{ overview?: unknown; tickers?: Record<string, unknown>[] }>(text);
  const bySymbol = new Map((Array.isArray(raw.tickers) ? raw.tickers : []).map((x) => [String(x?.symbol ?? '').toUpperCase(), x]));

  const brief: TickerBrief = {
    generatedAt: now,
    model,
    overview: str(raw.overview, 400),
    tickers: tickers.map((t, i) => {
      const x = bySymbol.get(t.symbol) ?? {};
      const imp = String(x.importance ?? '').toLowerCase() as Importance;
      const chosen = (Array.isArray(x.articles) ? x.articles : []).map((a) => ids.get(String(a).trim())).filter((a): a is TickerArticle => !!a);
      return {
        ...t,
        summary: str(x.summary, 700) || (lists[i].length ? 'Analyse indisponible.' : "Pas d'actualité notable."),
        impact: str(x.impact, 300) || null,
        importance: IMPORTANCE.includes(imp) ? imp : lists[i].length ? 'faible' : 'aucune',
        articles: (chosen.length ? chosen : lists[i]).slice(0, 6),
      };
    }),
  };

  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO ticker_briefs (key, created_at, fingerprint, ai, data) VALUES (?, ?, ?, 1, ?)').bind(
      key,
      now,
      fingerprint,
      JSON.stringify(brief),
    ),
    env.DB.prepare('DELETE FROM ticker_briefs WHERE created_at < ?').bind(now - 7 * 24 * HOUR),
  ]);
  return brief;
}
