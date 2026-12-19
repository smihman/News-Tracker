// Alertes info urgentes : à chaque passage du cron, on regroupe les titres des 2 dernières heures
// par sujet. Un sujet est soumis à l'IA s'il est repris par plusieurs médias (3, ou 2 avec un mot-clé
// d'urgence : attentat, séisme, démission…), puis de nouveau seulement si sa couverture double.
// L'IA (Workers AI, gratuit) décide s'il mérite une alerte : « majeur » ou « annonce ».
// Garde-fous : 6 alertes par jour au plus, la nuit (23 h → 7 h) seulement le niveau « majeur »,
// jamais deux alertes sur le même événement.
import { generate, parseJsonLoose } from './ai.ts';
import type { DigestEnv } from './digest.ts';
import { sendPush, serviceAccount, type PushEnv, type PushResult } from './push.ts';
import { GENERAL_IDS } from './sources.ts';
import { clip, hourStart, normText, parisDay, parisHour } from './util.ts';

export interface AlertEnv extends DigestEnv, PushEnv {
  ALERTS_MAX_PER_DAY?: string;
}

export type AlertLevel = 'majeur' | 'annonce';

export interface Alert {
  id: number;
  createdAt: number;
  level: AlertLevel;
  title: string;
  body: string;
  url: string | null;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const WINDOW = 2 * HOUR;
const MAX_CLUSTERS = 12;
export const ALERT_CHANNEL = 'alertes';

interface Row {
  id: string;
  source_id: string;
  url: string;
  title: string;
  summary: string | null;
  published_at: number;
}

// ---------- Regroupement par sujet (fonctions pures, testées) ----------

const STOP = new Set([
  'dans', 'pour', 'avec', 'apres', 'avant', 'contre', 'sans', 'sous', 'entre', 'plus', 'moins', 'leur', 'leurs',
  'cette', 'selon', 'comme', 'mais', 'tout', 'tous', 'toute', 'deux', 'trois', 'fait', 'faire', 'etre', 'avoir',
  'direct', 'video', 'info', 'infos', 'quoi', 'faut', 'savoir', 'retenir', 'ceux', 'celle', 'elle', 'elles', 'nous',
  'vous', 'sont', 'sera', 'veut', 'dont', 'chez', 'encore', 'depuis', 'pourquoi', 'comment', 'quand',
]);

export const titleWords = (s: string) => new Set(normText(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)));

/** Deux titres parlent du même fait : au moins 2 mots significatifs en commun, et la moitié du plus court. */
export function sameSubject(a: Set<string>, b: Set<string>): boolean {
  if (!a.size || !b.size) return false;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter >= 2 && inter / Math.min(a.size, b.size) >= 0.5;
}

/** Regroupe les éléments dont les titres parlent du même fait. */
export function clusterTitles<T extends { title: string }>(items: T[]): T[][] {
  const ws = items.map((i) => titleWords(i.title));
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) if (sameSubject(ws[i], ws[j])) parent[find(i)] = find(j);
  const groups = new Map<number, T[]>();
  items.forEach((it, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), it]);
  });
  return [...groups.values()];
}

// Mots d'urgence (titres normalisés : minuscules, sans accents). Préfixes : « terroris » → terroriste, terrorisme…
const URGENT_PREFIX = [
  'attentat', 'terroris', 'fusillade', 'tuerie', 'prise d otage', 'explosion', 'seisme', 'tremblement de terre',
  'tsunami', 'ouragan', 'cyclone', 'tornade', 'inondation', 'crash', 'deraill', 'effondrement', 'evacuation',
  'confinement', 'assassin', 'invasion', 'coup d etat', 'etat d urgence', 'couvre feu', 'greve generale',
  'epidemie', 'pandemie', 'demission', 'dissolution', 'referendum', 'motion de censure', 'renverse',
  'premier ministre', 'mort de', 'est mort', 'decede', 'deces de', 'a l age de', 'declare la guerre', 'panne geante',
];
const URGENT_WORDS = ['alerte', 'urgent', 'elu', 'elue', 'morts', 'victimes', 'blackout'];
const URGENT_RE = new RegExp(`\\b(?:${URGENT_PREFIX.join('|')})|\\b(?:${URGENT_WORDS.join('|')})\\b`);

