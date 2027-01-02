# Contrat de configuration des environnements

Statut : `CURRENT`

Portée : CleanMyMap web, outils opératoires et mobile Expo

Ce document décrit la séparation durable entre les environnements. Il ne
contient aucune valeur réelle, aucun token et aucune clé exploitable.

## Règle canonique

`apps/web/.env.local.example` est le seul template de configuration locale
versionné. Une copie locale peut être créée sous `apps/web/.env.local`, mais ce
fichier reste ignoré par Git et ne doit jamais contenir une clé de Production.

Le contrat applicatif est contrôlé par `npm run check:env-contract`. Le contrôle
compare les noms de variables de :

- `apps/web/.env.local.example` ;
- `apps/web/src/lib/env.ts` ;
- `apps/web/src/types/env.d.ts` ;
- les accès statiques `process.env` sous `apps/web`.

Les variables plateforme (`NODE_ENV`, `CI`, `VERCEL*`, métadonnées de commit) et
les variables de tooling explicitement justifiées sont dans l’allowlist du
check. Une nouvelle exception doit être nommée et justifiée dans
`scripts/checks/check-env-contract.mjs` ; une variable applicative ne doit pas
être ajoutée à cette allowlist pour masquer une divergence.

Le check ne lit ni ne compare les valeurs. Ses erreurs exposent uniquement des
noms de variables.

## Audit local read-only

`npm run check:env-health` produit un rapport JSON et Markdown local sous
`artifacts/env-health/`. Il contrôle les clés du contrat, le fichier
`.env.local` s'il existe (sinon le template), les doublons avec numéros de
lignes, les clés orphelines, les noms `NEXT_PUBLIC_*` suspects, les formats,
les modes Clerk, les alias d'e-mail et les secrets courts. Le rapport conserve
l'indicateur d'environnement non secret (`development`, `preview` ou
`production`), mais ne révèle aucune valeur secrète dans le résultat, la sortie
console, les diagnostics ou les artefacts. Les fichiers sous `artifacts/`
restent ignorés par Git.

Pour examiner un fichier précis sans le modifier :

```bash
npm run check:env-health -- --env-file=apps/web/.env.local.example
```

`--help` affiche les options `--env-file=<path>`, `--output-dir=<ignored-path>`,
`--strict` et `--probe`. Les options de chemin vides et les arguments inconnus
retournent `ENV_HEALTH_ARGUMENT_INVALID`; une destination suivie ou non ignorée
retourne `ENV_HEALTH_OUTPUT_DIR_NOT_IGNORED`. Les erreurs internes non
répertoriées restent `ENV_HEALTH_EXECUTION_FAILED` sans détail de chemin ou de
valeur.

`--strict` retourne 1 sur un finding critique, un doublon, un mode incohérent
ou un nom de secret sous `NEXT_PUBLIC_`. Sans `--strict`, le rapport reste
consultatif et la commande retourne 0 si l'audit a pu s'exécuter.

Les sondes sont désactivées par défaut. Avec `--probe`, l'origine HTTPS de
`NEXT_PUBLIC_APP_URL` reçoit un `GET` sans authentification vers `/api/uptime`.
`PROBE_OK` signifie qu'une réponse HTTP acceptable (2xx) a été reçue;
`PROBE_FAILED` signifie que cette sonde HTTP a échoué ou que sa cible n'a pas
pu être validée. Les adresses DNS non publiques sont refusées, et la requête
utilise l'adresse publique vérifiée sans refaire de résolution; les
redirections ne sont pas suivies.

Les autres variables d'endpoint configurées sont seulement résolues par DNS;
aucun service n'est appelé. Le JSON et le Markdown marquent ces contrôles
`DNS_RESOLVED` après une résolution réussie et `DNS_RESOLUTION_FAILED` si elle
échoue. `DNS_NON_PUBLIC_ADDRESS` signale séparément une résolution contenant
une adresse non publique. Ces statuts ne mesurent jamais la disponibilité HTTP
du service.
Chaque opération est limitée à cinq secondes. Les erreurs ne contiennent ni
valeur de configuration ni détail de réponse.

## Environnements et sources

