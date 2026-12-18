-- Onglet « Aujourd'hui », vue « Sujets » : sujets suivis dans la journée (les brèves des rapports
-- horaires portent l'identifiant de leur sujet). Et « Le point » : notification aux heures choisies.
CREATE TABLE IF NOT EXISTS day_stories (
  day TEXT NOT NULL,
  id TEXT NOT NULL,             -- s1, s2… dans la journée
  title TEXT NOT NULL,
  theme TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day, id)
);

-- Préférences de chaque téléphone : alertes urgentes (oui/non), heures du point (JSON [12, 19]),
-- thèmes masqués (JSON), dernier point envoyé.
ALTER TABLE push_devices ADD COLUMN alerts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE push_devices ADD COLUMN points TEXT NOT NULL DEFAULT '[]';
ALTER TABLE push_devices ADD COLUMN hide TEXT NOT NULL DEFAULT '[]';
ALTER TABLE push_devices ADD COLUMN last_point INTEGER NOT NULL DEFAULT 0;
