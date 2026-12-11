-- Articles agrégés depuis les flux
CREATE TABLE IF NOT EXISTS articles (
  id           TEXT PRIMARY KEY,          -- sha256(url normalisée), tronqué
  source_id    TEXT NOT NULL,
  url          TEXT NOT NULL,
  title        TEXT NOT NULL,
  summary      TEXT,
  image        TEXT,
  image_checked INTEGER NOT NULL DEFAULT 0, -- 1 = og:image déjà recherchée sur la page
  author       TEXT,
  published_at INTEGER NOT NULL,          -- epoch ms
  fetched_at   INTEGER NOT NULL,          -- epoch ms
  cluster_id   TEXT                       -- regroupement par sujet (V2)
);

CREATE INDEX IF NOT EXISTS idx_articles_published ON articles (published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source ON articles (source_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_noimage ON articles (published_at DESC) WHERE image IS NULL AND image_checked = 0;

-- État de chaque flux (santé, requêtes conditionnelles, back-off)
CREATE TABLE IF NOT EXISTS feed_status (
  source_id          TEXT PRIMARY KEY,
  last_fetch         INTEGER,             -- dernière tentative
  last_ok            INTEGER,             -- dernier succès
  last_status        INTEGER,             -- code HTTP (0 = erreur réseau)
  last_error         TEXT,
  etag               TEXT,
  last_modified      TEXT,
  item_count         INTEGER DEFAULT 0,   -- nb d'items dans le dernier flux lu
  new_count          INTEGER DEFAULT 0,   -- nb d'articles nouveaux au dernier passage
  consecutive_errors INTEGER DEFAULT 0
);
