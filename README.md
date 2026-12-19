# News-Tracker

**Kiosque** : une app Android (APK, sans store) qui suit 55 médias français et internationaux (dont 16 sources financières françaises, américaines, britanniques et asiatiques) de tous bords,
avec un digest IA trois fois par jour. Tout tourne sur des offres gratuites (GitHub, Cloudflare).

```
shared/sources.json   liste des médias (bord, groupe, accès payant, options)
shared/feed/          parseur RSS/Atom commun au Worker et à l'app
worker/               Cloudflare Worker : cron → flux RSS → D1 → API JSON + digests IA (Workers AI)
app/                  application Expo / React Native (Android)
.github/workflows/    android.yml : APK publié en Release · worker.yml : tests + déploiement du Worker · web.yml : site web
```

## L'app

| Onglet | Contenu |
|---|---|
| **L'essentiel** (accueil) | Toute la journée par période : **Matin 7 h · Midi 12 h · Soir 18 h · En cours**. Chaque édition présente le résumé global puis ses sujets en **blocs** (résumé, qui en parle, regards croisés, barre gauche ↔ droite), complétés des infos parues **depuis l'édition**. « En cours » montre les grands sujets depuis la dernière édition, puis les infos de l'heure pas encore résumées. Sous les blocs, **tous les autres sujets de la période**, une ligne chacun, rangés par thème (les 5 plus repris d'abord, le reste d'un toucher, compte toujours visible). En tête, ce qui est nouveau **depuis la dernière visite** (point bleu sur les périodes concernées, noté vu automatiquement à l'écran, compteur sur l'onglet). Filtre des thèmes, « Importantes seulement », bouton **Écouter** |
| **Fil** | Deux vues. **Heure par heure** (par défaut) : synthèse de chaque heure et une ligne par info, la nuit (1 h → 6 h) en un seul rapport, l'heure en cours en direct, bouton « Hier ». **Articles** : tous les articles, filtres par bord et par média, recherche sur 90 jours |
| **Finance** | Deux sous-pages en haut de l'écran : **Marchés** (analyse IA des marchés, taux BCE, fil des sources économiques) · **Mon portefeuille** (Mes actions : analyse IA par ticker + alertes) |
| **Réglages** | Médias suivis, mes actions, notifications (digest, alertes info urgentes, **Le point de la journée** aux heures choisies), affichage, serveur, mises à jour |

Chaque push sur `main` qui touche `app/` ou `shared/` compile un APK et le publie dans les
[Releases](../../releases). L'app détecte elle-même les nouvelles versions (*Réglages → Application*).

## Le site web

Version web publique de l'app, à partager : **https://kiosque.smihman.workers.dev**
(L'essentiel, Fil, Finance ; « Mes actions », réglages et notifications restent propres à l'app).

C'est le même code que l'app (export web Expo) : quelques modules ont une variante `*.web.ts`
(articles gardés en mémoire, réglages dans le navigateur, pas de notifications ni de tâches de fond).
Les fichiers sont servis gratuitement par Cloudflare (Worker `kiosque` sans code ni cron, `app/wrangler.jsonc`).

- **Téléphone** : onglets en bas, comme dans l'app ; « Ajouter à l'écran d'accueil » l'installe comme une app.
- **iPhone / iPad** (Safari) : même affichage que l'app ; « Partager → Sur l'écran d'accueil » l'ouvre en plein écran.
  Pratique pour partager Kiosque avec quelqu'un qui ne peut pas installer l'APK.
- **Ordinateur** (≥ 900 px) : onglets dans une barre latérale, colonne de lecture centrée, survol à la souris,
  molette sur les filtres horizontaux ; les articles sont de vrais liens (clic du milieu, nouvel onglet).
- **Grand écran** (≥ 1400 px) : L'essentiel sur deux colonnes (l'édition à gauche, tous les autres sujets de la
  période à droite), Fil en deux colonnes (heures ou articles) ; Finance reste en colonne de lecture.
- `app/public/` : page HTML (titre, aperçu du lien partagé, couleurs clair/sombre), manifeste d'installation,
  icônes, et `_headers` : en-têtes de sécurité (CSP stricte, anti-iframe…) et cache d'un an des fichiers à empreinte.
  Si l'adresse de l'API change (variable `API_URL`), la reporter dans `connect-src` de `app/public/_headers`.

```bash
cd app
npm run web          # aperçu local dans le navigateur
npm run web:deploy   # export web + publication
```

