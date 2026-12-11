// Appel d'un modèle de langage, gratuitement :
// - Gemini (Google AI Studio, offre gratuite) si GEMINI_API_KEY est défini,
// - sinon Workers AI (allocation gratuite quotidienne de Cloudflare).

export interface AiEnv {
  AI: Ai;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}

export interface AiResult {
  text: string;
  model: string;
}

const DEFAULT_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const DEFAULT_FALLBACK = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

async function gemini(env: AiEnv, system: string, user: string, maxTokens: number): Promise<AiResult> {
  const model = env.GEMINI_MODEL || 'gemini-flash-latest';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY ?? '' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new Error('Gemini : réponse vide');
  return { text, model: `gemini:${model}` };
}

async function workersAi(env: AiEnv, model: string, system: string, user: string, maxTokens: number): Promise<AiResult> {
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
  };
  let text = '';
  if (typeof o?.response === 'string') text = o.response;
  else if (o?.response && typeof o.response === 'object') text = JSON.stringify(o.response);
  else if (o?.choices?.[0]?.message?.content) text = o.choices[0].message.content;
  else if (Array.isArray(o?.output)) text = o.output.filter((x) => x.type === 'message').flatMap((x) => x.content ?? []).map((c) => c.text ?? '').join('');
  if (!text) throw new Error(`${model} : réponse vide`);
  return { text, model };
}

/** Génère du texte (JSON attendu) avec repli automatique d'un fournisseur à l'autre. */
export async function generate(env: AiEnv, system: string, user: string, maxTokens = 3000): Promise<AiResult> {
  const attempts: (() => Promise<AiResult>)[] = [];
  if (env.GEMINI_API_KEY) attempts.push(() => gemini(env, system, user, maxTokens));
  attempts.push(() => workersAi(env, env.AI_MODEL || DEFAULT_MODEL, system, user, maxTokens));
  attempts.push(() => workersAi(env, env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK, system, user, maxTokens));

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      return await attempt();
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
