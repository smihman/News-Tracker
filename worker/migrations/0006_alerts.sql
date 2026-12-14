-- Alertes info urgentes (push Firebase) : téléphones inscrits, alertes envoyées,
-- et articles déjà examinés (pour ne pas réévaluer sans cesse le même sujet).
CREATE TABLE IF NOT EXISTS push_devices (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  level TEXT NOT NULL,          -- majeur | annonce
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,                     -- article de référence
  article_ids TEXT NOT NULL,    -- JSON
  sent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS alerts_created ON alerts (created_at);

CREATE TABLE IF NOT EXISTS alert_checked (
  article_id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  sources INTEGER NOT NULL      -- nombre de médias du sujet au moment de l'examen
);