Avec le secret `CLOUDFLARE_API_TOKEN`, le site est republié automatiquement à chaque push (workflow *Site web*).
**Sans ce secret, le workflow vérifie seulement l'export** (statut vert, mais annotation « publication ignorée ») :
il faut alors publier à la main avec `npm run web:deploy`.

### Icônes

Les icônes viennent d'une police réduite aux seuls pictogrammes utilisés (5 Ko au lieu de 1,3 Mo).
Pour en ajouter un : ajouter son nom ([Material Design Icons](https://pictogrammers.com/library/mdi/))
dans `app/scripts/icons.mjs`, puis `cd app && npm run icons`.

## Configuration du dépôt GitHub

*Settings → Secrets and variables → Actions* :

| Type | Nom | Valeur | Sert à |
|---|---|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64` | contenu de `.secrets/ANDROID_KEYSTORE_BASE64.txt` | signer l'APK |
| Secret | `ANDROID_KEYSTORE_PASSWORD` | contenu de `.secrets/ANDROID_KEYSTORE_PASSWORD.txt` | signer l'APK |
| Secret | `CLOUDFLARE_API_TOKEN` | jeton API Cloudflare | déployer le Worker (facultatif) |
| Secret | `GOOGLE_SERVICES_JSON` | contenu du fichier `google-services.json` (Firebase) | alertes info urgentes (facultatif) |
| Variable | `API_URL` | URL du Worker | facultatif, par défaut `https://news-worker.smihman.workers.dev` |

> Sauvegardez le dossier `.secrets/` (gestionnaire de mots de passe, clé USB…). Sans la clé de signature,
> les futures versions ne pourront plus s'installer par-dessus l'app existante.

## Worker

```bash
cd worker
npm install
npm test                         # tests du parseur
npm run check-feeds              # teste tous les flux depuis la machine
npm run dev                      # API locale sur http://localhost:8787
npm run deploy                   # déploiement manuel (sinon : GitHub Actions)
```

| Route | Description |
|---|---|
| `GET /articles` | Articles récents. Paramètres : `sources=a,b`, `cursor`, `since`, `q`, `limit` (≤ 100) |
| `GET /sources` | Médias + état de leur flux |
| `GET /digest?kind=general\|finance[&id=…]` | Dernier digest (ou une édition précise) avec ses articles |
| `GET /digests?kind=…` | Éditions récentes |
| `GET /usage?days=7` | Consommation IA (tokens, coût estimé, derniers échecs) |
| `GET /hourly[?day=hier]` | Rapports heure par heure du jour (ou de la veille), sujets du jour + infos en cours |
| `GET /tickers/brief?t=NVDA:Nvidia,AAPL:Apple` | Analyse IA des actions suivies (cache 2 h, 24 analyses IA/jour max) |
| `GET /alerts` | Alertes info envoyées ces 2 derniers jours |
| `POST /push/register` · `POST /push/unregister` | Inscription d'un téléphone (`{"token": "<jeton Firebase>", "alerts": true, "points": [12, 19], "hide": ["culture"]}`) |
| `POST /admin/refresh[?source=id]` · `POST /admin/digest?kind=…` | Actions manuelles (`Authorization: Bearer <ADMIN_TOKEN>`) |
| `POST /admin/alerts[?hours=12]` · `POST /admin/push-test` | Examen à blanc des sujets en cours · notification d'essai |
| `POST /admin/stories[?day=…&max=2\|dry=1]` · `POST /admin/stories/repair[?day=…]` | Rangement des heures par sujet (ou essai à blanc) · réparation sans IA |
| `POST /admin/point-test` | « Le point » d'essai aux téléphones abonnés |

### Sécurité et sobriété

- API publique en lecture seule ; les routes `/admin/*` exigent `ADMIN_TOKEN` (comparaison en temps constant).
- En-têtes de sécurité sur toutes les réponses (`nosniff`, aucun référent, CSP `default-src 'none'`).
- Réponses gardées quelques secondes en mémoire (10 min pour les jours passés) : moins de lectures D1.
- Seuls les liens et images `http(s)` des flux sont conservés (jamais `javascript:` ni `data:`).
- Recherche bornée à 80 caractères, jokers SQL neutralisés.
- Jetons push vérifiés auprès de Firebase avant inscription, 30 téléphones au plus.

### Alertes info urgentes

À chaque passage du cron, les titres des 2 dernières heures sont regroupés par sujet. Un sujet repris par 3 médias
(ou 2 avec un mot d'urgence : attentat, séisme, démission…) est soumis à l'IA (Workers AI), qui décide s'il mérite une alerte
(« majeur » ou « grande annonce »). Garde-fous : 6 alertes par jour au plus (`ALERTS_MAX_PER_DAY`), la nuit
(23 h → 7 h) seulement le niveau « majeur », une catastrophe à l'étranger seulement au-delà de 100 morts, jamais
deux alertes sur le même événement. Rien n'est examiné tant qu'aucun téléphone n'est inscrit.

Envoi direct par Firebase Cloud Messaging (gratuit) : le Worker a besoin du compte de service Firebase.

```bash
cd worker && npx wrangler secret put FCM_SERVICE_ACCOUNT < chemin/vers/compte-de-service.json
```

### Rapports horaires, sujets du jour et « Le point »

Chaque heure est résumée une fois terminée ; **la nuit (1 h → 6 h) forme un seul rapport** (moins d'appels IA, une
seule carte à lire au réveil). Les articles arrivés en retard rejoignent le rapport de leur heure.

Après chaque rapport horaire, l'IA range chaque info importante dans un sujet du jour existant ou en ouvre un
nouveau (titre de 6 mots au plus) ; les infos secondaires sont rattachées par ressemblance, sans IA. Garde-fou : une
info sans aucun mot significatif commun avec le sujet proposé en ouvre un nouveau (mieux vaut deux sujets proches
qu'un mélange). Un **grand sujet** est repris par au moins 2 médias ou suivi sur plusieurs heures. Dans L'essentiel,
chaque bloc d'une édition est relié au sujet du jour qui partage le plus d'articles avec lui (sans IA).

« Le point » : aux heures choisies dans l'app (4 au plus), une notification liste 3-4 sujets du moment, lisibles sans
ouvrir l'app (thèmes masqués exclus). Aucun appel IA : le texte vient des sujets déjà rangés.

### IA : partage entre Gemini et Workers AI

| Tâche | Fournisseur | Secours |
|---|---|---|
| 6 résumés du jour (L'essentiel et Finance, 7 h · 12 h · 18 h) | **Gemini Flash-Lite** (`DIGEST_AI: "gemini"`) | Workers AI |
| Rapports horaires, sujets du jour, alertes, Mes actions | **Workers AI** : Gemma 4 26B (`AI_MODEL`), allocation gratuite | Mistral Small 3.1, puis Gemini |

Modèle Workers AI choisi après comparaison sur les mêmes articles (19/12) : Gemma 4 26B écrit aussi bien ou mieux que
Mistral Small 3.1 pour 2 à 3 fois moins de quota (« réflexion » interne désactivée, inutile pour résumer).
Le quota gratuit de Workers AI (10 000 neurones par jour, **pour tout le compte Cloudflare**, remis à zéro à 00 h UTC)
épuisé, ces tâches passent sur Gemini jusqu'à minuit UTC, en laissant toujours 8 appels du jour aux résumés.
`STORIES_AI: "gemini"` remet les sujets du jour sur Gemini. Gemini n'intervient que si une clé est configurée (Google AI Studio) :

```bash
cd worker && npx wrangler secret put GEMINI_API_KEY
```

**Plafond de dépense Gemini : 5 € / mois** (`GEMINI_BUDGET_EUR`). La dépense est estimée à chaque appel (tokens × prix
volontairement surestimés), enregistrée dans D1, et Gemini n'est plus appelé au-delà de 90 % du plafond ni au-delà
de 90 appels par jour (`GEMINI_MAX_CALLS_PER_DAY`). Estimation : < 1 € / mois (davantage les jours où le quota Workers AI est épuisé).

**Clé Gemini gratuite (facultative)** : une clé créée dans un projet Google **sans facturation** (offre gratuite, quotas
journaliers ; Google peut utiliser les textes envoyés, ici des articles publics) est essayée avant la clé payante,
qui ne sert plus qu'en dernier recours :

```bash
cd worker && npx wrangler secret put GEMINI_FREE_API_KEY
```

**Essai d'un modèle sur les résumés** : `DIGEST_TRIAL_MODEL` fait aussi écrire chaque résumé par ce modèle, sans le
publier ; comparaison avec le résumé publié : `GET /admin/digest-trials`.

`GET /usage?days=7` : budget Gemini, **neurones Workers AI du jour** (`workersAi`, journée UTC, quota 10 000),
consommation et **derniers échecs IA** (`recentErrors` : Gemini saturé, quota…).
Test : `POST /admin/digest?kind=general&provider=gemini`. Comparer un modèle Workers AI, à blanc (rien n'est enregistré) :
`POST /admin/compare?model=@cf/…&task=hour&hour=11` ou `&task=digest&kind=general`.

Horaires des éditions : variable `DIGEST_TIMES` de `wrangler.jsonc` (heure de Paris).
