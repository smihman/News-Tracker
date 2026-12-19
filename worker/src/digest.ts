// Digests IA : « L'essentiel » (actualité générale) et « Finance », 3 éditions par jour.
import { generate, parseJsonLoose, type AiEnv, type AiResult, type AiUsage } from './ai.ts';
import { FINANCE_IDS, GENERAL_IDS, SOURCES_BY_ID, spectreLabel } from './sources.ts';
import { clip, normText, parisDay, parisHHMM } from './util.ts';

export type DigestKind = 'general' | 'finance';
export type Edition = 'matin' | 'midi' | 'soir';
const EDITIONS: Edition[] = ['matin', 'midi', 'soir'];

export interface DigestEnv extends AiEnv {
  DB: D1Database;
  DIGEST_TIMES?: string;
  /** « gemini » : les résumés du jour sont rédigés par Gemini d'abord (sous plafond), Workers AI en secours */
  DIGEST_AI?: string;
  /** « gemini » : le rangement des brèves par sujet passe par Gemini d'abord (sous plafond), Workers AI en secours */
  STORIES_AI?: string;
  /** essai d'un modèle Workers AI sur les résumés : écrits en parallèle, jamais publiés (table digest_trials) */
  DIGEST_TRIAL_MODEL?: string;
}

export interface DigestTopic {
  title: string;
  summary: string;
  angle?: string | null;
  impact?: string | null;
  articles: string[];
}

export interface Fx {
  date: string;
  rates: Record<string, number>;
}

export interface DigestData {
  id: string;
  kind: DigestKind;
  edition: Edition;
  createdAt: number;
  headline: string;
  intro: string;
  topics: DigestTopic[];
  briefs: string[];
  watch: string[];
  fx: Fx | null;
  model: string;
  articleCount: number;
  /** lignes envoyées à l'IA après regroupement des dépêches identiques */
  promptLines?: number;
  usage?: AiUsage | null;
}

// Schémas de sortie (imposés à Gemini ; décrits dans le prompt pour Workers AI)
const topicSchema = (extra: 'angle' | 'impact') => ({
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    [extra]: { type: ['string', 'null'] },
    articles: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'summary', 'articles'],
});
const SCHEMA_GENERAL = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    intro: { type: 'string' },
    topics: { type: 'array', items: topicSchema('angle'), maxItems: 8 },
  },
  required: ['headline', 'intro', 'topics'],
};
const SCHEMA_FINANCE = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    intro: { type: 'string' },
    topics: { type: 'array', items: topicSchema('impact'), maxItems: 7 },
    watch: { type: 'array', items: { type: 'string' }, maxItems: 5 },
  },
  required: ['headline', 'intro', 'topics', 'watch'],
};

// ---------- Heure de Paris ----------