| Contexte | Source de vérité | Règle d’usage |
|---|---|---|
| Localhost | `apps/web/.env.local.example`, puis fichier local ignoré | Valeurs Clerk `pk_test_*` / `sk_test_*`; jamais de secret Production. `.env.local` est l’unique source runtime locale. |
| Vercel Development | Variables Development du projet Vercel lié | Instance Clerk Development et projet Supabase de développement. Un pull explicite peut alimenter le fichier local, mais ne crée pas une seconde source runtime. |
| Vercel Preview | Variables Preview du projet Vercel, idéalement scoping par branche | Configuration de test/recette isolée; aucune promotion implicite vers Production. |
| Vercel Production | Variables Production du projet Vercel | Source de vérité distante; clés Clerk `live` et secrets de Production. Ne pas reconstruire cet environnement depuis `.env.local`. |
| Tests | Fixtures, mocks et variables injectées par le runner | Pas de lecture implicite de secrets locaux; les tests doivent utiliser des valeurs fictives non sensibles. |
| GitHub Actions E2E | Clerk Development + Supabase éphémère du runner | Credentials `pk_test_*`/`sk_test_*` fournis par les secrets GitHub; aucun secret de Production et aucun artefact Playwright authentifié publié. |
| GitHub Codespaces | Environnement interactif Development + vraie session Clerk | Les credentials sont fournis par les secrets/variables Codespaces hors dépôt; `CODESPACES=true` désactive toujours le bypass synthétique. |
| Expo mobile | Environnements EAS `development`, `preview`, `production` indépendants de Vercel, et `apps/mobile/.env.example` pour le local | Les `EXPO_PUBLIC_*` sont visibles dans le bundle ; la clé Maps est utilisée par `app.config.js` pendant la génération native Android, jamais depuis une clé serveur. |

### Localhost humain et Codex

Ces deux usages localhost sont volontairement distincts :

- `HUMAN_LOCAL` : session Clerk réelle, `CMM_DEV_AUTH_BYPASS` absent ou à `0`.
  Aucun rôle privilégié n’est déduit de l’hôte `localhost` et l’absence de
  session reste une absence d’authentification.
- `CODEX` : lanceur local explicite avec `CMM_DEV_AUTH_BYPASS=1` et une
  identité synthétique (`dev-max`, `dev-admin` ou `dev-benevole`). Cette
  identité sert aux validations locales uniquement et ne modifie aucune
  allowlist Clerk ni métadonnée distante.

Dans les deux cas, `GRANTED_ROLE` reste l'identité réellement obtenue et
`ACTIVE_ROLE` est le seul rôle courant utilisé pour calculer les capacités.
Le menu peut écrire uniquement `activeRole` via
`/api/account/active-profile`; il ne peut jamais modifier le niveau obtenu.
`dev-max` n'est donc qu'un bypass synthétique de localhost, et ne représente
aucun compte Clerk ou profil Supabase.

Changer `CMM_DEV_AUTH_BYPASS_ROLE` à la main ne donne pas de rôle en
Production : le bypass est refusé hors développement.

`CODESPACES` est une variable de plateforme/tooling, pas une variable secrète
applicative. Dans GitHub Codespaces, l'AuthN Clerk Development est obligatoire
et l'absence de `pk_test_*`/`sk_test_*` doit produire une erreur claire au
démarrage. Le contournement synthétique reste limité au localhost Codex et ne
doit jamais être utilisé par Codespaces ou par la CI E2E.

### Commandes de contrôle

Depuis la racine :

```powershell
npm run check:env-contract
node scripts/checks/check-env-contract.mjs --ref=<commit>
```

Le second mode est celui des contrôles d’un candidat Git : il lit exactement
l’arbre du commit indiqué, sans utiliser les fichiers dirty ou untracked du
checkout.

Pour inspecter un environnement Vercel, utiliser la commande explicitement
scopée à l’environnement visé. Les actions de synchronisation restent
limitées à `development` par défaut; Preview demande une action explicite et
une branche. Production reste distante et ne doit pas être écrasée par une
source locale.

## Matrice des variables

Légende : `R` = requise dans ce contexte, `O` = optionnelle, `—` = non
attendue, `P` = fournie par la plateforme, `L` = locale/outillage uniquement.
`PUBLIC` signifie qu’une exposition côté client est prévue par le nom ou le
service; `SECRET` signifie serveur/CI uniquement. Une variable optionnelle peut
rester vide lorsque la fonctionnalité correspondante n’est pas activée.

