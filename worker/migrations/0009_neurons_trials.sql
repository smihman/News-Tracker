-- Neurones Workers AI réellement consommés (renvoyés par Cloudflare, sinon estimés au tarif publié).
-- Période supplémentaire « utc:AAAA-MM-JJ » : le quota gratuit (10 000/jour) se remet à zéro à 00 h UTC.
ALTER TABLE ai_spend ADD COLUMN neurons REAL NOT NULL DEFAULT 0;

-- Essais d'un autre modèle sur les résumés du jour, écrits en parallèle et jamais publiés (comparaison).
CREATE TABLE IF NOT EXISTS digest_trials (
  id TEXT NOT NULL,             -- même identifiant que le résumé publié (2026-12-20-matin-general)
  model TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  neurons REAL NOT NULL DEFAULT 0,
  data TEXT NOT NULL,           -- résumé complet (JSON) ou {"error": …}
  PRIMARY KEY (id, model)
);
