// Onglet « Aujourd'hui » : chaque heure (heure de Paris), toutes les infos de la presse générale
// et des indépendants, classées par thème avec une phrase de synthèse par thème.
// Une heure est analysée 20 min après sa fin (le temps que les flux arrivent) ; une seule analyse
// par passage du cron (toutes les 5 min), ce qui rattrape aussi les heures manquées.
import { generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import { GENERAL_IDS, SOURCES_BY_ID } from './sources.ts';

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

export interface HourTheme {
  key: string;
  label: string;
  summary: string;
  articles: string[]; // ids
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

// ---------- Heure de Paris ----------

function parisFields(ms: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** Décalage Paris − UTC (ms) à l'instant donné. */
function offset(ms: number): number {
  const f = parisFields(ms);
  return Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s) - Math.floor(ms / 1000) * 1000;
}

export function parisDay(ms: number): string {
  const f = parisFields(ms);
  return `${f.y}-${String(f.mo).padStart(2, '0')}-${String(f.d).padStart(2, '0')}`;
}

export function parisHour(ms: number): number {
  return parisFields(ms).h;
}

/** Instant UTC du début de l'heure `hour` du jour `day` (heure de Paris), changements d'heure compris. */
export function hourStart(day: string, hour: number): number {
  const [y, mo, d] = day.split('-').map(Number);
  const naive = Date.UTC(y, mo - 1, d, hour);
  let t = naive - offset(naive);
  t = naive - offset(t);
  return t;
}

export function previousDay(day: string): string {
  return parisDay(hourStart(day, 12) - 24 * HOUR);
}

// ---------- Génération ----------

interface Row {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  published_at: number;
}

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 80);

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
- international : tout ce qui se passe à l'étranger (guerres, diplomatie, politique d'autres pays, catastrophes à l'étranger)
- economie : entreprises, emploi, consommation, marchés, fiscalité, immobilier
- societe : faits divers, justice, éducation, santé, social, religion, sécurité en France
- environnement : climat, énergie, biodiversité, agriculture, pollution
- sciences : sciences, technologies, numérique, intelligence artificielle, espace
- culture : culture, médias, livres, cinéma, musique, sport, jeux
- autre : uniquement si aucun thème ne convient

1. "classement" : donne le thème de CHAQUE identifiant (${ids.length} identifiants, de ${ids[0]} à ${ids[ids.length - 1]}, aucun oubli).
2. "resumes" : pour chaque thème utilisé, une phrase (deux au maximum) qui résume ses informations, y compris les plus mineures.
3. "headline" : une phrase qui résume l'heure, sans mentionner l'heure.

Réponds avec ce JSON exact :
{"headline":"…","classement":{"a1":"politique","a2":"international"},"resumes":{"politique":"…","international":"…"}}`;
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
      themes: [{ key: 'autre', label: 'Les infos', summary: '', articles: rows.map((r) => r.id) }],
      model: null,
    };
  } else {
    const lines = rows
      .map((r, i) => `a${i + 1} | ${SOURCES_BY_ID.get(r.source_id)?.name ?? r.source_id} | ${r.title}${r.summary ? ` — ${clip(r.summary, 140)}` : ''}`)
      .join('\n');
    const shortIds = rows.map((_, i) => `a${i + 1}`);
    const { text, model } = await generate(env, SYSTEM, prompt(lines, hour, shortIds), 2500);
    const raw = parseJsonLoose<{ headline?: unknown; classement?: Record<string, unknown>; resumes?: Record<string, unknown> }>(text);
    const idOf = new Map(rows.map((r, i) => [`a${i + 1}`, r.id]));
    const byKey = new Map<string, HourTheme>();
    const used = new Set<string>();
    const label = (k: string) => THEMES.find(([x]) => x === k)![1];
    for (const [short, themeRaw] of Object.entries(raw.classement && typeof raw.classement === 'object' ? raw.classement : {})) {
      const id = idOf.get(short.trim());
      if (!id || used.has(id)) continue;
      const key = THEME_KEYS.has(String(themeRaw).trim().toLowerCase()) ? String(themeRaw).trim().toLowerCase() : 'autre';
      used.add(id);
      const cur = byKey.get(key) ?? { key, label: label(key), summary: '', articles: [] };
      cur.articles.push(id);
      byKey.set(key, cur);
    }
    const resumes = raw.resumes && typeof raw.resumes === 'object' ? raw.resumes : {};
    for (const [k, t] of byKey) {
      const s = resumes[k];
      if (typeof s === 'string') t.summary = clip(s.trim(), 400);
    }
    // Rien ne se perd : une info oubliée par l'IA va dans « Autres »
    const leftover = rows.filter((r) => !used.has(r.id)).map((r) => r.id);
    if (leftover.length) {
      const other = byKey.get('autre') ?? { key: 'autre', label: 'Autres', summary: '', articles: [] };
      other.articles.push(...leftover);
      byKey.set('autre', other);
    }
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

  const { results } = await env.DB.prepare('SELECT day, hour FROM hourly_reports WHERE day IN (?, ?)')
    .bind(today, yesterday)
    .all<{ day: string; hour: number }>();
  const done = new Set(results.map((r) => `${r.day}:${r.hour}`));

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