| VARIABLE | SERVICE | PUBLIC/SECRET | LOCAL | DEVELOPMENT | PREVIEW | PRODUCTION | SOURCE | CONSOMMATEUR |
|---|---|---|---|---|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Web | PUBLIC | R | R | P | R | template local / métadonnées système Vercel | URLs, Clerk, liens |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase | PUBLIC | R | R | R | R | Supabase / Vercel | clients Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase | PUBLIC | R | R | R | R | Supabase / Vercel | clients Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase | SECRET | R | R | R | R | Supabase / Vercel | stores serveur/admin |
| `SUPABASE_STORAGE_QUOTA_BYTES` | Supabase | SECRET | O | O | O | O | Vercel / template local | quotas stockage |
| `SUPABASE_STORAGE_QUOTA_GB` | Supabase | SECRET | O | O | O | O | Vercel / template local | quotas stockage |
| `SUPABASE_DB_URL` | Supabase CLI | SECRET | L | L | L | — | CLI local/CI | audits et tooling |
| `SUPABASE_ACCESS_TOKEN` | Supabase CLI | SECRET | L | L | L | — | secure CLI login / secret store | branches, migrations et tooling |
| `POSTGRES_URL_NON_POOLING` | Supabase CLI | SECRET | L | L | L | — | Supabase/CI | audits DB |
| `CLERK_SECRET_KEY` | Clerk | SECRET | R test | R test | R selon preview | R live | Clerk Dashboard / Vercel | AuthN serveur |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk | PUBLIC | R test | R test | R selon preview | R live | Clerk Dashboard / Vercel | Clerk frontend |
| `NEXT_PUBLIC_CLERK_JS_VERSION` | Clerk | PUBLIC | R `6.31.1` | R `6.31.1` | R `6.31.1` | R `6.31.1` | template local + Vercel | version exacte du loader ClerkJS Web |
| `NEXT_PUBLIC_CLERK_PROXY_URL` | Clerk | PUBLIC | O | O | O | O | Vercel / template local | proxy Clerk |
| `NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE` | Clerk/Supabase | PUBLIC | O | O | O | O | Clerk Dashboard / Vercel | JWT Supabase |
| `CLERK_DOMAIN` | Clerk | PUBLIC | O | O | O | O | Clerk Dashboard / Vercel | domaine satellite |
| `CLERK_IS_SATELLITE` | Clerk | CONFIG | O | O | O | O | Vercel / template local | configuration Clerk |
| `CLERK_SATELLITE_AUTO_SYNC` | Clerk | CONFIG | O | O | O | O | Vercel / template local | synchronisation Clerk |
| `CLERK_ALLOWED_PARTIES` | Clerk | CONFIG | O | O | O | O | Clerk Dashboard / Vercel | contrôle d’audience |
| `CLERK_IMU_OWNER_USER_ID` | Clerk | CONFIG | O | O | O | O | Vercel / gestion opérateur | identifiant exact du propriétaire IMU ; `max` fail-closed sans lui |
| `RESEND_API_KEY` | Resend | SECRET | O | O | O | R si email | Resend / Vercel | email serveur |
| `RESEND_FROM_EMAIL` | Resend | CONFIG | O | O | O | O | Resend / Vercel | expéditeur email |
| `RESEND_REPLY_TO` | Resend | CONFIG | O | O | O | O | Resend / Vercel | réponse email |
| `RESEND_TEST_TOKEN` | Resend | SECRET | O | O | O | — | tests/CI | tests email |
| `EMAIL_FROM` | Email | CONFIG | O | O | O | O | Vercel / template local | expéditeur par défaut |
| `CONTACT_EMAIL` | Email | CONFIG | O | O | O | O | Vercel / template local | contact et notifications |
| `CREATOR_INBOX_EMAIL` | Email | CONFIG | O | O | O | O | Vercel / template local | inbox créateur |
| `STRIPE_SECRET_KEY` | Stripe | SECRET | O | O | O | R si Stripe | Stripe / Vercel | paiements serveur |
| `STRIPE_WEBHOOK_SECRET` | Stripe | SECRET | O | O | O | R si webhook | Stripe / Vercel | validation webhook |
| `FUNDING_ONPARTICIPE_URL` | OnParticipe | PUBLIC | O | O | O | O | URL réelle de la cagnotte / opérateur | lien direct depuis l'UI funding |
| `NEXT_PUBLIC_SENTRY_DSN` | Sentry | PUBLIC | O | O | O | O | Sentry / Vercel | SDK navigateur |
| `NEXT_PUBLIC_SENTRY_RELEASE` | Sentry | PUBLIC | O | O | O | O | CI/Vercel | release frontend |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Sentry | PUBLIC | O | O | R | R | Vercel | contexte frontend |
| `SENTRY_DSN` | Sentry | CONFIG | O | O | O | O | Sentry / Vercel | SDK serveur |
| `SENTRY_ORG` | Sentry | CONFIG | L | L | L | L | Sentry / CI | upload sourcemaps |
| `SENTRY_PROJECT` | Sentry | CONFIG | L | L | L | L | Sentry / CI | upload sourcemaps |
| `SENTRY_AUTH_TOKEN` | Sentry | SECRET | O | O | O | O | Sentry / CI | upload sourcemaps |
| `SENTRY_WEBHOOK_SECRET` | Sentry | SECRET | O | O | O | O | Sentry / Vercel | authentification des alertes webhook côté serveur |
| `SENTRY_RELEASE` | Sentry | CONFIG | O | O | O | O | CI/Vercel | release serveur |
| `SENTRY_ENVIRONMENT` | Sentry | CONFIG | O | O | O | O | Vercel | contexte serveur |
| `SENTRY_CLI_BIN` | Sentry CLI v11 | L | L | L | L | L | poste/CI | override build (`sentry`) |
| `NEXT_PUBLIC_POSTHOG_KEY` | PostHog | PUBLIC | O | O | O | O | PostHog / Vercel | analytics navigateur |
| `NEXT_PUBLIC_POSTHOG_TOKEN` | PostHog | PUBLIC | O | O | O | O | PostHog / Vercel | analytics legacy |
| `NEXT_PUBLIC_POSTHOG_HOST` | PostHog | PUBLIC | O | O | O | O | PostHog / Vercel | endpoint analytics |
| `NEXT_PUBLIC_POSTHOG_REGION` | PostHog | PUBLIC | O | O | O | O | PostHog / Vercel | région analytics |
| `UPSTASH_REDIS_REST_URL` | Upstash | PUBLIC | O | O | O | O | Upstash / Vercel | endpoint rate-limit |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash | SECRET | O | O | O | O | Upstash / Vercel | rate-limit serveur |
| `PINECONE_API_KEY` | Pinecone | SECRET | O | O | O | O | Pinecone / Vercel | recherche vectorielle |
| `QSTASH_TOKEN` | Upstash QStash | SECRET | O | O | O | O | QStash / Vercel | tâches différées |
| `UPTIMEROBOT_API_KEY` | UptimeRobot | SECRET | O | O | O | O | UptimeRobot / CI | monitoring |
| `UPTIMEROBOT_WEBHOOK_SECRET` | UptimeRobot | SECRET | O | O | O | O | UptimeRobot / Vercel | authentification des alertes webhook côté serveur |
| `CLOUDFLARE_API_TOKEN` | Cloudflare | SECRET | O | O | O | O | Cloudflare / CI | opérations DNS/API |
| `GITHUB_TOKEN` | GitHub | SECRET | L | L | L | — | GitHub Actions | scripts GitHub |
| `GH_TOKEN` | GitHub | SECRET | L | L | L | — | GitHub Actions | fallback CLI |
| `GITHUB_API_TOKEN` | GitHub | SECRET | L | L | L | — | GitHub Actions | API GitHub |
| `CLEANMYMAP_SHEET_URL` | CleanMyMap/Google Sheets | SECRET | O | O | O | O | Vercel / opérateur | import admin |
| `CRON_SECRET` | CleanMyMap | SECRET | O | O | O | R si cron | Vercel | routes cron |
| `TRIAGE_AGENT_READ_TOKEN` | CleanMyMap | SECRET | O | O | O | O | gestionnaire d'environnement serveur | export read-only du digest de triage; 32 caractères minimum |
| `IMPORT_DRY_RUN_SECRET` | CleanMyMap | SECRET | O | O | O | O | Vercel / opérateur | preuve import |
| `VISION_TRAINING_ENABLED` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | entraînement vision |
| `NEXT_PUBLIC_ENABLE_SUPABASE_CHAT_REALTIME` | CleanMyMap/Supabase | PUBLIC | O | O | O | O | Vercel / template local | chat realtime |
| `ALLOW_LOCAL_FILE_STORE_FALLBACK` | CleanMyMap | CONFIG | O | O | — | — | local/CI | fallback local |
| `ALLOW_LOCAL_ACTION_STORE_IN_PROD` | CleanMyMap | CONFIG | — | — | — | O explicite | opérateur | garde-fou store |
| `CMM_DEV_AUTH_BYPASS` | CleanMyMap | LOCAL | R | — | — | — | `.env.local` | auth dev |
| `CMM_DISABLE_DEV_AUTH_BYPASS` | CleanMyMap | LOCAL | O | — | — | — | `.env.local` | auth dev |
| `CMM_DEV_AUTH_BYPASS_ROLE` | CleanMyMap | LOCAL | O | — | — | — | `.env.local` | identité dev |
| `CMM_DEV_AUTH_BYPASS_DISPLAY_NAME` | CleanMyMap | LOCAL | O | — | — | — | `.env.local` | identité dev |
| `CMM_DEV_AUTH_BYPASS_USERNAME` | CleanMyMap | LOCAL | O | — | — | — | `.env.local` | identité dev |
| `CMM_DEV_AUTH_BYPASS_USER_ID` | CleanMyMap | LOCAL | O | — | — | — | `.env.local` | identité dev |
| `IMPACT_PROXY_VERSION` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | impact proxy |
| `IMPACT_PROXY_WATER_LITERS_PER_CIGARETTE_BUTT` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | impact proxy |
| `IMPACT_PROXY_CO2_KG_PER_WASTE_KG` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | impact proxy |
| `IMPACT_PROXY_SURFACE_M2_PER_WASTE_KG` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | impact proxy |
| `IMPACT_PROXY_SURFACE_M2_PER_VOLUNTEER_MINUTE` | CleanMyMap | CONFIG | O | O | O | O | Vercel / template local | impact proxy |