export const isUrgentTitle = (title: string) => URGENT_RE.test(normText(title));

/**
 * Un sujet est soumis à l'IA s'il a des articles pas encore examinés et :
 * - jamais examiné : 3 médias, ou 2 avec un mot d'urgence ;
 * - déjà examiné avec N médias : quand il atteint 2 × N médias (l'événement prend de l'ampleur).
 */
export function isCandidate(sources: number, lastChecked: number, urgent: boolean): boolean {
  if (lastChecked === 0) return sources >= 3 || (urgent && sources >= 2);
  return sources >= 2 * lastChecked;
}

/** À l'étranger, une catastrophe ou un accident ne déclenche une alerte qu'au-delà de 100 morts. */
export const foreignTooSmall = (lieu: unknown, type: unknown, bilan: unknown) =>
  lieu === 'etranger' && (type === 'catastrophe' || type === 'autre') && !(Number(bilan) >= 100);

/** Nuit (23 h → 7 h à Paris) : seules les alertes « majeur » partent. */
export const allowedAtHour = (level: AlertLevel, hour: number) => level === 'majeur' || (hour >= 7 && hour < 23);

// ---------- Détection ----------

const SYSTEM =
  "Tu es le rédacteur en chef d'une application d'information française et tu décides des alertes envoyées sur le téléphone des lecteurs. " +
  'Tu es très sélectif : une alerte inutile fait désinstaller l\'application. Strictement factuel. Tu réponds uniquement avec un objet JSON valide.';

function prompt(lines: string, recent: string[]): string {
  return `Sujets apparus ces deux dernières heures (numéro | nombre de médias | titres) :

${lines}

Alertes déjà envoyées ces dernières 24 h (ne jamais renvoyer le même événement, même avec d'autres mots) :
${recent.length ? recent.map((r) => `- ${r}`).join('\n') : '- aucune'}

Une alerte n'est justifiée que pour :
- niveau "majeur" : en France, attentat ou attaque, catastrophe ou accident grave avec des victimes, consigne de sécurité ou événement qui change immédiatement la vie des Français (confinement, grève générale, panne géante…), chute ou démission du gouvernement, dissolution de l'Assemblée ; mort d'une personnalité de tout premier plan ; déclenchement ou escalade majeure d'une guerre.
  À l'étranger, seulement un événement historique : attentat de masse, catastrophe avec plus de 100 morts, guerre entre États, coup d'État dans un grand pays. Pas d'alerte pour une catastrophe ou un état d'urgence à l'étranger de moindre ampleur.
- niveau "annonce" : grande annonce politique ou économique d'ampleur nationale qui vient d'être faite ou décidée (nomination d'un Premier ministre, adoption ou rejet d'une loi majeure, résultat d'une élection nationale, décision majeure de la BCE ou du gouvernement…), décision de justice historique.
Jamais d'alerte pour : analyse, opinion, petite phrase, sondage, débat, fait divers sans portée nationale, sport (sauf événement historique), suite ou réaction à un événement déjà alerté, événement seulement annoncé ou prévu.
La plupart du temps, aucun sujet ne mérite d'alerte : réponds alors avec une liste vide.

Pour chaque alerte : "titre" = 60 caractères au plus, factuel, sans point final ; "texte" = une phrase factuelle de 25 mots au plus qui dit l'essentiel (qui, quoi, où, bilan s'il est connu), uniquement d'après les titres fournis ; "lieu" = "france" ou "etranger" ; "type" = "attentat", "catastrophe", "guerre", "politique", "deces", "economie" ou "autre" ; "bilan" = nombre de morts indiqué dans les titres (0 si aucun).

Réponds avec ce JSON exact :
{"alertes":[{"n":1,"niveau":"majeur","titre":"…","texte":"…","lieu":"france","type":"attentat","bilan":0}]}`;
}

export interface AlertRun {
  candidates: number;
  decided: { level: AlertLevel; title: string; body: string; sources: number; sent?: PushResult; skipped?: string }[];
  model?: string;
  /** essais à blanc : les sujets soumis à l'IA */
  subjects?: string[];
}

