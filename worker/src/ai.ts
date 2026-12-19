// Appel d'un modèle de langage :
// - Workers AI (allocation gratuite quotidienne de Cloudflare) par défaut,
// - Gemini (Google AI Studio) si GEMINI_API_KEY est défini : en premier pour les résumés du jour
//   (DIGEST_AI = « gemini »), en secours ailleurs ; toujours sous plafond mensuel
//   GEMINI_BUDGET_EUR (dépense estimée et enregistrée dans D1, coupure à 90 % du plafond).
// Chaque appel renvoie et enregistre sa consommation de tokens.

import { parisDay } from './util.ts';

export interface AiEnv {
  AI: Ai;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  GEMINI_API_KEY?: string;
  /** clé d'un projet Google SANS facturation (offre gratuite) : essayée avant la clé payante */
  GEMINI_FREE_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** modèle Gemini de secours si le premier est saturé (défaut : gemini-flash-latest) */
  GEMINI_FALLBACK_MODEL?: string;
  /** « fallback » (défaut) : Gemini seulement si Workers AI échoue ; « primary » : Gemini d'abord */
  GEMINI_ROLE?: string;
  /** comparaison de modèles (/admin/compare) : chaque réponse réussie y est ajoutée */
  TRACE?: AiResult[];
  /** usage interne (tests) : forcer un fournisseur */
  AI_FORCE?: 'gemini' | 'workers' | 'workers-first';
  /** appels Gemini du jour à laisser libres (pour les résumés) quand Gemini ne sert que de secours */
  GEMINI_KEEP?: number;
  /** Prix Gemini en $ par million de tokens (entrée / sortie), pour le plafond de dépense */
  GEMINI_PRICE_IN?: string;
  GEMINI_PRICE_OUT?: string;
  /** Plafond mensuel Gemini en euros (coupé à 90 % par sécurité) ; 0 = Gemini désactivé */
  GEMINI_BUDGET_EUR?: string;
  /** Nombre maximum d'appels Gemini par jour (garde-fou contre une boucle) */
  GEMINI_MAX_CALLS_PER_DAY?: string;
  /** Conversion pour le plafond (volontairement un peu haute : on surestime la dépense) */
  EUR_PER_USD?: string;
  /** Base D1 : nécessaire au suivi de la dépense */
  DB?: D1Database;
}

export interface AiUsage {
  tokensIn: number;
  tokensOut: number;
  /** estimation en dollars (Gemini : GEMINI_PRICE_* ; Workers AI : 0, allocation gratuite) */
  costUsd: number;
  /** Workers AI : neurones consommés (chiffre de Cloudflare, sinon estimé au tarif publié) */
  neurons?: number;
}

export interface AiResult {
  text: string;
  model: string;
  usage: AiUsage | null;
  ms: number;
}

/** Quota gratuit Workers AI épuisé jusqu'à cet instant (mémoire de l'instance, remis à zéro à 00 h UTC). */
let workersQuotaUntil = 0;

/** Modèles Workers AI dont on coupe la réflexion interne (chat_template_kwargs.enable_thinking). */
const THINKING_MODELS = /gemma-4|glm-|qwen3/;
const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const DEFAULT_FALLBACK = '@cf/mistralai/mistral-small-3.1-24b-instruct';

/** Tarifs Workers AI publiés (neurones par million de tokens, entrée / sortie) : estimation si Cloudflare ne les donne pas. */
const NEURON_RATES: [RegExp, number, number][] = [
  [/gemma-4-26b/, 9091, 27273],
  [/mistral-small-3\.1/, 31876, 50488],
  [/llama-3\.3-70b/, 26668, 204805],
  [/glm-4\.7-flash/, 5500, 36400],
];
function estimateNeurons(model: string, i: number, o: number): number {
  const r = NEURON_RATES.find(([re]) => re.test(model));
  return r ? (i * r[1] + o * r[2]) / 1e6 : 0;
}