export function parisParts(ms: number): { date: string; hhmm: string } {
  return { date: parisDay(ms), hhmm: parisHHMM(ms) };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Édition à produire maintenant (fenêtre de 5 min après chaque horaire), sinon null. */
export function dueEdition(ms: number, times = '07:00,12:00,18:00'): Edition | null {
  const now = toMin(parisParts(ms).hhmm);
  const list = times.split(',').map((t) => t.trim());
  for (let i = 0; i < list.length && i < 3; i++) {
    const t = toMin(list[i]);
    if (now >= t && now < t + 5) return EDITIONS[i];
  }
  return null;
}

/** Édition « en cours » selon l'heure (pour une génération manuelle). */
export function currentEdition(ms: number, times = '07:00,12:00,18:00'): Edition {
  const now = toMin(parisParts(ms).hhmm);
  const list = times.split(',').map((t) => toMin(t.trim()));
  if (now >= list[2]) return 'soir';
  if (now >= list[1]) return 'midi';
  return 'matin';
}

// ---------- Données d'entrée ----------

interface Row {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  published_at: number;
}

async function pickArticles(env: DigestEnv, ids: string[], since: number, perSource: number, max: number): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, source_id, title, summary, published_at FROM articles
     WHERE published_at > ? AND source_id IN (${ids.map(() => '?').join(',')})
     ORDER BY published_at DESC LIMIT 1500`,
  )
    .bind(since, ...ids)
    .all<Row>();
  const per = new Map<string, number>();
  const out: Row[] = [];
  for (const r of results) {
    const n = per.get(r.source_id) ?? 0;
    if (n >= perSource) continue;
    per.set(r.source_id, n + 1);
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}


async function fetchFx(): Promise<Fx | null> {
  try {
    const res = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const xml = await res.text();
    const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
    const rates: Record<string, number> = {};
    for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
      if (['USD', 'GBP', 'JPY', 'CHF', 'CNY'].includes(m[1])) rates[m[1]] = Number(m[2]);
    }
    return date && Object.keys(rates).length ? { date, rates } : null;
  } catch {
    return null;
  }
}

// ---------- Prompts ----------

const SYSTEM_GENERAL =
  "Tu es le rédacteur en chef d'une revue de presse française : rigoureux, neutre et concis. " +
  'Tu écris en français, dans un style clair et vivant. Tu t’appuies UNIQUEMENT sur les titres et résumés fournis : ' +
  "n'invente aucun fait, chiffre, citation ni nom, et ne déduis rien qui ne soit écrit. Tu réponds uniquement avec un objet JSON valide, sans aucun texte autour.";

const SYSTEM_FINANCE =
  'Tu es un analyste économique et financier qui écrit pour un lecteur français curieux mais non spécialiste, ' +
  'surtout investi sur les marchés américains : accorde une place importante à Wall Street, à la Fed, au dollar et aux grandes valeurs américaines. ' +
  'Tu écris en français (traduis les informations des sources en anglais). Tu t’appuies UNIQUEMENT sur les articles et données fournis : ' +
  "n'invente aucun chiffre, cours, taux, décision ni nom, et ne déduis aucun événement qui ne soit pas explicitement écrit (par exemple une décision de banque centrale seulement commentée ou anticipée). Tu ne donnes jamais de conseil d'investissement personnalisé. " +
  'Tu réponds uniquement avec un objet JSON valide, sans aucun texte autour.';

function promptGeneral(lines: string, edition: Edition, hours: number): string {
  return `Voici des articles publiés ces ${hours} dernières heures par des médias de tous bords.
Format : identifiant | média (bord politique) | titre — résumé

${lines}

Rédige le digest de l'édition du ${edition} :
1. Regroupe les articles qui traitent du même événement. Un événement = un seul sujet (jamais deux sujets sur le même fait), et un sujet ne parle que d'un seul événement.
2. Retiens les 6 à 8 sujets les plus importants, en privilégiant ceux que couvrent plusieurs médias (politique, international, société, économie). Pas de sujet fourre-tout du type « International » ou « Économie ».
3. Pour chaque sujet : "title" (informatif, 90 caractères max), "summary" (résumé factuel et neutre de 2 à 4 phrases), "angle" et "articles" (identifiants de TOUS les articles du sujet).
   Neutralité : présente les faits sans prendre parti. Quand une formulation relève de l'opinion ou du cadrage d'un média (« complicité », « scandale », « trahison »…), attribue-la explicitement (« selon L'Humanité… ») ou reformule-la de façon neutre.
   "angle" : seulement si les TITRES eux-mêmes montrent des cadrages différents selon les médias. Décris-les en nommant les médias (ex. « Libération met en avant…, quand Le Figaro insiste sur… »). N'attribue jamais à un média ou à un camp une opinion, un soutien ou une critique qui n'apparaît pas explicitement dans ses titres. En cas de doute : null.
4. "headline" : une phrase de 110 caractères max qui résume l'actualité ; "intro" : 2 phrases de contexte.

Réponds avec ce JSON exact :
{"headline":"…","intro":"…","topics":[{"title":"…","summary":"…","angle":null,"articles":["a1","a7"]}]}`;
}

function promptFinance(lines: string, edition: Edition, hours: number, fx: Fx | null): string {
  const fxLine = fx
    ? `\nTaux de change de référence BCE du ${fx.date} : 1 € = ${Object.entries(fx.rates)
        .map(([c, r]) => `${r} ${c}`)
        .join(' ; ')}.\n`
    : '';
  return `Voici des articles économiques et financiers publiés ces ${hours} dernières heures.
Format : identifiant | source | titre — résumé ([EN] = source en anglais)

${lines}
${fxLine}
Rédige l'analyse financière de l'édition du ${edition} :
1. Regroupe les articles par sujet et retiens les 5 à 7 plus importants (marchés, banques centrales et taux, macroéconomie, entreprises, énergie et matières premières, finances personnelles).
2. Pour chaque sujet : "title" (90 caractères max), "summary" (analyse factuelle de 2 à 4 phrases), "impact" (une phrase prudente, au conditionnel, sur les conséquences possibles pour les marchés, les entreprises ou les ménages) et "articles" (identifiants des articles).
3. "watch" : 3 à 5 points à surveiller dans les prochains jours, cités dans les articles.
4. "headline" : 110 caractères max ; "intro" : 2 phrases sur le climat économique et des marchés.

Réponds avec ce JSON exact :
{"headline":"…","intro":"…","topics":[{"title":"…","summary":"…","impact":"…","articles":["a3"]}],"watch":["…"]}`;
}

// ---------- Génération ----------

interface RawDigest {
  headline?: unknown;
  intro?: unknown;
  topics?: unknown;
  briefs?: unknown;
  watch?: unknown;
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? clip(v.trim(), max) : '');
const strList = (v: unknown, maxItems: number, maxLen: number): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];

export async function generateDigest(env: DigestEnv, kind: DigestKind, edition: Edition, now: number, save = true): Promise<DigestData> {
  // Fenêtre : depuis l'édition précédente du même type (entre 6 h et 18 h)
  const prev = await env.DB.prepare('SELECT created_at FROM digests WHERE kind = ? ORDER BY created_at DESC LIMIT 1')
    .bind(kind)
    .first<{ created_at: number }>();
  const hour = 3_600_000;
  const span = Math.min(Math.max(prev ? now - prev.created_at : 14 * hour, 6 * hour), 18 * hour);
  const hours = Math.round(span / hour);

  const rows =
    kind === 'general'
      ? await pickArticles(env, GENERAL_IDS, now - span, 10, 170)
      : await pickArticles(env, FINANCE_IDS, now - Math.max(span, 12 * hour), 12, 130);
  if (rows.length < 5) throw new Error(`Pas assez d'articles (${rows.length})`);

  // Dépêches reprises à l'identique par plusieurs médias : une seule ligne, tous les médias listés
  // (moins de tokens, sans perdre l'information « qui couvre quoi »).
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = norm(r.title).replace(/\s+/g, ' ').trim().slice(0, 90);
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const packed = [...groups.values()];
  const who = (r: Row) => {
    const s = SOURCES_BY_ID.get(r.source_id);
    return kind === 'general' ? `${s?.name ?? r.source_id} (${spectreLabel(s?.spectre ?? null)})` : `${s?.name ?? r.source_id}${s?.lang === 'en' ? ' [EN]' : ''}`;
  };
  const lines = packed
    .map((g, i) => {
      const summary = g.find((r) => r.summary)?.summary;
      return `a${i + 1} | ${g.map(who).join(', ')} | ${g[0].title}${summary ? ` — ${clip(summary, 170)}` : ''}`;
    })
    .join('\n');

  const fx = kind === 'finance' ? await fetchFx() : null;
  // Résumés du jour : Gemini d'abord si DIGEST_AI = « gemini » ; au-delà du plafond ou en cas de panne,
  // generate() repasse automatiquement sur Workers AI (gratuit)
  const aiEnv = env.DIGEST_AI === 'gemini' && !env.AI_FORCE ? { ...env, GEMINI_ROLE: 'primary' } : env;
  const { text, model, usage } = await generate(
    aiEnv,
    kind === 'general' ? SYSTEM_GENERAL : SYSTEM_FINANCE,
    kind === 'general' ? promptGeneral(lines, edition, hours) : promptFinance(lines, edition, hours, fx),
    3000,
    kind === 'general' ? SCHEMA_GENERAL : SCHEMA_FINANCE,
  );

  const raw = parseJsonLoose<RawDigest>(text);
  const idMap = new Map(packed.map((g, i) => [`a${i + 1}`, g.map((r) => r.id)]));
  const rawTopics: DigestTopic[] = (Array.isArray(raw.topics) ? raw.topics : [])
    .map((t: Record<string, unknown>) => ({
      title: str(t?.title, 120),
      summary: str(t?.summary, 900),
      angle: str(t?.angle, 400) || null,
      impact: str(t?.impact, 400) || null,
      articles: [
        ...new Set(
          (Array.isArray(t?.articles) ? t.articles : []).flatMap(
            (a: unknown) => idMap.get(String(a).trim().replace(/^(\d+)$/, 'a$1')) ?? [],
          ),
        ),
      ].slice(0, 15),
    }))
    .filter((t) => t.title && t.summary)
    .map((t) => ({ ...t, angle: validAngle(t.angle, t.articles, rows) }));
  const topics = dedupeTopics(rawTopics).slice(0, 8);
  if (!topics.length) throw new Error('Réponse IA inexploitable (aucun sujet)');

  const date = parisParts(now).date;
  const digest: DigestData = {
    id: `${date}-${edition}-${kind}`,
    kind,
    edition,
    createdAt: now,
    headline: str(raw.headline, 160) || topics[0].title,
    intro: str(raw.intro, 600),
    topics,
    briefs: strList(raw.briefs, 6, 300),
    watch: strList(raw.watch, 5, 300),
    fx,
    model,
    articleCount: rows.length,
    promptLines: packed.length,
    usage,
  };
  if (save)
    await env.DB.prepare('INSERT OR REPLACE INTO digests (id, kind, edition, created_at, model, data) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(digest.id, kind, edition, now, model, JSON.stringify(digest))
      .run();
  return digest;
}

// ---------- Garde-fous sur la réponse de l'IA ----------

const norm = normText;

/** Un « angle » n'est gardé que s'il nomme au moins deux médias présents dans le sujet. */
function validAngle(angle: string | null | undefined, articleIds: string[], rows: Row[]): string | null {
  if (!angle) return null;
  const sourceIds = new Set(rows.filter((r) => articleIds.includes(r.id)).map((r) => r.source_id));
  if (sourceIds.size < 2) return null;
  const text = norm(angle);
  let cited = 0;
  for (const id of sourceIds) {
    const name = norm(SOURCES_BY_ID.get(id)?.name ?? id)
      .replace(/^(l |le |la |les )/, '')
      .trim();
    if (name && text.includes(name)) cited++;
  }
  return cited >= 2 ? angle : null;
}

const STOP = new Set(['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'en', 'a', 'au', 'aux', 'pour', 'sur', 'dans', 'par', 'son', 'ses', 'l', 'd']);
const words = (s: string) => new Set(norm(s).split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));

/** Fusionne les sujets en double (mêmes articles ou titres très proches). */
function dedupeTopics(topics: DigestTopic[]): DigestTopic[] {
  const out: DigestTopic[] = [];
  for (const t of topics) {
    const tw = words(t.title);
    const dup = out.find((o) => {
      const shared = t.articles.filter((a) => o.articles.includes(a)).length;
      if (shared > 0 && shared >= Math.min(t.articles.length, o.articles.length) / 2) return true;
      const ow = words(o.title);
      const inter = [...tw].filter((w) => ow.has(w)).length;
      return inter / Math.max(1, Math.min(tw.size, ow.size)) >= 0.6;
    });
    if (dup) dup.articles = [...new Set([...dup.articles, ...t.articles])].slice(0, 15);
    else out.push(t);
  }
  return out;
}

/** Appelé par le cron : produit les deux digests de l'édition si pas déjà faits. */
export async function runDigests(env: DigestEnv, now: number, edition: Edition): Promise<string[]> {
  const date = parisParts(now).date;
  const log: string[] = [];
  for (const kind of ['general', 'finance'] as DigestKind[]) {
    const id = `${date}-${edition}-${kind}`;
    const exists = await env.DB.prepare('SELECT 1 AS x FROM digests WHERE id = ?').bind(id).first();
    if (exists) continue;
    // Essai (avant le vrai résumé : même fenêtre d'articles) ; un échec n'empêche jamais la publication
    if (env.DIGEST_TRIAL_MODEL) log.push(await trialDigest(env, kind, edition, now, id));
    try {
      const d = await generateDigest(env, kind, edition, now);
      log.push(`${id} OK (${d.topics.length} sujets, ${d.model})`);
    } catch (e) {
      log.push(`${id} ERREUR ${e instanceof Error ? e.message : e}`);
    }
  }
  return log;
}

// ---------- Lecture (API) ----------

interface ArticleLite {
  id: string;
  url: string;
  title: string;
  source_id: string;
  image: string | null;
  published_at: number;
}

/** Écrit le résumé avec DIGEST_TRIAL_MODEL sans le publier, pour comparaison (GET /admin/digest-trials). */
async function trialDigest(env: DigestEnv, kind: DigestKind, edition: Edition, now: number, id: string): Promise<string> {
  const model = env.DIGEST_TRIAL_MODEL!;
  const trace: AiResult[] = [];
  const t0 = Date.now();
  let data: unknown;
  try {
    data = await generateDigest({ ...env, AI_MODEL: model, AI_FALLBACK_MODEL: model, AI_FORCE: 'workers', TRACE: trace }, kind, edition, now, false);
  } catch (e) {
    data = { error: e instanceof Error ? e.message : String(e) };
  }
  const neurons = trace.reduce((n, r) => n + (r.usage?.neurons ?? 0), 0);
  await env.DB.prepare('INSERT OR REPLACE INTO digest_trials (id, model, created_at, ms, neurons, data) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, model, now, Date.now() - t0, neurons, JSON.stringify(data))
    .run();
  return `${id} essai ${model} : ${(data as { error?: string }).error ? 'ERREUR' : 'OK'} (${Math.round(neurons)} neurones)`;
}

/** Essais et résumés publiés correspondants, côte à côte (titres, regards croisés, coût). */
export async function listTrials(env: DigestEnv, limit: number) {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.model, t.ms, t.neurons, t.data AS trial, d.model AS realModel, d.data AS real
     FROM digest_trials t LEFT JOIN digests d ON d.id = t.id ORDER BY t.created_at DESC LIMIT ?`,
  )
    .bind(limit)
    .all<{ id: string; model: string; ms: number; neurons: number; trial: string; realModel: string | null; real: string | null }>();
  const brief = (raw: string | null) => {
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<DigestData> & { error?: string };
    if (d.error) return { error: d.error };
    return {
      headline: d.headline,
      intro: d.intro,
      angles: (d.topics ?? []).filter((t) => t.angle).length,
      topics: (d.topics ?? []).map((t) => ({ title: t.title, articles: t.articles.length, summary: t.summary, angle: t.angle })),
    };
  };
  return results.map((r) => ({
    id: r.id,
    trial: { model: r.model, ms: r.ms, neurons: Math.round(r.neurons), ...brief(r.trial) },
    published: r.real ? { model: r.realModel, ...brief(r.real) } : null,
  }));
}

export async function readDigest(env: DigestEnv, kind: DigestKind, id?: string | null) {
  const row = id
    ? await env.DB.prepare('SELECT data FROM digests WHERE id = ? AND kind = ?').bind(id, kind).first<{ data: string }>()
    : await env.DB.prepare('SELECT data FROM digests WHERE kind = ? ORDER BY created_at DESC LIMIT 1').bind(kind).first<{ data: string }>();
  if (!row) return null;
  const digest = JSON.parse(row.data) as DigestData;

  const ids = [...new Set(digest.topics.flatMap((t) => t.articles))];
  const articles: Record<string, { id: string; url: string; title: string; source: string; image: string | null; publishedAt: number }> = {};
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `SELECT id, url, title, source_id, image, published_at FROM articles WHERE id IN (${chunk.map(() => '?').join(',')})`,
    )
      .bind(...chunk)
      .all<ArticleLite>();
    for (const a of results) {
      articles[a.id] = { id: a.id, url: a.url, title: a.title, source: a.source_id, image: a.image, publishedAt: a.published_at };
    }
  }
  return { digest, articles };
}

/** Consommation IA des derniers jours (tokens et coût estimé), à partir des digests enregistrés. */
export async function usageReport(env: DigestEnv, days: number) {
  const since = Date.now() - days * 86_400_000;
  const { results } = await env.DB.prepare('SELECT id, kind, created_at, model, data FROM digests WHERE created_at > ? ORDER BY created_at DESC')
    .bind(since)
    .all<{ id: string; kind: string; created_at: number; model: string; data: string }>();
  const runs = results.map((r) => {
    const d = JSON.parse(r.data) as DigestData;
    return {
      id: r.id,
      model: r.model,
      articles: d.articleCount,
      lines: d.promptLines ?? d.articleCount,
      tokensIn: d.usage?.tokensIn ?? null,
      tokensOut: d.usage?.tokensOut ?? null,
      costUsd: d.usage?.costUsd ?? null,
    };
  });
  const sum = (k: 'tokensIn' | 'tokensOut' | 'costUsd') => runs.reduce((n, r) => n + (r[k] ?? 0), 0);
  return {
    days,
    digests: runs.length,
    totals: { tokensIn: sum('tokensIn'), tokensOut: sum('tokensOut'), costUsd: Math.round(sum('costUsd') * 1e6) / 1e6 },
    perDigestAvg: runs.length
      ? { tokensIn: Math.round(sum('tokensIn') / runs.length), tokensOut: Math.round(sum('tokensOut') / runs.length) }
      : null,
    runs,
  };
}

export async function listDigests(env: DigestEnv, kind: DigestKind, limit: number) {
  const { results } = await env.DB.prepare(
    'SELECT id, edition, created_at, data FROM digests WHERE kind = ? ORDER BY created_at DESC LIMIT ?',
  )
    .bind(kind, limit)
    .all<{ id: string; edition: Edition; created_at: number; data: string }>();
  return results.map((r) => ({
    id: r.id,
    edition: r.edition,
    createdAt: r.created_at,
    headline: (JSON.parse(r.data) as DigestData).headline,
  }));
}
