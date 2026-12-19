// Onglet « Aujourd'hui », vue « Sujets » : après chaque rapport horaire, ses brèves sont rangées dans
// les sujets suivis depuis minuit (« Mobilisation du 19 décembre », « Séisme au Gansu »…). Un sujet est
// une affaire précise qui s'enrichit d'heure en heure. Un appel Workers AI (gratuit) par heure, réservé
// aux brèves importantes ou reprises par plusieurs médias ; les autres sont rangées par ressemblance.
//
// « Le point » : aux heures choisies par chaque téléphone, une notification avec les sujets importants
// apparus ou mis à jour depuis le point précédent (aucun appel IA : les sujets sont déjà prêts).
import { buildStories, isMajor, type Story, type StoryMeta } from '../../shared/stories.ts';
import { geminiBudget, generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import type { HourReport } from './hourly.ts';
import { sendPush, type PushEnv } from './push.ts';
import { clip, hourStart, normText, parisDay, parisFields, previousDay } from './util.ts';

export interface DayStory {
  id: string;
  title: string;
  theme: string;
}

const MIN = 60_000;

/** Sujets proposés à l'IA (les plus importants et les plus récents) : le prompt reste court. */
const CONTEXT_MAX = 60;

const SYSTEM =
  "Tu suis l'actualité d'une journée pour un lecteur français : tu ranges chaque nouvelle brève dans le bon sujet. " +
  'Tu réponds uniquement avec un objet JSON valide.';

export function storyPrompt(ctx: string, lines: string, hour: number): string {
  return `Sujets déjà suivis aujourd'hui (identifiant | thème | titre) :
${ctx || "(aucun pour l'instant)"}

Brèves de ${hour} h (identifiant | thème | texte) :
${lines}

Pour chaque brève, donne son sujet :
- l'identifiant d'un sujet suivi si la brève parle de la même affaire précise (suite, réaction, rebondissement, nouveau bilan) ;
- sinon un titre court pour un nouveau sujet, précédé de « + » : 6 mots au plus, précis et factuel (« + Séisme au Gansu », « + Procès de Vincent Bolloré », « + Mobilisation du 19 décembre »).
Un sujet est une affaire précise, jamais une rubrique : « Politique française », « Faits divers », « International », « Guerre » sont interdits.
Plusieurs brèves de cette liste sur la même nouvelle affaire : exactement le même titre.
Dans le doute, crée un nouveau sujet : deux sujets proches valent mieux qu'un sujet qui mélange deux affaires.

Réponds avec ce JSON exact : {"b1":"s4","b2":"+ Séisme au Gansu","b3":"+ Séisme au Gansu"}`;
}

// ---------- Rangement (fonctions pures, testées) ----------

const STOP = new Set(['dans', 'pour', 'avec', 'apres', 'avant', 'contre', 'sans', 'sous', 'entre', 'plus', 'leur', 'leurs', 'cette', 'selon', 'depuis', 'vers']);
const sig = (s: string) => new Set(normText(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)));

/** Titres de rubrique : interdits comme sujets, ils mélangeraient des affaires sans rapport. */
const GENERIC =
  /^(la |le |les )?(politique( francaise)?|international|monde|france|economie|societe|faits divers|divers|actualites?|culture|sports?|environnement|sciences?|justice|guerres?|autres?|infos?)$/;

/** Deux titres de sujet quasi identiques. */
export function sameTitle(a: string, b: string): boolean {
  if (normText(a) === normText(b)) return true;
  const wa = sig(a);
  const wb = sig(b);
  const inter = [...wa].filter((w) => wb.has(w)).length;
  return inter >= 2 && inter / Math.min(wa.size, wb.size) >= 0.8;
}

