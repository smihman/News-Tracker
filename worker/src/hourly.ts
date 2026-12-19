// Onglet « Aujourd'hui » : chaque heure (heure de Paris), toutes les infos de la presse générale
// et des indépendants, classées par thème avec une phrase de synthèse par thème.
// Une heure est analysée 20 min après sa fin (le temps que les flux arrivent) ; une seule analyse
// par passage du cron (toutes les 5 min), ce qui rattrape aussi les heures manquées.
import { generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import { GENERAL_IDS, SOURCES_BY_ID } from './sources.ts';
import { storyMeta } from './stories.ts';
import { clip, hourStart, normText, parisDay, parisHour, previousDay } from './util.ts';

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
  /** info importante (affichée) ; sinon secondaire (repliée sous « + N autres »). Absent = ancien rapport. */
  top?: boolean;
  /** sujet du jour (vue « Sujets »), posé par stories.ts après le rapport */
  s?: string;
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
  /** brèves rangées par sujet (stories.ts) */
  storied?: boolean;
  /** fin de la période couverte (rapport de nuit : 1 h → 6 h) ; absent = une heure */
  endHour?: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DELAY_MS = 20 * MIN;

/** La nuit (1 h → 6 h, peu d'infos) : un seul rapport, rédigé à 6 h 20. Économise 4 appels IA par nuit. */
export const NIGHT_START = 1;
export const NIGHT_END = 6;
/** Nombre d'heures couvertes par le rapport qui commence à `hour`. */
export const spanOf = (hour: number) => (hour === NIGHT_START ? NIGHT_END - NIGHT_START : 1);
const inNight = (h: number) => h > NIGHT_START && h < NIGHT_END;

// ---------- Génération ----------

interface Row {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  published_at: number;
  fetched_at: number;
}

const norm = (s: string) => normText(s).slice(0, 80);
const SRC_IN = `source_id IN (${GENERAL_IDS.map(() => '?').join(',')})`;

/**
 * Articles du rapport de l'heure : ceux publiés dans l'heure, plus les « retardataires »,
 * c'est-à-dire publiés plus tôt mais arrivés (flux lu en retard) après le rapport de leur heure.
 * Sans ce rattrapage, ces articles n'apparaîtraient dans aucun rapport.
 */
async function hourRows(env: DigestEnv, day: string, hour: number, span = 1): Promise<Row[]> {
  const start = hourStart(day, hour);
  const end = start + span * HOUR;
  const { results } = await env.DB.prepare(
    `SELECT id, source_id, title, summary, published_at, fetched_at FROM articles
     WHERE published_at >= ? AND published_at < ? AND ${SRC_IN} ORDER BY published_at ASC LIMIT 200`,
  )
    .bind(start, end, ...GENERAL_IDS)
    .all<Row>();

  const { results: reps } = await env.DB.prepare(
    'SELECT day, hour, created_at FROM hourly_reports WHERE day IN (?, ?) AND NOT (day = ? AND hour = ?)',
  )
    .bind(day, previousDay(day), day, hour)
    .all<{ day: string; hour: number; created_at: number }>();
  let late: Row[] = [];
  if (reps.length) {
    const reportAt = new Map(reps.map((r) => [`${r.day}:${r.hour}`, r.created_at]));
    const lastGen = Math.max(...reps.map((r) => r.created_at));
    const { results: cand } = await env.DB.prepare(
      `SELECT id, source_id, title, summary, published_at, fetched_at FROM articles
       WHERE fetched_at > ? AND published_at < ? AND published_at >= ? AND ${SRC_IN} ORDER BY published_at ASC LIMIT 100`,
    )
      .bind(lastGen, start, start - 24 * HOUR, ...GENERAL_IDS)
      .all<Row>();
    late = cand.filter((r) => {
      const d = parisDay(r.published_at);
      const h = parisHour(r.published_at);
      // Heures de la nuit : couvertes par le rapport de 1 h (anciens jours : rapport de l'heure)
      const at = reportAt.get(`${d}:${h}`) ?? (inNight(h) ? reportAt.get(`${d}:${NIGHT_START}`) : undefined);
      return at !== undefined && at < r.fetched_at;
    });
  }

  // Même dépêche reprise par plusieurs médias : on garde la première
  const seen = new Set<string>();
  return [...results, ...late].filter((r) => {
    const k = norm(r.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const SYSTEM =
  "Tu es un journaliste de permanence qui tient le fil de l'actualité heure par heure, pour un lecteur français. " +
  "Strictement factuel, neutre et concis. Tu t'appuies UNIQUEMENT sur les titres et résumés fournis : aucun fait, chiffre ou nom inventé ou déduit. " +
  'Tu réponds uniquement avec un objet JSON valide.';

function prompt(lines: string, hour: number, ids: string[], span = 1): string {
  return `Voici des informations publiées entre ${hour} h et ${hour + span} h (identifiant | média (positionnement) | titre — résumé) :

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

Rédige un rapport factuel et exhaustif :
1. "classement" : donne le thème de CHAQUE identifiant (${ids.length} identifiants, de ${ids[0]} à ${ids[ids.length - 1]}, aucun oubli).
2. "breves" : une brève par événement = une phrase affirmative de 25 mots maximum qui énonce le fait : qui, quoi, où, et le chiffre clé s'il figure dans le titre ou le résumé.
   - Strictement factuel : rien qui ne soit dans le titre ou le résumé. Pas de question, pas de formule vague (« fait débat », « suscite des réactions », « un article analyse… », « un podcast revient sur… ») : dis ce qui est établi ou affirmé.
   - Citation : indique qui parle et ce qu'il affirme (« Donald Trump juge que… »), jamais une citation seule.
   - Opinion, éditorial, tribune, analyse : résume la thèse et attribue-la (« Pour Causeur, … », « Selon Libération, … »). Un jugement (« sous la pression de », « scandale », « dérive », « complicité ») n'est jamais présenté comme un fait.
   - "k" : le thème de la brève.
   - "p" : 1 si l'info est importante, 0 si elle est secondaire. Importante = ce qu'un lecteur doit savoir : décision ou annonce politique, économique ou judiciaire d'ampleur nationale ou internationale, conflit, attentat, catastrophe, mort d'une personnalité de premier plan, chiffre officiel majeur, fait repris par plusieurs médias. Secondaire = fait divers local, insolite, portrait, critique, conseil pratique, tribune ou analyse d'opinion, rebondissement mineur, sport hors grand événement. Sois sélectif : environ une brève sur trois est importante.
   - Plusieurs identifiants sur le même événement : une seule brève qui les regroupe.
   - Chaque identifiant figure dans une brève, même le plus mineur : rien ne doit être perdu.
3. "headline" : 2 ou 3 phrases factuelles (60 mots maximum au total) qui donnent les informations les plus importantes de ces brèves, de thèmes différents si possible, sans mentionner l'heure.

Réponds avec ce JSON exact :
{"headline":"…","classement":{"a1":"politique","a2":"international"},"breves":[{"t":"…","k":"politique","p":1,"ids":["a1","a4"]}]}`;
}

/** Au-delà de ce nombre d'infos, l'heure est traitée en plusieurs lots (l'IA en oublie moins). */
const CHUNK = 35;

type RawHour = {
  headline?: unknown;
  classement?: Record<string, unknown>;
  breves?: { t?: unknown; k?: unknown; p?: unknown; ids?: unknown }[];
};

const STOP = new Set(['dans', 'pour', 'avec', 'apres', 'contre', 'sans', 'sous', 'entre', 'plus', 'leur', 'leurs', 'cette', 'selon']);
const words = (s: string) => new Set(normText(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)));

// Garde-fous de classement, appliqués seulement quand l'IA ne donne pas de thème ou se trompe de façon nette
const KEYWORDS: [string, RegExp][] = [
  ['politique', /\b(gouvernement|ministre|assemblee|senat|depute|budget|49 3|motion|election|presidentielle|parti|rn|lfi|ps|macron|lecornu|maire|municipal)/],
  ['economie', /\b(prix|euros?|entreprise|emploi|chomage|inflation|bourse|carburant|salaire|banque|marche|croissance|dette|impot|taxe|retraite)/],
  ['societe', /\b(ehpad|ecole|college|lycee|universite|hopital|sante|police|gendarmerie|enquete|proces|tribunal|condamne|agression|violences|drogue|cocaine)/],
  ['environnement', /\b(climat|energie|biodiversite|pollution|agricult|eau|secheresse|incendie|cyclone)/],
  ['sciences', /\b(intelligence artificielle|ia|numerique|technolog|espace|science|recherche)/],
  ['culture', /\b(film|cinema|livre|roman|musique|concert|festival|exposition|musee|football|rugby|tennis|sport|match|jeu video)/],
];
const FRENCH_PLACES =
  /\b(paris|marseille|lyon|toulouse|lille|bordeaux|nantes|nice|strasbourg|montpellier|rennes|martinique|guadeloupe|mayotte|reunion|guyane|nouvelle caledonie|corse|bretagne|ile de france)\b/;

/** Thème déduit des mots-clés quand l'IA n'en donne pas. */
export function guessTheme(text: string): string {
  const t = normText(text);
  for (const [key, re] of KEYWORDS) if (re.test(t)) return key;
  return 'autre';
}

/** Une brève « internationale » qui se passe en France (ville, outre-mer) est reclassée en Société. */
export function fixTheme(key: string, text: string): string {
  if (key === 'international' && FRENCH_PLACES.test(normText(text))) return 'societe';
  return key;
}

/** Une info reprise par au moins 3 médias différents est importante, quoi qu'en dise l'IA. */
function isTop(p: unknown, ids: string[], srcOf: Map<string, string>): boolean {
  if (new Set(ids.map((id) => srcOf.get(id))).size >= 3) return true;
  return p === 1 || p === true || p === '1';
}

/** Deux brèves sur le même fait (lots différents) : on garde la première et on fusionne les articles. */
function sameEvent(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  const inter = [...wa].filter((w) => wb.has(w)).length;
  return inter / Math.max(1, Math.min(wa.size, wb.size)) >= 0.6;
}

export async function generateHour(env: DigestEnv, day: string, hour: number, now: number, save = true): Promise<HourReport> {
  const span = spanOf(hour);
  const rows = await hourRows(env, day, hour, span);
  const base = { day, hour, generatedAt: now, count: rows.length, ...(span > 1 ? { endHour: hour + span } : {}) };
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
          breves: rows.map((r) => ({ text: r.title, articles: [r.id], top: true })),
        },
      ],
      model: null,
    };
  } else {
    // Lots équilibrés de 35 infos au plus (ex. 46 infos → 23 + 23)
    const nChunks = Math.ceil(rows.length / CHUNK);
    const size = Math.ceil(rows.length / nChunks);
    const chunks = Array.from({ length: nChunks }, (_, c) => rows.slice(c * size, (c + 1) * size));

    const label = (k: string) => THEMES.find(([x]) => x === k)![1];
    const themeOf = new Map<string, string>();
    const srcOf = new Map(rows.map((r) => [r.id, r.source_id]));
    const byKey = new Map<string, HourTheme>();
    const used = new Set<string>();
    const headlines: string[] = [];
    let model: string | null = null;

    const add = (key: string, breve: HourBreve) => {
      // Même fait déjà rédigé (autre lot, éventuellement autre thème) : on fusionne les articles
      for (const th of byKey.values()) {
        const dup = th.breves!.find((b) => sameEvent(b.text, breve.text));
        if (dup) {
          dup.articles.push(...breve.articles);
          th.articles.push(...breve.articles);
          dup.top = dup.top || breve.top || isTop(0, dup.articles, srcOf);
          return;
        }
      }
      const cur = byKey.get(key) ?? { key, label: label(key), summary: '', articles: [], breves: [] };
      cur.breves!.push(breve);
      cur.articles.push(...breve.articles);
      byKey.set(key, cur);
    };
    const themeKey = (v: unknown) => {
      const k = String(v ?? '').trim().toLowerCase();
      return THEME_KEYS.has(k) ? k : null;
    };

    /** Un appel IA sur un lot ; renvoie les ids non couverts. */
    const runChunk = async (chunk: Row[]): Promise<Row[]> => {
      const lines = chunk
        .map((r, i) => {
          const s = SOURCES_BY_ID.get(r.source_id);
          // Le positionnement aide l'IA à repérer les cadrages d'opinion, à attribuer
          const who = s ? `${s.name} (${s.positionnement})` : r.source_id;
          return `a${i + 1} | ${who} | ${r.title}${r.summary ? ` — ${clip(r.summary, 220)}` : ''}`;
        })
        .join('\n');
      const shortIds = chunk.map((_, i) => `a${i + 1}`);
      // Workers AI (gratuit) ; Gemini seulement si Workers AI est indisponible ou son quota épuisé.
      // En cas d'échec, les infos gardent leur titre ; l'heure est retentée plus tard (voir runHourly).
      let raw: RawHour = {};
      try {
        const r = await generate({ ...env, AI_FORCE: 'workers-first', GEMINI_KEEP: 8 }, SYSTEM, prompt(lines, hour, shortIds, span), 3500);
        raw = parseJsonLoose(r.text);
        model = r.model;
      } catch (e) {
        console.warn(`[heure] ${day} ${hour}h, lot sans brèves : ${e instanceof Error ? e.message : e}`);
      }
      const rowOf = new Map(chunk.map((r, i) => [`a${i + 1}`, r]));

      // Thème de chaque article selon le classement de l'IA
      for (const [short, themeRaw] of Object.entries(raw.classement && typeof raw.classement === 'object' ? raw.classement : {})) {
        const row = rowOf.get(short.trim());
        const key = themeKey(themeRaw);
        if (row && key) themeOf.set(row.id, key);
      }
      // Brèves rédigées : thème indiqué dans la brève, sinon celui de son premier article
      for (const b of Array.isArray(raw.breves) ? raw.breves : []) {
        const text = typeof b?.t === 'string' ? clip(b.t.trim(), 260) : '';
        const ids = (Array.isArray(b?.ids) ? b.ids : [])
          .map((x) => rowOf.get(String(x).trim())?.id)
          .filter((x): x is string => !!x && !used.has(x));
        if (!text || !ids.length) continue;
        ids.forEach((x) => used.add(x));
        const k = themeKey(b.k) ?? themeOf.get(ids[0]) ?? guessTheme(text);
        add(fixTheme(k === 'autre' ? guessTheme(text) : k, text), { text, articles: ids, top: isTop(b.p, ids, srcOf) });
      }
      if (typeof raw.headline === 'string' && raw.headline.trim()) headlines.push(raw.headline.trim());
      return chunk.filter((r) => !used.has(r.id));
    };

    for (const chunk of chunks) await runChunk(chunk);

    // Rattrapage : les infos oubliées par l'IA sont renvoyées dans un petit appel dédié
    const missed = rows.filter((r) => !used.has(r.id));
    if (missed.length && model) await runChunk(missed);

    // Rien ne se perd : une info toujours absente y entre avec son titre d'origine
    for (const r of rows) {
      if (used.has(r.id)) continue;
      add(fixTheme(themeOf.get(r.id) ?? guessTheme(r.title), r.title), { text: r.title, articles: [r.id], top: false });
    }
    if (!model && byKey.has('autre')) byKey.get('autre')!.label = 'Les infos';

    const themes = THEMES.map(([k]) => byKey.get(k)).filter((t): t is HourTheme => !!t && t.articles.length > 0);
    // Dans chaque thème : les importantes d'abord, les plus reprises en tête
    for (const th of themes) th.breves!.sort((a, b) => Number(!!b.top) - Number(!!a.top) || b.articles.length - a.articles.length);

    // Plusieurs lots : une phrase de synthèse commune, rédigée à partir des brèves (petit appel)
    let headline = headlines[0] ?? rows[0].title;
    if (nChunks > 1 && model) {
      try {
        const tops = themes.flatMap((t) => t.breves!.filter((b) => b.top));
        const pool = tops.length >= 3 ? tops : themes.flatMap((t) => t.breves!.slice(0, 4));
        const list = pool
          .slice(0, 30)
          .map((b) => `- ${b.text}`)
          .join('\n');
        const r = await generate(
          { ...env, AI_FORCE: 'workers-first', GEMINI_KEEP: 8 },
          SYSTEM,
          `Voici les principales brèves d'une heure d'actualité :\n${list}\n\nÉcris 2 ou 3 phrases factuelles (60 mots maximum au total) qui donnent les informations les plus importantes, de thèmes différents si possible, sans mentionner l'heure. Réponds avec ce JSON exact : {"headline":"…"}`,
          400,
        );
        const h = parseJsonLoose<{ headline?: unknown }>(r.text).headline;
        if (typeof h === 'string' && h.trim()) headline = h.trim();
      } catch {
        /* on garde la synthèse du premier lot */
      }
    }

    report = { ...base, headline: clip(headline, 480), themes, model };
  }

  if (save)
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
    // Heures 2 → 5 : comprises dans le rapport de nuit (sauf jours déjà analysés heure par heure)
    if (inNight(hour) && !done.has(`${day}:${hour}`) && day === today) continue;
    const end = hourStart(day, hour) + spanOf(hour) * HOUR;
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
    const lastEnd = reports.length ? Math.max(...reports.map((r) => r.endHour ?? r.hour + 1)) : 0;
    pendingSince = hourStart(day, lastEnd);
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
  // Vue « Sujets » : titre et thème de chaque sujet (les brèves portent l'identifiant « s »)
  const stories = await storyMeta(env, day);
  return { day, today: day === parisDay(now), total, reports, articles, pending, pendingSince, stories };
}