function usage(tokensIn: number | undefined, tokensOut: number | undefined, priceIn = 0, priceOut = 0): AiUsage | null {
  if (!tokensIn && !tokensOut) return null;
  const i = tokensIn ?? 0;
  const o = tokensOut ?? 0;
  return { tokensIn: i, tokensOut: o, costUsd: Math.round(((i * priceIn + o * priceOut) / 1e6) * 1e6) / 1e6 };
}

// ---------- Plafond de dépense Gemini ----------

const num = (v: string | undefined, def: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : def;
};

function periods(now = Date.now()): { month: string; day: string } {
  const day = parisDay(now);
  return { month: day.slice(0, 7), day };
}

export interface GeminiBudget {
  month: string;
  budgetEur: number;
  /** seuil de coupure effectif (90 % du budget) */
  cutoffEur: number;
  spentEur: number;
  spentUsd: number;
  callsToday: number;
  maxCallsPerDay: number;
  callsMonth: number;
  tokensInMonth: number;
  tokensOutMonth: number;
  available: boolean;
  reason: string | null;
}

/** État du budget Gemini du mois en cours (heure de Paris). */
export async function geminiBudget(env: AiEnv): Promise<GeminiBudget> {
  const { month, day } = periods();
  const budgetEur = num(env.GEMINI_BUDGET_EUR, 5);
  const maxCallsPerDay = num(env.GEMINI_MAX_CALLS_PER_DAY, 20);
  const eurPerUsd = num(env.EUR_PER_USD, 0.95);
  type Row = { period: string; calls: number; tokens_in: number; tokens_out: number; cost_usd: number };
  const rows = env.DB
    ? (
        await env.DB.prepare("SELECT period, calls, tokens_in, tokens_out, cost_usd FROM ai_spend WHERE provider = 'gemini' AND period IN (?, ?)")
          .bind(month, day)
          .all<Row>()
      ).results
    : [];
  const m = rows.find((r) => r.period === month);
  const d = rows.find((r) => r.period === day);
  const spentUsd = m?.cost_usd ?? 0;
  const spentEur = Math.round(spentUsd * eurPerUsd * 10000) / 10000;
  const cutoffEur = budgetEur * 0.9;
  const callsToday = d?.calls ?? 0;

  let reason: string | null = null;
  if (!env.GEMINI_API_KEY) reason = 'clé GEMINI_API_KEY absente';
  else if (!env.DB) reason = 'suivi de dépense indisponible';
  else if (budgetEur <= 0) reason = 'Gemini désactivé (budget 0)';
  else if (spentEur >= cutoffEur) reason = `budget du mois atteint (${spentEur.toFixed(2)} € / ${budgetEur} €)`;
  else if (callsToday >= maxCallsPerDay) reason = `plafond de ${maxCallsPerDay} appels/jour atteint`;

  return {
    month,
    budgetEur,
    cutoffEur,
    spentEur,
    spentUsd,
    callsToday,
    maxCallsPerDay,
    callsMonth: m?.calls ?? 0,
    tokensInMonth: m?.tokens_in ?? 0,
    tokensOutMonth: m?.tokens_out ?? 0,
    available: reason === null,
    reason,
  };
}

/** Journal des échecs (les 50 derniers) : silencieux si la table n'existe pas encore. */
async function recordError(env: AiEnv, provider: string, message: string): Promise<void> {
  console.warn(`[ia] échec ${provider} : ${message}`);
  if (!env.DB) return;
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO ai_errors (at, provider, message) VALUES (?, ?, ?)').bind(Date.now(), provider, message.slice(0, 300)),
      env.DB.prepare('DELETE FROM ai_errors WHERE at < (SELECT at FROM ai_errors ORDER BY at DESC LIMIT 1 OFFSET 49)'),
    ]);
  } catch {
    /* table absente : on se contente du log */
  }
}

