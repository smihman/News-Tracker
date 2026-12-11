// Onglet « Aujourd'hui » : chaque heure (heure de Paris), toutes les infos de la presse générale
// et des indépendants, classées par thème avec une phrase de synthèse par thème.
// Une heure est analysée 20 min après sa fin (le temps que les flux arrivent) ; une seule analyse
// par passage du cron (toutes les 5 min), ce qui rattrape aussi les heures manquées.
import { generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import { GENERAL_IDS, SOURCES_BY_ID } from './sources.ts';
import { clip, hourStart, normText, parisDay, previousDay } from './util.ts';

export const THEMES: [string, string][] = [
  ['politique', 'Politique'],
  ['international', 'International'],
  ['economie', 'Économie'],
  ['societe', 'Société'],
  ['environnement', 'Environnement'],
  ['sciences', 'Sciences & tech'],
  ['culture', 'Culture & sport'],
  ['autre', 'Autres'],
];
const THEME_KEYS = new Set(THEMES.map(([k]) => k));

/** Une brève : une phrase courte par événement, avec les articles qu'elle couvre. */
export interface HourBreve {
  text: string;
  articles: string[]; // ids
}

export interface HourTheme {
  key: string;
  label: string;
  /** ancien format (rapports antérieurs aux brèves) */
  summary: string;
  articles: string[]; // ids de tous les articles du thème
  breves?: HourBreve[];
}

export interface HourReport {
  day: string;
  hour: number;
  generatedAt: number;
  headline: string;
  count: number;
  themes: HourTheme[];
  model: string | null;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DELAY_MS = 20 * MIN;

// ---------- Génération ----------

interface Row {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  published_at: number;
}

const norm = (s: string) => normText(s).slice(0, 80);

async function hourRows(env: DigestEnv, day: string, hour: number): Promise<Row[]> {
  const start = hourStart(day, hour);
  const end = start + HOUR;
  const { results } = await env.DB.prepare(
    `SELECT id, source_id, title, summary, published_at FROM articles
     WHERE published_at >= ? AND published_at < ? AND source_id IN (${GENERAL_IDS.map(() => '?').join(',')})
     ORDER BY published_at ASC LIMIT 200`,
  )
    .bind(start, end, ...GENERAL_IDS)
    .all<Row>();
  // Même dépêche reprise par plusieurs médias : on garde la première
  const seen = new Set<string>();
  return results.filter((r) => {
    const k = norm(r.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const SYSTEM =
  "Tu es un journaliste de permanence qui tient le fil de l'actualité heure par heure, pour un lecteur français. " +
  "Neutre, factuel et concis. Tu t'appuies UNIQUEMENT sur les informations fournies, sans rien inventer ni déduire. " +
  'Quand une formulation relève du point de vue d’un média, attribue-la. Tu réponds uniquement avec un objet JSON valide.';

function prompt(lines: string, hour: number, ids: string[]): string {
  return `Voici toutes les informations publiées entre ${hour} h et ${hour + 1} h (identifiant | média | titre — résumé) :

${lines}

Thèmes :
- politique : vie politique française et européenne (gouvernement, Parlement, partis, élections, budget de l'État, motions, justice politique)
- international : tout ce qui se passe à l'étranger (guerres, diplomatie, politique d'autres pays, catastrophes à l'étranger). Ce qui se passe en France, y compris Paris, les régions et l'outre-mer (Mayotte, Antilles, Réunion…), n'est jamais « international »
- economie : entreprises, emploi, consommation, marchés, fiscalité, immobilier
- societe : faits divers, justice, éducation, santé, social, religion, sécurité en France
- environnement : climat, énergie, biodiversité, agriculture, pollution
- sciences : sciences, technologies, numérique, intelligence artificielle, espace
- culture : culture, médias, livres, cinéma, musique, sport, jeux
- autre : uniquement si aucun thème ne convient

Rédige un rapport exhaustif mais léger de l'heure :
1. "classement" : donne le thème de CHAQUE identifiant (${ids.length} identifiants, de ${ids[0]} à ${ids[ids.length - 1]}, aucun oubli).
2. "breves" : une brève par événement, c'est-à-dire une phrase courte, factuelle et autonome (25 mots maximum) qui donne l'information essentielle, sans formule vague. Si plusieurs identifiants parlent du même événement, une seule brève les regroupe. Chaque identifiant doit figurer dans une brève, y compris les informations mineures : rien ne doit être perdu.
3. "headline" : une phrase qui résume l'heure, sans mentionner l'heure.

Réponds avec ce JSON exact :
{"headline":"…","classement":{"a1":"politique","a2":"international"},"breves":[{"t":"…","ids":["a1","a4"]}]}`;
}

export async function generateHour(env: DigestEnv, day: string, hour: number, now: number): Promise<HourReport> {
  const rows = await hourRows(env, day, hour);
  const base = { day, hour, generatedAt: now, count: rows.length };
  let report: HourReport;

  if (rows.length === 0) {
    report = { ...base, headline: 'Aucune information publiée sur cette heure.', themes: [], model: null };
  } else if (rows.length <= 3) {
    report = {
      ...base,
      headline: rows[0].title,
      themes: [
        {
          key: 'autre',
          label: 'Les infos',
          summary: '',
          articles: rows.map((r) => r.id),
          breves: rows.map((r) => ({ text: r.title, articles: [r.id] })),
        },
      ],
      model: null,
    };
  } else {
    const lines = rows
      .map((r, i) => `a${i + 1} | ${SOURCES_BY_ID.get(r.source_id)?.name ?? r.source_id} | ${r.title}${r.summary ? ` — ${clip(r.summary, 140)}` : ''}`)
      .join('\n');
    const shortIds = rows.map((_, i) => `a${i + 1}`);
    // Économie : jamais Gemini (payant) pour ces 24 analyses quotidiennes, Workers AI uniquement.
    // En cas d'échec, l'heure est enregistrée sans classement puis retentée plus tard (voir runHourly).
    let raw: { headline?: unknown; classement?: Record<string, unknown>; breves?: { t?: unknown; ids?: unknown }[] } = {};
    let model: string | null = null;
    try {
      const r = await generate({ ...env, AI_FORCE: 'workers' }, SYSTEM, prompt(lines, hour, shortIds), 4000);
      raw = parseJsonLoose(r.text);
      model = r.model;
    } catch (e) {
      console.warn(`[heure] ${day} ${hour}h sans classement : ${e instanceof Error ? e.message : e}`);
    }
    const rowOf = new Map(rows.map((r, i) => [`a${i + 1}`, r]));
    const label = (k: string) => THEMES.find(([x]) => x === k)![1];

    // Thème de chaque article selon le classement de l'IA
    const themeOf = new Map<string, string>();
    for (const [short, themeRaw] of Object.entries(raw.classement && typeof raw.classement === 'object' ? raw.classement : {})) {
      const row = rowOf.get(short.trim());
      const key = String(themeRaw).trim().toLowerCase();
      if (row) themeOf.set(row.id, THEME_KEYS.has(key) ? key : 'autre');
    }

    const byKey = new Map<string, HourTheme>();
    const add = (key: string, breve: HourBreve) => {
      const cur = byKey.get(key) ?? { key, label: label(key), summary: '', articles: [], breves: [] };
      cur.breves!.push(breve);
      cur.articles.push(...breve.articles);
      byKey.set(key, cur);
    };

    // Brèves rédigées : leur thème est celui de leur premier article
    const used = new Set<string>();
    for (const b of Array.isArray(raw.breves) ? raw.breves : []) {
      const text = typeof b?.t === 'string' ? clip(b.t.trim(), 260) : '';
      const ids = (Array.isArray(b?.ids) ? b.ids : [])
        .map((x) => rowOf.get(String(x).trim())?.id)
        .filter((x): x is string => !!x && !used.has(x));
      if (!text || !ids.length) continue;
      ids.forEach((x) => used.add(x));
      add(themeOf.get(ids[0]) ?? 'autre', { text, articles: ids });
    }

    // Rien ne se perd : une info absente des brèves y entre avec son titre d'origine
    for (const r of rows) {
      if (used.has(r.id)) continue;
      add(themeOf.get(r.id) ?? 'autre', { text: r.title, articles: [r.id] });
    }
    if (!model && byKey.has('autre')) byKey.get('autre')!.label = 'Les infos';

    const themes = THEMES.map(([k]) => byKey.get(k)).filter((t): t is HourTheme => !!t && t.articles.length > 0);
    report = {
      ...base,
      headline: typeof raw.headline === 'string' && raw.headline.trim() ? clip(raw.headline.trim(), 220) : rows[0].title,
      themes,
      model,
    };
  }

  await env.DB.prepare('INSERT OR REPLACE INTO hourly_reports (day, hour, created_at, data) VALUES (?, ?, ?, ?)')
    .bind(day, hour, now, JSON.stringify(report))
    .run();
  return report;
}

/** Appelé par le cron : génère au plus une heure manquante (la plus récente d'abord). */
export async function runHourly(env: DigestEnv, now: number): Promise<string | null> {
  const today = parisDay(now);
  const yesterday = previousDay(today);
  const candidates: [string, number][] = [];
  for (let h = 23; h >= 0; h--) candidates.push([today, h]);
  candidates.push([yesterday, 23], [yesterday, 22]);

  const { results } = await env.DB.prepare(
    `SELECT day, hour, created_at, json_extract(data, '$.model') AS model, json_extract(data, '$.count') AS count
     FROM hourly_reports WHERE day IN (?, ?)`,
  )
    .bind(today, yesterday)
    .all<{ day: string; hour: number; created_at: number; model: string | null; count: number }>();
  // Une heure enregistrée sans classement (IA indisponible) est retentée au bout de 30 min, jusqu'à 6 h après
  const done = new Set(
    results
      .filter((r) => r.model || r.count <= 3 || now - r.created_at < 30 * MIN || now - hourStart(r.day, r.hour) > 6 * HOUR)
      .map((r) => `${r.day}:${r.hour}`),
  );

  for (const [day, hour] of candidates) {
    const end = hourStart(day, hour) + HOUR;
    if (now < end + DELAY_MS || done.has(`${day}:${hour}`)) continue;
    const r = await generateHour(env, day, hour, now);
    await env.DB.prepare('DELETE FROM hourly_reports WHERE day < ?').bind(parisDay(now - 8 * 24 * HOUR)).run();
    return `${day} ${hour}h : ${r.count} infos, ${r.themes.length} thèmes (${r.model ?? 'sans IA'})`;
  }
  return null;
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

const toApi = (a: ArticleLite) => ({ id: a.id, url: a.url, title: a.title, source: a.source_id, image: a.image, publishedAt: a.published_at });

export async function readHourly(env: DigestEnv, day: string, now: number) {
  const { results } = await env.DB.prepare('SELECT hour, data FROM hourly_reports WHERE day = ? ORDER BY hour DESC')
    .bind(day)
    .all<{ hour: number; data: string }>();
  const reports = results.map((r) => JSON.parse(r.data) as HourReport);

  // Articles des rapports
  const ids = [...new Set(reports.flatMap((r) => r.themes.flatMap((t) => t.articles)))];
  const articles: Record<string, ReturnType<typeof toApi>> = {};
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results: rows } = await env.DB.prepare(
      `SELECT id, url, title, source_id, image, published_at FROM articles WHERE id IN (${chunk.map(() => '?').join(',')})`,
    )
      .bind(...chunk)
      .all<ArticleLite>();
    for (const a of rows) articles[a.id] = toApi(a);
  }

  // Aujourd'hui : infos pas encore analysées (depuis la fin de la dernière heure analysée)
  let pending: ReturnType<typeof toApi>[] = [];
  let pendingSince: number | null = null;
  if (day === parisDay(now)) {
    const lastHour = reports.length ? Math.max(...reports.map((r) => r.hour)) : -1;
    pendingSince = lastHour >= 0 ? hourStart(day, lastHour) + HOUR : hourStart(day, 0);
    const { results: rows } = await env.DB.prepare(
      `SELECT id, url, title, source_id, image, published_at FROM articles
       WHERE published_at >= ? AND published_at <= ? AND source_id IN (${GENERAL_IDS.map(() => '?').join(',')})
       ORDER BY published_at DESC LIMIT 80`,
    )
      .bind(pendingSince, now + 10 * MIN, ...GENERAL_IDS)
      .all<ArticleLite>();
    pending = rows.map(toApi);
  }

  const total = reports.reduce((n, r) => n + r.count, 0) + pending.length;
  return { day, today: day === parisDay(now), total, reports, articles, pending, pendingSince };
}
