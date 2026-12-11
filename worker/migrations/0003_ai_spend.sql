-- Consommation IA par période (mois « 2026-12 » et jour « 2026-12-11 ») et par fournisseur.
-- Sert au plafond de dépense Gemini (GEMINI_BUDGET_EUR) et au suivi /usage.
CREATE TABLE IF NOT EXISTS ai_spend (
  period     TEXT NOT NULL,
  provider   TEXT NOT NULL,
  calls      INTEGER NOT NULL DEFAULT 0,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd   REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (period, provider)
);