### Résolution de `NEXT_PUBLIC_APP_URL`

Le resolver build-time `apps/web/src/lib/app-url.mjs` applique le contrat
suivant :

- Development : `NEXT_PUBLIC_APP_URL` explicite, sinon `http://localhost:3000` ;
- Preview : URL explicite si présente, sinon dérivation automatique depuis
  `VERCEL_BRANCH_URL`, puis `VERCEL_URL` ; aucune variable
  `NEXT_PUBLIC_APP_URL` manuelle n'est nécessaire dans l'environnement Preview ;
- Production : `NEXT_PUBLIC_APP_URL` explicite, dont la valeur canonique est
  `https://cleanmymap.fr`, puis `VERCEL_PROJECT_PRODUCTION_URL` comme fallback
  de résilience.

Les URLs issues des variables système Vercel sont normalisées en origine HTTPS
et les slashs finaux sont supprimés. La valeur explicite reste prioritaire dans
tous les environnements.

### Variables plateforme et outillage hors template applicatif

Ces noms peuvent apparaître dans les accès statiques, mais ne sont pas des
variables applicatives à recopier dans `.env.local.example` :

- `NODE_ENV`, `CI`, `PORT` ;
- `CODESPACES` ;
- `VERCEL`, `VERCEL_ENV` et tout nom `VERCEL_*` ;
- `GIT_COMMIT_SHA` ;
- `SENTRY_CLI_BIN` ;
- `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_URL`,
  `POSTGRES_URL_NON_POOLING` et `DATABASE_URL` pour le tooling.

