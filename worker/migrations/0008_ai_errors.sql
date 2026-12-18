-- Échecs IA (Gemini saturé, quota, réponse vide…) : on garde les 50 derniers pour comprendre
-- pourquoi un fournisseur a été remplacé par son secours. Visible dans /usage (recentErrors).
CREATE TABLE IF NOT EXISTS ai_errors (
  at INTEGER NOT NULL,          -- horodatage (ms)
  provider TEXT NOT NULL,       -- gemini | workers-ai
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_errors_at ON ai_errors (at);