/** Sujet dont le titre se retrouve dans le texte d'une brève (pour les brèves rangées sans IA). */
export function matchStory(text: string, stories: DayStory[]): DayStory | null {
  const wt = sig(text);
  let best: DayStory | null = null;
  let bestScore = 0;
  for (const s of stories) {
    const ws = sig(s.title);
    if (ws.size < 2) continue;
    const inter = [...ws].filter((w) => wt.has(w)).length;
    const score = inter / ws.size;
    if (inter >= 2 && score >= 0.6 && score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

/** Mots trop courants pour relier deux textes (en plus des mots vides). */
const COMMON = new Set(
  ('avoir etre fait faire tout tous toute toutes sont sera aussi encore premier premiere nouveau nouvelle nouvelles ' +
    'france francais francaise annee jour jours mois heure heures millions milliards euros dollars president presidente ' +
    'gouvernement ministre ministres pays monde etat etats selon plusieurs')
    .split(' '),
);

/** Mots significatifs d'un texte, sigles compris (BCE, LFI, ARS…). */
function keyWords(s: string): Set<string> {
  const out = new Set([...sig(s)].filter((w) => !COMMON.has(w)));
  for (const m of s.match(/\b[A-Z]{2,5}\b/g) ?? []) out.add(m.toLowerCase());
  return out;
}

/**
 * Garde-fou contre les rapprochements erronés de l'IA : la brève doit partager au moins un mot
 * significatif avec le sujet (titre et infos précédentes). Dans le doute, un nouveau sujet.
 */
export function related(text: string, context: string): boolean {
  const ctx = keyWords(context);
  return [...keyWords(text)].some((w) => ctx.has(w));
}

/**
 * Applique la réponse de l'IA : chaque brève reçoit un sujet existant ou un nouveau sujet.
 * Réponse absente, titre de rubrique ou rapprochement sans mot commun : nouveau sujet.
 * `contextOf` : titre et infos déjà parues d'un sujet existant.
 */
export function placeBreves(
  raw: Record<string, unknown>,
  breves: { text: string; theme: string }[],
  known: DayStory[],
  nextId: () => string,
  contextOf: (id: string) => string = (id) => known.find((s) => s.id === id)?.title ?? '',
): { assign: string[]; created: DayStory[] } {
  const all = [...known];
  const ids = new Set(known.map((s) => s.id));
  const created: DayStory[] = [];
  const assign = breves.map((b, i) => {
    const v = typeof raw[`b${i + 1}`] === 'string' ? (raw[`b${i + 1}`] as string).trim() : '';
    const id = v.toLowerCase();
    if (ids.has(id) && related(b.text, contextOf(id) || all.find((s) => s.id === id)?.title || '')) return id;
    let title = /^s\d+$/.test(id) ? '' : v.replace(/^\+\s*/, '').replace(/^[«"“\s]+|[»"”.\s]+$/g, '');
    if (title.length < 3 || GENERIC.test(normText(title))) title = b.text;
    title = clip(title, 70);
    const same = all.find((s) => sameTitle(s.title, title));
    if (same) return same.id;
    const st = { id: nextId(), title, theme: b.theme };
    all.push(st);
    created.push(st);
    ids.add(st.id);
    return st.id;
  });
  return { assign, created };
}

// ---------- Rangement d'une heure ----------

interface ReportRow {
  hour: number;
  created_at: number;
  data: string;
}

async function loadDay(env: DigestEnv, day: string) {
  const [{ results: rows }, { results: metaRows }] = await Promise.all([
    env.DB.prepare('SELECT hour, created_at, data FROM hourly_reports WHERE day = ? ORDER BY hour ASC').bind(day).all<ReportRow>(),
    env.DB.prepare('SELECT id, title, theme FROM day_stories WHERE day = ?').bind(day).all<DayStory>(),
  ]);
  const reports = rows.map((r) => ({ createdAt: r.created_at, report: JSON.parse(r.data) as HourReport }));
  return { reports, known: metaRows };
}

const metaOf = (known: DayStory[]): Record<string, StoryMeta> => Object.fromEntries(known.map((s) => [s.id, { title: s.title, theme: s.theme }]));

/**
 * Fournisseur du rangement par sujet : Gemini (plus fiable pour reconnaître une même affaire) tant que
 * le budget le permet, en gardant 8 appels par jour d'avance pour les résumés du jour ; sinon Workers AI.
 */
async function storiesAiEnv(env: DigestEnv): Promise<DigestEnv> {
  const workersFirst: DigestEnv = { ...env, AI_FORCE: 'workers-first', GEMINI_KEEP: 8 };
  if (env.STORIES_AI !== 'gemini' || env.AI_FORCE) return workersFirst;
  const b = await geminiBudget(env);
  if (!b.available || b.callsToday >= b.maxCallsPerDay - 8) return workersFirst;
  return { ...env, GEMINI_ROLE: 'primary' };
}

async function storyHour(
  env: DigestEnv,
  day: string,
  target: { createdAt: number; report: HourReport },
  others: HourReport[],
  known: DayStory[],
  now: number,
  dry = false,
): Promise<{ line: string; created: DayStory[] }> {
  const report = target.report;
  let n = Math.max(0, ...known.map((s) => Number(s.id.slice(1)) || 0));
  const nextId = () => `s${++n}`;

  // Contexte : sujets déjà suivis (importants d'abord, puis les plus récents)
  const stories = buildStories(others, metaOf(known));
  const ctxList = [...stories.filter((s) => s.top), ...stories.filter((s) => !s.top).sort((a, b) => b.lastAt - a.lastAt)].slice(0, CONTEXT_MAX);
  const ctx = ctxList.map((s) => `${s.id} | ${s.theme} | ${s.title}`).join('\n');

  const flat = report.themes.flatMap((th) => (th.breves ?? []).map((b) => ({ b, theme: th.key })));
  // L'IA range les brèves importantes ou reprises par plusieurs médias ; les autres, par ressemblance
  const forAi = flat.filter((x) => x.b.top || x.b.articles.length >= 2);
  let raw: Record<string, unknown> = {};
  let model = 'sans IA';
  if (forAi.length) {
    const lines = forAi.map((x, i) => `b${i + 1} | ${x.theme} | ${x.b.text}`).join('\n');
    try {
      const r = await generate(await storiesAiEnv(env), SYSTEM, storyPrompt(ctx, lines, report.hour), 1200);
      raw = parseJsonLoose<Record<string, unknown>>(r.text);
      model = r.model;
    } catch (e) {
      console.warn(`[sujets] ${day} ${report.hour}h sans IA : ${e instanceof Error ? e.message : e}`);
    }
  }
  const contexts = new Map(stories.map((s) => [s.id, `${s.title} ${s.updates.map((u) => u.text).join(' ')}`]));
  const placed = placeBreves(
    raw,
    forAi.map((x) => ({ text: x.b.text, theme: x.theme })),
    known,
    nextId,
    (id) => contexts.get(id) ?? known.find((s) => s.id === id)?.title ?? '',
  );
  forAi.forEach((x, i) => (x.b.s = placed.assign[i]));
  const all = [...known, ...placed.created];
  const created = [...placed.created];
  for (const x of flat) {
    if (x.b.s) continue;
    const m = matchStory(x.b.text, all);
    if (m) x.b.s = m.id;
    else {
      const st = { id: nextId(), title: clip(x.b.text, 70), theme: x.theme };
      all.push(st);
      created.push(st);
      x.b.s = st.id;
    }
  }
  report.storied = true;
  const line = `${day} ${report.hour}h : ${flat.length} brèves, ${created.length} nouveaux sujets (${model})`;
  if (dry) return { line, created };

  const ins = env.DB.prepare('INSERT OR REPLACE INTO day_stories (day, id, title, theme, created_at) VALUES (?, ?, ?, ?, ?)');
  await env.DB.batch([
    ...created.map((s) => ins.bind(day, s.id, s.title, s.theme, now)),
    // Seulement si le rapport n'a pas été régénéré entre-temps
    env.DB.prepare('UPDATE hourly_reports SET data = ? WHERE day = ? AND hour = ? AND created_at = ?').bind(
      JSON.stringify(report),
      day,
      report.hour,
      target.createdAt,
    ),
  ]);
  return { line, created };
}

/**
 * Appelé par le cron : range les heures analysées mais pas encore classées par sujet, dans l'ordre
 * chronologique (au plus `max` heures par passage). La veille : seulement les dernières heures,
 * analysées après minuit.
 */
export async function runStories(env: DigestEnv, now: number, max = 2, onlyDay?: string): Promise<string[]> {
  const today = parisDay(now);
  const out: string[] = [];
  for (const day of onlyDay ? [onlyDay] : [previousDay(today), today]) {
    const { reports, known } = await loadDay(env, day);
    for (const target of reports) {
      if (out.length >= max) return out;
      const r = target.report;
      if (r.storied || !r.themes.length) continue;
      if (!onlyDay && day !== today && r.hour < 22) continue;
      const others = reports.filter((x) => x !== target && x.report.storied).map((x) => x.report);
      const { line, created } = await storyHour(env, day, target, others, known, now);
      out.push(line);
      // les nouveaux sujets de cette heure servent de contexte à la suivante
      known.push(...created);
    }
  }
  await env.DB.prepare('DELETE FROM day_stories WHERE day < ?').bind(parisDay(now - 8 * 24 * 60 * MIN)).run();
  return out;
}

/**
 * Réparation sans IA (administration) : applique le garde-fou `related` aux brèves déjà rangées.
 * Une brève sans aucun mot commun avec son sujet (titre et infos précédentes) devient un sujet à part.
 */
export function repairAssignments(
  reports: HourReport[],
  known: DayStory[],
  nextId: () => string,
): { changed: Set<HourReport>; created: DayStory[] } {
  const titles = new Map(known.map((s) => [s.id, s.title]));
  const contexts = new Map<string, string>();
  const changed = new Set<HourReport>();
  const created: DayStory[] = [];
  for (const r of [...reports].sort((a, b) => a.hour - b.hour)) {
    for (const th of r.themes) {
      for (const b of th.breves ?? []) {
        if (!b.s) continue;
        const ctx = contexts.get(b.s);
        // Première brève du sujet, ou suite plausible : on garde
        if (ctx === undefined || related(b.text, ctx)) {
          contexts.set(b.s, `${ctx ?? titles.get(b.s) ?? ''} ${b.text}`);
          continue;
        }
        const st = { id: nextId(), title: clip(b.text, 70), theme: th.key };
        created.push(st);
        contexts.set(st.id, b.text);
        b.s = st.id;
        changed.add(r);
      }
    }
  }
  return { changed, created };
}

export async function repairStories(env: DigestEnv, day: string, now: number): Promise<string> {
  const { reports, known } = await loadDay(env, day);
  let n = Math.max(0, ...known.map((s) => Number(s.id.slice(1)) || 0));
  const { changed, created } = repairAssignments(
    reports.map((x) => x.report),
    known,
    () => `s${++n}`,
  );
  if (!changed.size) return `${day} : rien à réparer`;
  const ins = env.DB.prepare('INSERT OR REPLACE INTO day_stories (day, id, title, theme, created_at) VALUES (?, ?, ?, ?, ?)');
  await env.DB.batch([
    ...created.map((st) => ins.bind(day, st.id, st.title, st.theme, now)),
    ...reports
      .filter((x) => changed.has(x.report))
      .map((x) =>
        env.DB.prepare('UPDATE hourly_reports SET data = ? WHERE day = ? AND hour = ? AND created_at = ?').bind(
          JSON.stringify(x.report),
          day,
          x.report.hour,
          x.createdAt,
        ),
      ),
  ]);
  return `${day} : ${created.length} brèves détachées de leur sujet (${changed.size} heures)`;
}

/**
 * Essai à blanc (administration) : range toute une journée en mémoire, sans rien enregistrer,
 * comme si aucune heure n'avait encore été classée. Coûte un appel IA par heure.
 */
export async function previewStories(env: DigestEnv, day: string, now: number): Promise<{ lines: string[]; stories: Story[] }> {
  const { reports } = await loadDay(env, day);
  const known: DayStory[] = [];
  const lines: string[] = [];
  for (const x of reports) {
    x.report.storied = false;
    for (const th of x.report.themes) for (const b of th.breves ?? []) delete b.s;
  }
  for (const target of reports) {
    if (!target.report.themes.length) continue;
    const others = reports.filter((x) => x !== target && x.report.storied).map((x) => x.report);
    const { line, created } = await storyHour(env, day, target, others, known, now, true);
    lines.push(line);
    known.push(...created);
  }
  return { lines, stories: buildStories(reports.map((x) => x.report), metaOf(known)) };
}

/** Sujets d'une journée (pour l'API /hourly) : titre et thème de chaque identifiant. */
export async function storyMeta(env: DigestEnv, day: string): Promise<Record<string, StoryMeta>> {
  const { results } = await env.DB.prepare('SELECT id, title, theme FROM day_stories WHERE day = ?').bind(day).all<DayStory>();
  return metaOf(results);
}

// ---------- « Le point » ----------

const POINT_MINUTE = 25; // après le rapport de l'heure précédente (analysé à H + 20 min)

interface PointDevice {
  token: string;
  points: string;
  hide: string;
  last_point: number;
}

const parseList = <T>(s: string): T[] => {
  try {
    const v = JSON.parse(s) as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

/** Média d'un article (identifiant « source:… » dans la base). */
async function sourcesOf(env: DigestEnv, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, source_id FROM articles WHERE id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<{ id: string; source_id: string }>();
    for (const r of results) out.set(r.id, r.source_id);
  }
  return out;
}

/** Sujets du jour, triés (importants, puis les plus repris, puis les plus récents). */
export async function dayStories(env: DigestEnv, day: string): Promise<Story[]> {
  const { reports, known } = await loadDay(env, day);
  const list = reports.map((x) => x.report);
  const ids = [...new Set(list.flatMap((r) => r.themes.flatMap((t) => t.articles)))];
  const src = await sourcesOf(env, ids);
  return buildStories(list, metaOf(known), (id) => src.get(id));
}

/** Contenu du point : sujets importants mis à jour depuis `since`, complétés par les grands sujets du jour. */
export function pointContent(stories: Story[], since: number, hide: string[], hour: number): { title: string; body: string } | null {
  const visible = stories.filter((s) => s.top && !hide.includes(s.theme));
  // Nouveautés d'abord (grands sujets en tête) ; moins de 3 : complété par les grands sujets du jour
  const fresh = visible.filter((s) => s.lastAt > since);
  const ranked = [...fresh.filter(isMajor), ...fresh.filter((s) => !isMajor(s))];
  const picked = fresh.length >= 3 ? ranked : [...new Set([...ranked, ...visible.filter(isMajor), ...visible])].slice(0, 3);
  const lines = picked.slice(0, 4).map((s) => `• ${s.title} — ${clip(s.updates[0]?.text ?? '', 90)}`);
  if (!lines.length) return null;
  return { title: `Le point de ${hour} h`, body: lines.join('\n') };
}

/** Appelé par le cron : envoie le point aux téléphones dont c'est l'heure (une fois par heure choisie). */
export async function runPoints(env: DigestEnv & PushEnv, now: number): Promise<string | null> {
  const f = parisFields(now);
  if (f.mi < POINT_MINUTE) return null;
  const day = parisDay(now);
  const slot = hourStart(day, f.h);
  const { results } = await env.DB.prepare("SELECT token, points, hide, last_point FROM push_devices WHERE points != '[]' AND last_point < ?")
    .bind(slot)
    .all<PointDevice>();
  const due = results.filter((d) => parseList<number>(d.points).includes(f.h));
  if (!due.length) return null;

  const stories = await dayStories(env, day);
  // Téléphones regroupés par préférences identiques : un même message pour chaque groupe
  const groups = new Map<string, PointDevice[]>();
  for (const d of due) {
    const key = `${d.points}|${d.hide}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  let sent = 0;
  for (const devices of groups.values()) {
    const hours = parseList<number>(devices[0].points).filter((h) => h < f.h);
    // Depuis le point précédent de la journée, sinon depuis 5 h du matin
    const since = hours.length ? hourStart(day, Math.max(...hours)) + POINT_MINUTE * MIN : hourStart(day, 5);
    const content = pointContent(stories, since, parseList<string>(devices[0].hide), f.h);
    const tokens = devices.map((d) => d.token);
    if (content) {
      const r = await sendPush(env, { ...content, channelId: 'point', data: { url: '/' } }, tokens);
      sent += r.sent;
    }
    const upd = env.DB.prepare('UPDATE push_devices SET last_point = ? WHERE token = ?');
    await env.DB.batch(tokens.map((t) => upd.bind(now, t)));
  }
  return `point de ${f.h} h : ${sent}/${due.length} téléphones`;
}