/** Derniers échecs IA, du plus récent au plus ancien (pour /usage). */
export async function recentAiErrors(env: AiEnv, limit = 20): Promise<{ at: string; provider: string; message: string }[]> {
  if (!env.DB) return [];
  try {
    const r = await env.DB.prepare('SELECT at, provider, message FROM ai_errors ORDER BY at DESC LIMIT ?')
      .bind(limit)
      .all<{ at: number; provider: string; message: string }>();
    return r.results.map((e) => ({ ...e, at: new Date(e.at).toISOString() }));
  } catch {
    return [];
  }
}

async function recordSpend(env: AiEnv, provider: string, u: AiUsage | null): Promise<void> {
  if (!env.DB) return;
  const { month, day } = periods();
  const stmt = env.DB.prepare(
    `INSERT INTO ai_spend (period, provider, calls, tokens_in, tokens_out, cost_usd, neurons) VALUES (?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(period, provider) DO UPDATE SET calls = calls + 1, tokens_in = tokens_in + excluded.tokens_in,
       tokens_out = tokens_out + excluded.tokens_out, cost_usd = cost_usd + excluded.cost_usd, neurons = neurons + excluded.neurons`,
  );
  const i = u?.tokensIn ?? 0;
  const o = u?.tokensOut ?? 0;
  const c = u?.costUsd ?? 0;
  const n = u?.neurons ?? 0;
  const periodsToWrite = [month, day];
  // Quota Workers AI : journée UTC (remise à zéro à 00 h UTC)
  if (provider === 'workers-ai') periodsToWrite.push(`utc:${new Date().toISOString().slice(0, 10)}`);
  await env.DB.batch(periodsToWrite.map((p) => stmt.bind(p, provider, i, o, c, n)));
}

/** Neurones Workers AI consommés aujourd'hui (journée UTC, celle du quota gratuit de 10 000). */
export async function workersAiToday(env: AiEnv): Promise<{ day: string; calls: number; neurons: number; limit: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const row = env.DB
    ? await env.DB.prepare("SELECT calls, neurons FROM ai_spend WHERE provider = 'workers-ai' AND period = ?")
        .bind(`utc:${day}`)
        .first<{ calls: number; neurons: number }>()
    : null;
  return { day, calls: row?.calls ?? 0, neurons: Math.round(row?.neurons ?? 0), limit: 10_000 };
}

// ---------- Gemini ----------

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

/**
 * Gemini : d'abord la clé gratuite (GEMINI_FREE_API_KEY, projet Google sans facturation, quotas journaliers),
 * puis la clé payante plafonnée (GEMINI_API_KEY) seulement si la gratuite est à court ou absente.
 */
async function gemini(env: AiEnv, system: string, user: string, maxTokens: number, schema?: object): Promise<AiResult> {
  const errors: string[] = [];
  if (env.GEMINI_FREE_API_KEY) {
    try {
      return await geminiWithKey(env, env.GEMINI_FREE_API_KEY, true, system, user, maxTokens, schema);
    } catch (e) {
      errors.push(`clé gratuite : ${e instanceof Error ? e.message : e}`);
    }
  }
  if (!env.GEMINI_API_KEY) throw new Error(errors.join(' | ') || 'Gemini non utilisé : aucune clé');
  // Clé payante : plafond de dépense vérifié AVANT d'appeler (sinon repli sur Workers AI, gratuit)
  const budget = await geminiBudget(env);
  if (!budget.available) throw new Error([...errors, `Gemini non utilisé : ${budget.reason}`].join(' | '));
  if (env.GEMINI_KEEP && budget.callsToday >= budget.maxCallsPerDay - env.GEMINI_KEEP)
    throw new Error([...errors, `Gemini non utilisé : ${env.GEMINI_KEEP} appels gardés pour les résumés du jour`].join(' | '));
  return geminiWithKey(env, env.GEMINI_API_KEY, false, system, user, maxTokens, schema);
}