Leur allowlist et leur justification sont versionnées dans
`scripts/checks/check-env-contract.mjs`. Une variable métier ou une clé de
service ne doit pas être classée plateforme uniquement pour éviter son ajout
au contrat.

## Règles par fournisseur

### Clerk

- Localhost, Development et les Preview de développement utilisent une paire
  issue de la même instance Clerk Development : `pk_test_*` avec `sk_test_*`.
- La CI E2E GitHub et GitHub Codespaces utilisent exclusivement cette paire
  Development; une paire `pk_live_*`/`sk_live_*` est refusée par le runtime.
- Production utilise la paire Clerk Production : `pk_live_*` avec `sk_live_*`.
- Une clé `live` ne doit jamais entrer dans `.env.local`, et une clé `test` ne
  doit pas être déployée en Production.
- `NEXT_PUBLIC_CLERK_JS_VERSION` est le pin public du loader ClerkJS Web utilisé
  par `@clerk/nextjs`. Le contrat courant l'épingle à `6.31.1`. Le contrôle
  `npm run check:clerk-js-version` vérifie séparément la paire
  `@clerk/nextjs` manifest/lockfile, puis compare le template local au runtime
  configuré lorsqu'il est observable.
- La version `node_modules/@clerk/clerk-js` peut être résolue transitivement par
  `@clerk/expo` pour le mobile. Elle n'est pas la source de vérité du loader Web
  et ne doit pas provoquer une migration silencieuse du pin Web.
