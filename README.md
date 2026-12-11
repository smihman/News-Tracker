# News-Tracker

**Kiosque** : une app Android (APK, sans store) qui suit 39 médias français et internationaux (dont 7 sources financières américaines) de tous bords,
avec un digest IA trois fois par jour. Tout tourne sur des offres gratuites (GitHub, Cloudflare).

```
shared/sources.json   liste des médias (bord, groupe, accès payant, options)
shared/feed/          parseur RSS/Atom commun au Worker et à l'app
worker/               Cloudflare Worker : cron → flux RSS → D1 → API JSON + digests IA (Workers AI)
app/                  application Expo / React Native (Android)
.github/workflows/    android.yml : APK publié en Release · worker.yml : tests + déploiement du Worker
```

## L'app

| Onglet | Contenu |
|---|---|
| **Aujourd'hui** | Toute l'actualité du jour heure par heure (presse générale + indépendants), classée par thème avec une synthèse IA par thème ; infos de l'heure en cours en direct ; repart à zéro à minuit (bouton « Hier ») |
| **L'essentiel** | Sélecteur Matin / Midi / Soir : résumé global de la période puis les « must see » (regards croisés, barre gauche ↔ droite) |
| **Fil** | Encart « En bref », tous les articles, filtres par bord et par média, recherche sur 90 jours |
| **Finance** | Mes actions (analyse IA par ticker + alertes), analyse IA des marchés, taux BCE, fil des sources économiques |
| **Réglages** | Médias suivis, mes actions, notifications, affichage, serveur, mises à jour |

Chaque push sur `main` qui touche `app/` ou `shared/` compile un APK et le publie dans les
[Releases](../../releases). L'app détecte elle-même les nouvelles versions (*Réglages → Application*).

## Configuration du dépôt GitHub

*Settings → Secrets and variables → Actions* :

| Type | Nom | Valeur | Sert à |
|---|---|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64` | contenu de `.secrets/ANDROID_KEYSTORE_BASE64.txt` | signer l'APK |
| Secret | `ANDROID_KEYSTORE_PASSWORD` | contenu de `.secrets/ANDROID_KEYSTORE_PASSWORD.txt` | signer l'APK |
| Secret | `CLOUDFLARE_API_TOKEN` | jeton API Cloudflare | déployer le Worker (facultatif) |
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
| `GET /usage?days=7` | Consommation IA (tokens, coût estimé) |
| `GET /hourly[?day=hier]` | Rapports heure par heure du jour (ou de la veille) + infos en cours |
| `GET /tickers/brief?t=NVDA:Nvidia,AAPL:Apple` | Analyse IA des actions suivies (cache 2 h, 24 analyses IA/jour max) |
| `POST /admin/refresh[?source=id]` · `POST /admin/digest?kind=…` | Actions manuelles (`Authorization: Bearer <ADMIN_TOKEN>`) |

### IA

Par défaut, les digests utilisent **Workers AI** (Mistral Small 3.1), dans l'allocation gratuite quotidienne de Cloudflare.

Ordre de secours : **Workers AI (Mistral) → Gemini Flash-Lite → Workers AI (Llama 3.3 70B)**. Gemini n'intervient
que si une clé est configurée (offre gratuite de Google AI Studio) :

```bash
cd worker && npx wrangler secret put GEMINI_API_KEY
```

**Plafond de dépense Gemini : 5 € / mois** (`GEMINI_BUDGET_EUR`). La dépense est estimée à chaque appel (tokens × prix
volontairement surestimés), enregistrée dans D1, et Gemini n'est plus appelé au-delà de 90 % du plafond ni au-delà
de 20 appels par jour : les digests repassent alors sur Workers AI (gratuit). État du budget : `GET /usage`.

Pour faire passer Gemini en premier : `"GEMINI_ROLE": "primary"` dans les `vars` de `wrangler.jsonc`.
Test : `POST /admin/digest?kind=general&provider=gemini` · consommation : `GET /usage?days=7`.

Horaires des éditions : variable `DIGEST_TIMES` de `wrangler.jsonc` (heure de Paris).
