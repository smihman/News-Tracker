// Appel d'un modèle de langage, gratuitement :
// - Gemini (Google AI Studio, offre gratuite) si GEMINI_API_KEY est défini,
// - sinon Workers AI (allocation gratuite quotidienne de Cloudflare).
// Chaque appel renvoie sa consommation de tokens pour le suivi des coûts.

export interface AiEnv {
  AI: Ai;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Prix en $ par million de tokens (entrée / sortie) pour l'estimation ; 0 = offre gratuite */
  AI_PRICE_IN?: string;
  AI_PRICE_OUT?: string;
}

export interface AiUsage {
  tokensIn: number;
  tokensOut: number;
  /** estimation en dollars selon AI_PRICE_IN / AI_PRICE_OUT */
  costUsd: number;
}

export interface AiResult {
  text: string;
  model: string;
  usage: AiUsage | null;
  ms: number;
}

const DEFAULT_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const DEFAULT_FALLBACK = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function usage(env: AiEnv, tokensIn?: number, tokensOut?: number): AiUsage | null {
  if (!tokensIn && !tokensOut) return null;
  const pin = Number(env.AI_PRICE_IN) || 0;
  const pout = Number(env.AI_PRICE_OUT) || 0;
  const i = tokensIn ?? 0;
  const o = tokensOut ?? 0;
  return { tokensIn: i, tokensOut: o, costUsd: Math.round(((i * pin + o * pout) / 1e6) * 1e6) / 1e6 };
}

// ---------- Gemini ----------

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

async function gemini(env: AiEnv, system: string, user: string, maxTokens: number, schema?: object): Promise<AiResult> {
  // Flash-Lite : le modèle le moins cher, suffisant pour de la synthèse
  const model = env.GEMINI_MODEL || 'gemini-flash-lite-latest';
  const t0 = Date.now();
  const call = (opts: { thinking: boolean; schema: boolean }) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY ?? '' },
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

  // Si l'API refuse un réglage (modèle qui l'ignore ou nom de champ changé), on réessaie sans
  let res = await call({ thinking: true, schema: true });
  if (res.status === 400) res = await call({ thinking: false, schema: true });
  if (res.status === 400) res = await call({ thinking: false, schema: false });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const data = (await res.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new Error('Gemini : réponse vide');
  const u = data.usageMetadata;
  return {
    text,
    model: `gemini:${model}`,
    usage: usage(env, u?.promptTokenCount, (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0)),
    ms: Date.now() - t0,
  };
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
  } as never)) as unknown;
  // Selon le modèle : { response: string | object } ou format OpenAI { choices: [...] }
  const o = out as {
    response?: unknown;
    choices?: { message?: { content?: string } }[];
    output?: { type?: string; content?: { text?: string }[] }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  let text = '';
  if (typeof o?.response === 'string') text = o.response;
  else if (o?.response && typeof o.response === 'object') text = JSON.stringify(o.response);
  else if (o?.choices?.[0]?.message?.content) text = o.choices[0].message.content;
  else if (Array.isArray(o?.output)) text = o.output.filter((x) => x.type === 'message').flatMap((x) => x.content ?? []).map((c) => c.text ?? '').join('');
  if (!text) throw new Error(`${model} : réponse vide`);
  return { text, model, usage: usage(env, o.usage?.prompt_tokens, o.usage?.completion_tokens), ms: Date.now() - t0 };
}

/** Génère du JSON avec repli automatique d'un fournisseur à l'autre. */
export async function generate(env: AiEnv, system: string, user: string, maxTokens = 3000, schema?: object): Promise<AiResult> {
  const attempts: (() => Promise<AiResult>)[] = [];
  if (env.GEMINI_API_KEY) attempts.push(() => gemini(env, system, user, maxTokens, schema));
  attempts.push(() => workersAi(env, env.AI_MODEL || DEFAULT_MODEL, system, user, maxTokens));
  attempts.push(() => workersAi(env, env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK, system, user, maxTokens));

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const r = await attempt();
      console.log(
        `[ia] ${r.model} · ${r.ms} ms · ${r.usage ? `${r.usage.tokensIn} tokens entrée + ${r.usage.tokensOut} sortie · ~${r.usage.costUsd} $` : 'usage non communiqué'}`,
      );
      return r;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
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
