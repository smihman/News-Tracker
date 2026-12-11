-- Onglet « Aujourd'hui » : rapport par heure (heure de Paris), infos classées par thème
CREATE TABLE IF NOT EXISTS hourly_reports (
  day        TEXT NOT NULL,      -- 2026-12-11 (jour de Paris)
  hour       INTEGER NOT NULL,   -- 0..23 : couvre hour h → h+1
  created_at INTEGER NOT NULL,
  data       TEXT NOT NULL,      -- JSON du rapport
  PRIMARY KEY (day, hour)
);