/**
 * Appelé par le cron. N'appelle l'IA que s'il y a un sujet candidat, et seulement si des
 * téléphones sont inscrits (sinon personne à prévenir). `dry` : examen sans rien envoyer ni enregistrer.
 */
export async function runAlerts(
  env: AlertEnv,
  now: number,
  opts: { dry?: boolean; windowMs?: number } = {},
): Promise<AlertRun | null> {
  // Fenêtre élargie : uniquement pour les essais à blanc
  const window = opts.dry && opts.windowMs ? opts.windowMs : WINDOW;
  if (!opts.dry) {
    if (!serviceAccount(env)) return null;
    const dev = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE alerts = 1').first<{ n: number }>();
    if (!dev?.n) return null;
  }

  const { results: rows } = await env.DB.prepare(
    `SELECT id, source_id, url, title, summary, published_at FROM articles
     WHERE published_at >= ? AND published_at <= ? AND source_id IN (${GENERAL_IDS.map(() => '?').join(',')})
     ORDER BY published_at ASC LIMIT 300`,
  )
    .bind(now - window, now + 10 * MIN, ...GENERAL_IDS)
    .all<Row>();
  if (!rows.length) return { candidates: 0, decided: [] };

  const { results: checkedRows } = await env.DB.prepare('SELECT article_id, sources FROM alert_checked WHERE checked_at >= ?')
    .bind(now - 2 * WINDOW)
    .all<{ article_id: string; sources: number }>();
  const checked = new Map(checkedRows.map((r) => [r.article_id, r.sources]));

  const { results: recentAlerts } = await env.DB.prepare('SELECT created_at, title, body, article_ids FROM alerts WHERE created_at >= ?')
    .bind(now - 24 * HOUR)
    .all<{ created_at: number; title: string; body: string; article_ids: string }>();
  const alerted = new Set(recentAlerts.flatMap((a) => JSON.parse(a.article_ids) as string[]));

  const subjects = clusterTitles(rows)
    .map((items) => {
      const sources = new Set(items.map((r) => r.source_id)).size;
      const fresh = items.filter((r) => !checked.has(r.id));
      const lastChecked = Math.max(0, ...items.map((r) => checked.get(r.id) ?? 0));
      return { items, sources, fresh, lastChecked, urgent: fresh.some((r) => isUrgentTitle(r.title)) };
    })
    .filter((s) => s.fresh.length && !s.items.some((r) => alerted.has(r.id)) && isCandidate(s.sources, s.lastChecked, s.urgent))
    .sort((a, b) => b.sources - a.sources)
    .slice(0, MAX_CLUSTERS);
  if (!subjects.length) return { candidates: 0, decided: [] };

  const lines = subjects
    .map((s, i) => {
      const titles = [...new Map(s.items.map((r) => [r.source_id, r.title])).values()].slice(0, 4);
      const ctx = s.items.find((r) => r.summary)?.summary;
      return `${i + 1} | ${s.sources} médias | ${titles.join(' / ')}${ctx ? ` — ${clip(ctx, 180)}` : ''}`;
    })
    .join('\n');

  let raw: {
    alertes?: { n?: unknown; niveau?: unknown; titre?: unknown; texte?: unknown; lieu?: unknown; type?: unknown; bilan?: unknown }[];
  } = {};
  let model: string | undefined;
  try {
    // Workers AI (gratuit) ; Gemini seulement si Workers AI est indisponible ou son quota épuisé
    const r = await generate({ ...env, AI_FORCE: 'workers-first', GEMINI_KEEP: 8 }, SYSTEM, prompt(lines, recentAlerts.map((a) => a.title)), 600);
    raw = parseJsonLoose(r.text);
    model = r.model;
  } catch (e) {
    // IA indisponible : les sujets seront réexaminés au prochain passage (rien n'est marqué)
    console.warn(`[alerte] IA indisponible : ${e instanceof Error ? e.message : e}`);
    return { candidates: subjects.length, decided: [] };
  }

  const run: AlertRun = { candidates: subjects.length, decided: [], model, subjects: opts.dry ? lines.split('\n') : undefined };
  const startOfDay = hourStart(parisDay(now), 0);
  let sentToday = recentAlerts.filter((a) => a.created_at >= startOfDay).length;
  const maxPerDay = Number(env.ALERTS_MAX_PER_DAY ?? '6') || 6;
  const hour = parisHour(now);
  const recentWords = recentAlerts.map((a) => titleWords(`${a.title} ${a.body}`));

  const picks = (Array.isArray(raw.alertes) ? raw.alertes : [])
    .map((a) => ({
      subject: subjects[Number(a?.n) - 1],
      level: a?.niveau === 'majeur' || a?.niveau === 'annonce' ? (a.niveau as AlertLevel) : null,
      title: typeof a?.titre === 'string' ? clip(a.titre.trim().replace(/\.$/, ''), 80) : '',
      body: typeof a?.texte === 'string' ? clip(a.texte.trim(), 200) : '',
      small: foreignTooSmall(a?.lieu, a?.type, a?.bilan),
    }))
    .filter((a) => a.subject && a.level && a.title && a.body)
    .sort((a, b) => Number(b.level === 'majeur') - Number(a.level === 'majeur'))
    .slice(0, 2);

  for (const p of picks) {
    const level = p.level!;
    const entry: AlertRun['decided'][number] = { level, title: p.title, body: p.body, sources: p.subject.sources };
    run.decided.push(entry);
    const words = titleWords(`${p.title} ${p.body}`);
    if (p.small) entry.skipped = 'étranger, ampleur limitée';
    else if (!allowedAtHour(level, hour)) entry.skipped = 'nuit';
    else if (sentToday >= maxPerDay) entry.skipped = 'plafond du jour';
    else if (recentWords.some((w) => sameSubject(w, words))) entry.skipped = 'déjà alerté';
    if (entry.skipped || opts.dry) continue;

    const first = p.subject.items[0];
    const ids = p.subject.items.map((r) => r.id);
    const ins = await env.DB.prepare(
      'INSERT INTO alerts (created_at, level, title, body, url, article_ids, sent) VALUES (?, ?, ?, ?, ?, ?, 0) RETURNING id',
    )
      .bind(now, level, p.title, p.body, first.url, JSON.stringify(ids))
      .first<{ id: number }>();
    entry.sent = await sendPush(env, {
      title: p.title,
      body: p.body,
      channelId: ALERT_CHANNEL,
      data: { url: '/', article: first.url, alert: String(ins?.id ?? '') },
    });
    await env.DB.prepare('UPDATE alerts SET sent = ? WHERE id = ?').bind(entry.sent.sent, ins?.id ?? 0).run();
    sentToday++;
    recentWords.push(words);
    console.log(`[alerte] ${level} « ${p.title} » → ${entry.sent.sent}/${entry.sent.devices} téléphones`);
  }

  if (!opts.dry) {
    // Sujets examinés : mémorisés avec leur nombre de médias (réexamen seulement si la couverture double)
    const mark = env.DB.prepare('INSERT OR REPLACE INTO alert_checked (article_id, checked_at, sources) VALUES (?, ?, ?)');
    await env.DB.batch(subjects.flatMap((s) => s.items.map((r) => mark.bind(r.id, now, s.sources))));
    await env.DB.prepare('DELETE FROM alert_checked WHERE checked_at < ?').bind(now - 24 * HOUR).run();
  }
  return run;
}

/** Dernières alertes (pour l'app et le site). */
export async function listAlerts(env: AlertEnv, now: number, days = 2): Promise<Alert[]> {
  const { results } = await env.DB.prepare(
    'SELECT id, created_at, level, title, body, url FROM alerts WHERE created_at >= ? ORDER BY created_at DESC LIMIT 30',
  )
    .bind(now - days * 24 * HOUR)
    .all<{ id: number; created_at: number; level: AlertLevel; title: string; body: string; url: string | null }>();
  return results.map((r) => ({ id: r.id, createdAt: r.created_at, level: r.level, title: r.title, body: r.body, url: r.url }));
}

