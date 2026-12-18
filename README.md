# News-Tracker

**Kiosque** : une app Android (APK, sans store) qui suit 39 médias français et internationaux (dont 7 sources financières américaines) de tous bords,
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
| **L'essentiel** (accueil) | Sélecteur Matin / Midi / Soir : résumé global de la période puis les « must see » (regards croisés, barre gauche ↔ droite) |
| **Aujourd'hui** | Toute l'actualité du jour heure par heure (presse générale + indépendants) : synthèse de l'heure en 2-3 phrases, puis une ligne par info importante et par thème, les infos secondaires repliées sous « + N autres » ; infos de l'heure en cours en direct ; repart à zéro à minuit (bouton « Hier ») |
| **Fil** | Encart « En bref », tous les articles, filtres par bord et par média, recherche sur 90 jours |
| **Finance** | Deux sous-pages en haut de l'écran : **Marchés** (analyse IA des marchés, taux BCE, fil des sources économiques) · **Mon portefeuille** (Mes actions : analyse IA par ticker + alertes) |
| **Réglages** | Médias suivis, mes actions, notifications (digest, alertes info urgentes), affichage, serveur, mises à jour |

Chaque push sur `main` qui touche `app/` ou `shared/` compile un APK et le publie dans les
[Releases](../../releases). L'app détecte elle-même les nouvelles versions (*Réglages → Application*).

## Le site web

Version web publique de l'app, à partager : **https://kiosque.smihman.workers.dev**
(L'essentiel, Aujourd'hui, Fil, Finance ; « Mes actions », réglages et notifications restent propres à l'app).

C'est le même code que l'app (export web Expo) : quelques modules ont une variante `*.web.ts`
(articles gardés en mémoire, réglages dans le navigateur, pas de notifications ni de tâches de fond).
Les fichiers sont servis gratuitement par Cloudflare (Worker `kiosque` sans code ni cron, `app/wrangler.jsonc`).

- **Téléphone** : onglets en bas, comme dans l'app ; « Ajouter à l'écran d'accueil » l'installe comme une app.
- **Ordinateur** (≥ 900 px) : onglets dans une barre latérale, colonne de lecture centrée, survol à la souris,
  molette sur les filtres horizontaux ; les articles sont de vrais liens (clic du milieu, nouvel onglet).
- `app/public/` : page HTML (titre, aperçu du lien partagé, couleurs clair/sombre), manifeste d'installation,
  icônes, et `_headers` : en-têtes de sécurité (CSP stricte, anti-iframe…) et cache d'un an des fichiers à empreinte.
  Si l'adresse de l'API change (variable `API_URL`), la reporter dans `connect-src` de `app/public/_headers`.

```bash
cd app
npm run web          # aperçu local dans le navigateur
npm run web:deploy   # export web + publication
```

Avec le secret `CLOUDFLARE_API_TOKEN`, le site est republié automatiquement à chaque push (workflow *Site web*).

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
| `GET /usage?days=7` | Consommation IA (tokens, coût estimé) |
| `GET /hourly[?day=hier]` | Rapports heure par heure du jour (ou de la veille) + infos en cours |
| `GET /tickers/brief?t=NVDA:Nvidia,AAPL:Apple` | Analyse IA des actions suivies (cache 2 h, 24 analyses IA/jour max) |
| `GET /alerts` | Alertes info envoyées ces 2 derniers jours |
| `POST /push/register` · `POST /push/unregister` | Inscription d'un téléphone aux alertes (`{"token": "<jeton Firebase>"}`) |
| `POST /admin/refresh[?source=id]` · `POST /admin/digest?kind=…` | Actions manuelles (`Authorization: Bearer <ADMIN_TOKEN>`) |
| `POST /admin/alerts[?hours=12]` · `POST /admin/push-test` | Examen à blanc des sujets en cours · notification d'essai |

### Sécurité et sobriété

- API publique en lecture seule ; les routes `/admin/*` exigent `ADMIN_TOKEN` (comparaison en temps constant).
- En-têtes de sécurité sur toutes les réponses (`nosniff`, aucun référent, CSP `default-src 'none'`).
- Réponses gardées quelques secondes en mémoire (10 min pour les jours passés) : moins de lectures D1.
- Seuls les liens et images `http(s)` des flux sont conservés (jamais `javascript:` ni `data:`).
- Recherche bornée à 80 caractères, jokers SQL neutralisés.
- Jetons push vérifiés auprès de Firebase avant inscription, 30 téléphones au plus.

### Alertes info urgentes

À chaque passage du cron, les titres des 2 dernières heures sont regroupés par sujet. Un sujet repris par 3 médias
(ou 2 avec un mot d'urgence : attentat, séisme, démission…) est soumis à Workers AI, qui décide s'il mérite une alerte
(« majeur » ou « grande annonce »). Garde-fous : 6 alertes par jour au plus (`ALERTS_MAX_PER_DAY`), la nuit
(23 h → 7 h) seulement le niveau « majeur », une catastrophe à l'étranger seulement au-delà de 100 morts, jamais
deux alertes sur le même événement. Rien n'est examiné tant qu'aucun téléphone n'est inscrit.

Envoi direct par Firebase Cloud Messaging (gratuit) : le Worker a besoin du compte de service Firebase.

```bash
cd worker && npx wrangler secret put FCM_SERVICE_ACCOUNT < chemin/vers/compte-de-service.json
```

### IA

Les **6 résumés du jour** (L'essentiel et Finance, à 7 h, 12 h et 18 h) sont rédigés par **Gemini Flash-Lite**
(`DIGEST_AI: "gemini"` dans `wrangler.jsonc`), sous le plafond ci-dessous. Tout le reste (heure par heure, alertes,
Mes actions) utilise **Workers AI** (Mistral Small 3.1), dans l'allocation gratuite quotidienne de Cloudflare.

Ordre de secours ailleurs : **Workers AI (Mistral) → Gemini Flash-Lite → Workers AI (Llama 3.3 70B)**. Gemini n'intervient
que si une clé est configurée (Google AI Studio) :

```bash
cd worker && npx wrangler secret put GEMINI_API_KEY
```

**Plafond de dépense Gemini : 5 € / mois** (`GEMINI_BUDGET_EUR`). La dépense est estimée à chaque appel (tokens × prix
volontairement surestimés), enregistrée dans D1, et Gemini n'est plus appelé au-delà de 90 % du plafond ni au-delà
de 20 appels par jour : les digests repassent alors sur Workers AI (gratuit). État du budget : `GET /usage`.

Pour faire passer Gemini en premier partout (Mes actions compris) : `"GEMINI_ROLE": "primary"` dans les `vars`.
Test : `POST /admin/digest?kind=general&provider=gemini` · consommation : `GET /usage?days=7`.

Horaires des éditions : variable `DIGEST_TIMES` de `wrangler.jsonc` (heure de Paris).
