-- Analyses IA des actions suivies (« Mes actions »), mises en cache par liste de tickers
CREATE TABLE IF NOT EXISTS ticker_briefs (
  key         TEXT NOT NULL,              -- empreinte de la liste de tickers
  created_at  INTEGER NOT NULL,           -- epoch ms
  fingerprint TEXT NOT NULL,              -- empreinte des articles utilisés (pas de nouvel appel IA si identique)
  ai          INTEGER NOT NULL DEFAULT 1, -- 1 = généré par l'IA, 0 = réutilisé (compte pour le plafond quotidien)
  data        TEXT NOT NULL,              -- JSON de l'analyse
  PRIMARY KEY (key, created_at)
);
CREATE INDEX IF NOT EXISTS idx_ticker_briefs_created ON ticker_briefs (created_at);