async function geminiWithKey(
  env: AiEnv,
  key: string,
  free: boolean,
  system: string,
  user: string,
  maxTokens: number,
  schema?: object,
): Promise<AiResult> {
  // Flash-Lite : le moins cher, suffisant pour de la synthèse. Les serveurs de Google saturent
  // par modèle (503), donc on essaie plusieurs Flash-Lite avant Flash.
  const models = [
    ...new Set([
      env.GEMINI_MODEL || 'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      env.GEMINI_FALLBACK_MODEL || 'gemini-flash-latest',
    ]),
  ];
  const t0 = Date.now();
  let res: Response | null = null;
  let model = models[0];
  const busy = (r: Response) => r.status === 503 || r.status === 429 || r.status === 500;

  const call = (m: string, opts: { thinking: boolean; schema: boolean }) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: maxTokens,
          responseMimeType: 'application/json',
          ...(opts.schema && schema ? { responseJsonSchema: schema } : {}),
          // Pas de « réflexion » interne : inutile pour résumer, et facturée comme de la sortie
          ...(opts.thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    });

  const attempt = async (m: string) => {
    // Les modèles Gemini 3.x refusent thinkingBudget (400) et Flash-Lite ne « réfléchit » pas par
    // défaut (0 token de réflexion mesuré) : on ne l'envoie que pour les modèles 2.5.
    const thinking = m.includes('2.5');
    let r = await call(m, { thinking, schema: true });
    if (r.status === 400) r = await call(m, { thinking: false, schema: false });
    return r;
  };

  // Modèle saturé (503/429) : une nouvelle tentative après 4 s, puis le modèle suivant
  for (const m of models) {
    model = m;
    res = await attempt(m);
    if (busy(res)) {
      await new Promise((ok) => setTimeout(ok, 4000));
      res = await attempt(m);
    }
    if (!busy(res)) break;
  }
  if (!res || !res.ok) throw new Error(`Gemini HTTP ${res?.status}: ${((await res?.text()) ?? '').slice(0, 200)}`);

  const data = (await res.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const u = data.usageMetadata;
  // Prix par défaut volontairement hauts (on surestime la dépense pour ne jamais dépasser le plafond)
  const cost = usage(
    u?.promptTokenCount,
    (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    num(env.GEMINI_PRICE_IN, 0.3),
    num(env.GEMINI_PRICE_OUT, 2.5),
  );
  // Clé gratuite : aucun coût, suivie à part (n'entame ni le budget ni le plafond d'appels payants)
  if (free) {
    if (cost) cost.costUsd = 0;
    await recordSpend(env, 'gemini-free', cost);
  } else {
    // Réponse reçue = appel facturable : on l'enregistre même si le texte est ensuite inexploitable
    await recordSpend(env, 'gemini', cost);
  }
  if (!text) throw new Error('Gemini : réponse vide');
  return { text, model: `gemini:${model}`, usage: cost, ms: Date.now() - t0 };
}

// ---------- Workers AI ----------

async function workersAi(env: AiEnv, model: string, system: string, user: string, maxTokens: number): Promise<AiResult> {
  const t0 = Date.now();
  const out = (await env.AI.run(model as Parameters<Ai['run']>[0], {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature: 0.3,
    // Gemma 4, GLM, Qwen3 « réfléchissent » avant de répondre (lent, facturé comme de la sortie) : inutile pour résumer
    ...(THINKING_MODELS.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  } as never)) as unknown;
  // Selon le modèle : { response: string | object } ou format OpenAI { choices: [...] }
  const o = out as {
    response?: unknown;
    choices?: { message?: { content?: string } }[];
    output?: { type?: string; content?: { text?: string }[] }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; neurons?: number };
  };
  let text = '';
  if (typeof o?.response === 'string') text = o.response;
  else if (o?.response && typeof o.response === 'object') text = JSON.stringify(o.response);
  else if (o?.choices?.[0]?.message?.content) text = o.choices[0].message.content;
  else if (Array.isArray(o?.output)) text = o.output.filter((x) => x.type === 'message').flatMap((x) => x.content ?? []).map((c) => c.text ?? '').join('');
  // Modèles « qui réfléchissent » (Qwen3…) : on retire le raisonnement pour ne garder que la réponse
  text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) throw new Error(`${model} : réponse vide`);
  // Workers AI : allocation gratuite, coût 0 ; on garde les tokens pour le suivi
  const u = usage(o.usage?.prompt_tokens, o.usage?.completion_tokens);
  if (u) u.neurons = Math.round((o.usage?.neurons ?? estimateNeurons(model, u.tokensIn, u.tokensOut)) * 100) / 100;
  await recordSpend(env, 'workers-ai', u);
  return { text, model, usage: u, ms: Date.now() - t0 };
}