- La valeur Production doit être créée ou vérifiée dans Vercel avec
  `NEXT_PUBLIC_CLERK_JS_VERSION=6.31.1` ; cette valeur distante n'est pas
  versionnable dans Git et ne doit pas être remplacée par une prop interne.
- `publicMetadata.role` dans Clerk Production est la seule attribution des
  rôles privilégiés. `CLERK_IMU_OWNER_USER_ID` ne donne pas un rôle à lui seul :
  il borne le compte dont le rôle canonique `max` est accepté. Les anciennes
  allowlists ne doivent plus être configurées ni consommées.

### Supabase

`NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` peuvent être
utilisées par le client selon les protections Supabase prévues. Les accès
serveur utilisent `SUPABASE_SERVICE_ROLE_KEY`, qui reste strictement serveur/CI
et n’entre jamais dans un bundle public. Les variables DB/CLI sont réservées
aux audits et opérations explicitement demandées. `SUPABASE_ACCESS_TOKEN` est
un secret CLI uniquement, jamais une variable `NEXT_PUBLIC_*` ou une variable
du runtime applicatif ; sa valeur ne doit jamais être documentée.

Le CLI et le plugin/MCP Supabase ont des authentifications indépendantes. Une
commande CLI authentifiée réussie établit `CLI_AUTH=PASS`, même sans variable
`SUPABASE_ACCESS_TOKEN` dans l'environnement ; rapporter `CLI_AUTH_SOURCE`
séparément. Les scoped PAT demandent les permissions minimales de l'opération,
par exemple `Advisors Read`, `Logs Read` ou `Migrations Read-write`, sans
exigence intrinsèque de rôle Owner/Admin.
Un échec d'authentification CLI ne qualifie pas le connecteur/MCP et inversement;
examiner seulement les autres intégrations déjà configurées et autorisées selon
le [runbook de récupération des ressources agents](./agent-resource-recovery.md).

### Resend et Stripe

Les clés Resend et Stripe restent côté serveur. Les webhooks Stripe valident
`STRIPE_WEBHOOK_SECRET`; aucune clé secrète ne doit être copiée dans une
variable `NEXT_PUBLIC_*`. Les valeurs de test sont réservées à Development,
Preview et aux tests isolés.

### OnParticipe

`FUNDING_ONPARTICIPE_URL` est une configuration applicative facultative et
publique, sans secret. Lorsqu'elle est absente ou vide, l'UI funding n'active
aucun parcours OnParticipe. Lorsqu'elle contient l'URL HTTPS réelle de la
cagnotte CleanMyMap, l'UI ouvre directement cette collecte hébergée. Le
contributeur saisit ses données sur OnParticipe ; CleanMyMap ne transmet ni
donnée de contributeur ni montant, n'importe pas les totaux de la cagnotte et
ne fournit aucun SDK, proxy ou route API OnParticipe.

Ne renseigner cette variable qu'après création et vérification de la cagnotte
réelle. Aucun identifiant de campagne fictif ne doit être ajouté au template.
L'URL est validée comme URL HTTPS au démarrage. HelloAsso reste une cible
conditionnelle à l'existence d'une association porteuse éligible ; aucune
variable, URL ou intégration HelloAsso n'est prévue actuellement.

