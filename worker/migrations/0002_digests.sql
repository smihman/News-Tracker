-- Digests IA (L'essentiel / Finance), 3 éditions par jour
CREATE TABLE IF NOT EXISTS digests (
  id         TEXT PRIMARY KEY,   -- 2026-12-11-matin-general
  kind       TEXT NOT NULL,      -- general | finance
  edition    TEXT NOT NULL,      -- matin | midi | soir
  created_at INTEGER NOT NULL,   -- epoch ms
  model      TEXT,
  data       TEXT NOT NULL       -- JSON complet du digest
);
CREATE INDEX IF NOT EXISTS idx_digests_kind ON digests (kind, created_at DESC);