/**
 * Génère du JSON avec repli automatique d'un fournisseur à l'autre.
 * GEMINI_ROLE = « fallback » (défaut) : Workers AI → Gemini → modèle de secours Workers AI
 *             = « primary »           : Gemini → Workers AI → modèle de secours Workers AI
 * AI_FORCE = « gemini » ou « workers » : un seul fournisseur (tests via /admin/digest?provider=…)
 */
export async function generate(env: AiEnv, system: string, user: string, maxTokens = 3000, schema?: object): Promise<AiResult> {
  type Attempt = (() => Promise<AiResult>) & { provider?: string };
  const tag = (f: () => Promise<AiResult>, provider: string): Attempt => Object.assign(f, { provider });
  const g = tag(() => gemini(env, system, user, maxTokens, schema), 'gemini');
  const w1 = tag(() => workersAi(env, env.AI_MODEL || DEFAULT_MODEL, system, user, maxTokens), 'workers-ai');
  const w2 = tag(() => workersAi(env, env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK, system, user, maxTokens), 'workers-ai');
  const quotaOut = Date.now() < workersQuotaUntil;
  const hasGemini = !!env.GEMINI_API_KEY || !!env.GEMINI_FREE_API_KEY;

  let attempts: Attempt[];
  if (env.AI_FORCE === 'gemini') attempts = hasGemini ? [g] : [];
  else if (env.AI_FORCE === 'workers') attempts = [w1, w2];
  // Workers AI d'abord (gratuit), Gemini seulement si Workers AI est en panne ou son quota du jour épuisé
  else if (env.AI_FORCE === 'workers-first') attempts = hasGemini ? [w1, w2, g] : [w1, w2];
  else if (hasGemini && env.GEMINI_ROLE === 'primary') attempts = [g, w1, w2];
  else if (hasGemini) attempts = [w1, g, w2];
  else attempts = [w1, w2];
  if (!attempts.length) throw new Error('GEMINI_API_KEY absent');

  const errors: string[] = [];
  for (const attempt of attempts) {
    // Quota gratuit Workers AI épuisé : inutile de réessayer avant sa remise à zéro (00 h UTC)
    if (attempt.provider === 'workers-ai' && (quotaOut || Date.now() < workersQuotaUntil)) {
      errors.push('Workers AI : quota du jour épuisé');
      continue;
    }
    try {
      const r = await attempt();
      env.TRACE?.push(r);
      console.log(
        `[ia] ${r.model} · ${r.ms} ms · ${r.usage ? `${r.usage.tokensIn} tokens entrée + ${r.usage.tokensOut} sortie · ~${r.usage.costUsd} $` : 'usage non communiqué'}`,
      );
      return r;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(msg);
      if (attempt.provider === 'workers-ai' && /4006|daily free allocation/i.test(msg)) {
        const d = new Date();
        workersQuotaUntil = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
      }
      // Budget/plafond atteint : choix voulu, pas une panne
      if (!msg.startsWith('Gemini non utilisé')) await recordError(env, attempt.provider ?? '?', msg);
    }
  }
  throw new Error(`IA indisponible : ${errors.join(' | ')}`);
}

/** Extrait le premier objet JSON d'une réponse (tolère ```json … ``` et le texte autour). */
export function parseJsonLoose<T>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Pas de JSON dans la réponse');
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}