### Sentry et PostHog

Les DSN, hosts, releases et régions peuvent être des identifiants publics de
collecte. `SENTRY_AUTH_TOKEN` reste secret et sert uniquement à l’upload des
sourcemaps. Les tokens PostHog historiques restent limités à la surface
analytics prévue et ne doivent pas être confondus avec un secret serveur.

### Upstash et Pinecone

Les URLs d’endpoint peuvent être publiques dans la configuration nécessaire au
client, mais les tokens Upstash, QStash et Pinecone restent serveur/CI. Ils
sont configurés séparément pour Development, Preview et Production.

## Tests et Expo mobile

### EAS et authentification native Clerk

Le projet Expo `@maxdie/clean-my-map` (ID
`580b0d1c-d5d3-4c42-9b58-4ee7724a6027`) distingue les profils
`development`, `preview`, `production`. Le premier APK `preview`,
produit le 11 octobre 2026, a chargé les six variables
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
`EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, `EXPO_PUBLIC_WEB_APP_URL`,
`EXPO_PUBLIC_WEB_URL`, `GOOGLE_MAPS_API_KEY`. Leur chargement
ne prouve pas la validité de leur contenu ou des appels réseau.

Les `EXPO_PUBLIC_*` sont accessibles côté client. La clé Maps Android
est résolue dans `app.config.js` à la compilation : la visibilité
EAS doit permettre cette résolution (`Sensitive` plutôt que
`Secret` si ce dernier n'est pas disponible). Restreindre
la clé au package `fr.cleanmymap.app`, à l'empreinte SHA-1 pertinente
et au `Maps SDK for Android`. Aucune `service_role`, clé secrète
Clerk ou mot de passe de signature ne va dans l'APK.

L'instance Clerk associée à `pk_live_` doit être cohérente avec
les JWT acceptés par le backend web/Supabase. La **Native API**
Clerk est indispensable à `@clerk/expo` : son refus
`native_api_disabled` a causé le blocage `CHARGEMENT...`
sur Android, résolu par activation distante le 11 octobre 2026.
Cela n'atteste pas le retour du navigateur ni l'acceptation de la
session Clerk par les API. L'activation de cette surface native
exige le maintien des protections contre les abus. La redirection
autorisée `clerk://fr.cleanmymap.app.callback` observée dans
le dashboard n'est pas une preuve de fonctionnement avec le
`scheme` Expo `companion`.

Le premier keystore EAS a eu ses mots de passe exposés :
sa rotation non confirmée, puis la synchronisation des empreintes
SHA-256 (Clerk), SHA-1 (Maps) et le cas échéant la signature
Google Play App Signing, sont des prérequis de publication.
Voir `apps/mobile/README.md` pour la preuve datée.

Les tests doivent injecter leurs variables dans le runner ou utiliser des
fixtures. Ils ne doivent pas dépendre de la présence accidentelle d’un
`.env.local` de développeur. Le garde-fou doit pouvoir s’exécuter sans secret
réel.

Le mobile Expo ne partage pas les secrets web. Si une variable est nécessaire
au bundle, elle doit être explicitement `EXPO_PUBLIC_*` et non sensible; toute
opération nécessitant Clerk secret, Supabase service role, Resend, Stripe,
Sentry auth, Upstash ou Pinecone passe par l’API serveur CleanMyMap.

## Procédure d’évolution

Lorsqu’une nouvelle variable est introduite :

1. définir son propriétaire et sa classification public/secret ;
2. l’ajouter à `.env.local.example`, `src/lib/env.ts` et `src/types/env.d.ts`
   si elle est applicative ;
3. documenter son environnement et son consommateur dans la matrice ;
4. ajouter ou adapter un test du garde-fou si une règle nouvelle est créée ;
5. exécuter `npm run check:env-contract` et les tests ciblés ;
6. ne jamais committer `.env.local`, une valeur réelle ou un fichier
   `.env.development`, `.env.preview` ou `.env.production`.

Le check est exécuté comme contrôle global read-only, dans la CI et sur chaque
arbre `PUSH_CANDIDATE` avant les validations dynamiques. Il ne modifie aucun
fichier d’environnement.
