// Tests du plafond de dépense Gemini, avec une base D1 simulée.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { geminiBudget, type AiEnv } from '../src/ai.ts';

type Row = { period: string; calls: number; tokens_in: number; tokens_out: number; cost_usd: number };

/** Faux D1 : renvoie les lignes fournies pour la requête de lecture du budget. */
function fakeDb(rows: Row[]): D1Database {
  return {
    prepare: () => ({
      bind: () => ({ all: async () => ({ results: rows }) }),
    }),
  } as unknown as D1Database;
}

const parisMonth = () => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { month: `${p.year}-${p.month}`, day: `${p.year}-${p.month}-${p.day}` };
};

const env = (rows: Row[], extra: Partial<AiEnv> = {}): AiEnv =>
  ({ AI: {} as Ai, GEMINI_API_KEY: 'test', GEMINI_BUDGET_EUR: '5', EUR_PER_USD: '0.95', DB: fakeDb(rows), ...extra }) as AiEnv;

test('Gemini disponible tant que la dépense est sous 90 % du budget', async () => {
  const { month } = parisMonth();
  const b = await geminiBudget(env([{ period: month, calls: 40, tokens_in: 4e5, tokens_out: 5e4, cost_usd: 4.0 }]));
  assert.equal(b.spentEur, 3.8); // 4 $ × 0,95
  assert.equal(b.available, true);
});

test('Gemini coupé à 90 % du budget mensuel', async () => {
  const { month } = parisMonth();
  const b = await geminiBudget(env([{ period: month, calls: 50, tokens_in: 5e5, tokens_out: 6e4, cost_usd: 4.8 }]));
  assert.equal(b.cutoffEur, 4.5);
  assert.equal(b.available, false); // 4,8 $ × 0,95 = 4,56 € ≥ 4,50 €
  assert.match(b.reason ?? '', /budget du mois atteint/);
});

test('Gemini coupé au-delà du nombre maximum d’appels par jour', async () => {
  const { day } = parisMonth();
  const b = await geminiBudget(env([{ period: day, calls: 20, tokens_in: 0, tokens_out: 0, cost_usd: 0 }], { GEMINI_MAX_CALLS_PER_DAY: '20' }));
  assert.equal(b.available, false);
  assert.match(b.reason ?? '', /appels\/jour/);
});

test('Budget à 0 ou clé absente : Gemini jamais appelé', async () => {
  assert.equal((await geminiBudget(env([], { GEMINI_BUDGET_EUR: '0' }))).available, false);
  assert.equal((await geminiBudget(env([], { GEMINI_API_KEY: undefined }))).available, false);
});
