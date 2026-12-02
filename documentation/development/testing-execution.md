# Testing — exécution et CI

Ce module porte l'installation, les modes de validation, les preuves CI, le triage et les commandes d'exécution.

[Retour au guide canonique](./TESTING.md).

## Installation

```bash
npm install
```

Pour l'application mobile :

```bash
npm install -w apps/mobile
```

Pour les tests E2E Playwright :

```bash
npx playwright install chromium
```

Pour une modification de motion/reveal, exécuter le scénario public dédié
avec Chromium et WebKit :

```bash
npx playwright install webkit
npx playwright test e2e/homepage-reveal.spec.ts --project="homepage chromium" --project="homepage webkit"
```

Le scénario utilise `devices["Desktop Safari"]`, vérifie la visibilité après
hydratation, après scroll et avec `prefers-reduced-motion: reduce`, puis tente
le rendu SSR public avec JavaScript désactivé. Si Next/React conserve la
frontière client streamée avec l'attribut `hidden` dans ce mode, le contrôle
SSR est explicitement `SKIPPED` avec sa cause ; il ne doit pas être confondu
avec un échec de visibilité GSAP. WebKit ne peut être déclaré validé que si
son projet a réellement été exécuté. Cette procédure reste publique et
n'utilise aucun identifiant de production.

Toute modification d’une primitive Motion, d’`IntersectionObserver`, d’une
opacity initiale, d’un reveal ou d’un CSS global de visibilité doit déclencher
au minimum :

- `npm run check:motion` ;
- les tests ciblés de la primitive ou des consommateurs concernés ;
- le scénario WebKit ci-dessus lorsque le comportement navigateur ou le
  calcul de visibilité est concerné.

Le garde `check:motion` doit rester vert avant commit ; il refuse les états
Framer Motion essentiels initialement invisibles et accepte uniquement les
overlays, éléments conditionnels, toasts et décorations explicitement
identifiés.

Les validations Supabase courantes utilisent `npx supabase` contre le projet
distant explicitement lié. Docker local, WSL et Supabase local sont en pause et
ne constituent pas un repli. Depuis `apps/web`, vérifier d'abord l'accès puis
utiliser les contrôles read-only suivants :

```bash
npx supabase projects list
npx supabase branches list --project-ref <project-ref> --output json
npx supabase migration list --linked
npx supabase db push --dry-run
```

Une commande CLI authentifiée réussie suffit pour `CLI_AUTH=PASS`, même si
`SUPABASE_ACCESS_TOKEN` n'est pas présent dans l'environnement ; rapporter la
source séparément dans `CLI_AUTH_SOURCE`. L'authentification CLI et celle du
plugin/MCP sont indépendantes.

Le plugin/MCP est privilégié pour l'inventaire Advisors structuré. Récupérer
séparément `security` et `performance`, avec `ERROR`, `WARN` et `INFO`. Le
fallback CLI exhaustif utilise les options explicites suivantes :

```bash
npx supabase db advisors --linked --type security --level info --fail-on none --output-format json
npx supabase db advisors --linked --type performance --level info --fail-on none --output-format json
```

La sortie CLI par défaut ne constitue pas un inventaire complet. Le garde
`backend:supabase:advisors` reste le contrôle contractuel RLS/security du
dépôt ; il ne remplace pas l'inventaire MCP security + performance.

Le garde applicatif des advisors s'exécute avec
`npm run backend:supabase:advisors:linked` depuis `apps/web` ;
`npm run backend:supabase:advisors` reste son alias compatible. Un retour non
nul avec des constats RLS `INFO` est un résultat de contrôle de sécurité, pas
un `403` d'authentification ; distinguer les deux diagnostics.

Pour diagnostiquer un `403`, vérifier la commande authentifiée, son
`CLI_AUTH_SOURCE`, l'identité CLI via `npx supabase projects list`, puis la
visibilité du projet et de son organisation. Si le projet n'est pas visible,
conclure à un mauvais compte, une mauvaise organisation ou une permission
insuffisante. Un scoped PAT doit seulement disposer de la capacité requise :
`Advisors Read` pour les advisors, `Logs Read` pour les logs et
`Migrations Read-write` pour appliquer des migrations ; Owner/Admin n'est pas
intrinsèquement requis.

`SUPABASE_ACCESS_TOKEN` reste un secret de tooling CLI uniquement : jamais
`NEXT_PUBLIC_*`, jamais runtime applicatif et jamais documenté avec sa valeur.

`npx supabase link --project-ref <project-ref>` configure la cible locale mais
ne prouve pas qu'une migration est appliquée. Seule la comparaison
`npx supabase migration list --linked` des identifiants `local` et `remote`
établit l'alignement de l'historique.

`npx supabase db push`, `npx supabase migration repair` et
`npx supabase db reset` ne corrigent pas un problème d'authentification ou de
scope ; ne pas les utiliser comme remèdes à un `403`. Le `db push` des
migrations canoniques est automatique après les précontrôles de
réconciliation et une demande explicite d'application ; `migration repair`, une
DDL manuelle et `db reset` restent des opérations séparées et non déléguées.
Une opération qui exige un runtime conteneurisé local est
`UNSUPPORTED_CONTAINER_RUNTIME` sur le poste utilisateur.

Un runner CI hébergé et éphémère peut toutefois utiliser ce runtime uniquement
dans une CI explicitement dédiée au replay Supabase.

Ne pas lancer `supabase start`, `supabase status` ou `supabase db reset` dans le
workflow local canonique ; ces commandes restent réservées à cette CI de replay
explicitement dédiée.

### Replay double pour une correction de migration historique

Lorsqu'un correctif doit fonctionner à la fois pour une base reconstruite et
pour une base qui a déjà appliqué une migration publiée, le plan de preuve
comporte deux parcours distincts :

1. **reconstruction complète** : appliquer toutes les migrations dans l'ordre
   canonique sur une base PostgreSQL éphémère autorisée ;
2. **mise à niveau incrémentale** : partir d'une base contenant le contenu
   historiquement publié jusqu'à la migration concernée, puis appliquer les
   migrations suivantes dans l'ordre.

Les deux parcours doivent observer le même contrat final, notamment pour les
RPC redéfinies, les triggers, les contraintes et les grants. Pour une
réconciliation transactionnelle, les scénarios minimaux sont : fait nouveau
après verrouillage historisé dans l'état prévu avec conflit explicite, réimport
d'une place conservant son identité et ses décisions, annulation/réactivation
ne modifiant pas silencieusement l'éligibilité protégée, rollback sans écriture
partielle et refus des rôles non autorisés.

La présence d'un fichier SQL, un test de chaînes, un audit d'arbre ou un
`db push --dry-run` reste un `STATIC_CONTRACT`. Si PostgreSQL n'est pas
effectivement exécuté sur les deux parcours, conserver explicitement
`DB_SEMANTICS_NOT_EXECUTED` ; le dry-run ne valide pas la convergence des bases.

En FULL, `scripts/ci/audit-supabase-release.mjs` résout
`SUPABASE_PROJECT_REF` dans cet ordre : argument `--project-ref`, variable
d'environnement du processus, puis, en exécution locale uniquement, la seule
clé de même nom dans `apps/web/.env.local`. Il ne charge pas les autres secrets
de ce fichier et ne déduit jamais la cible depuis une URL, un projet lié ou une
liste de projets. L'audit vérifie ensuite la visibilité du projet, les
branches, l'historique des migrations, le dry-run et les advisors security et
performance. La santé et les logs doivent être observés par une interface
autorisée puis fournis sous forme d'une preuve JSON liée au même project ref
via `SUPABASE_HEALTH_LOG_REPORT`. Sans référence valide, accès ou preuve
correspondante, le résultat est `BLOCKED_ACCESS` et `RELEASE_READY` reste `NO`.

## Trois modes canoniques

### DEVELOPMENT — défaut

La boucle normale sélectionne selon le blast radius du `WORKTREE` :

```bash
npm run checks:fast
```

Le mode `DEVELOPMENT` est borné à 360 secondes. Il sélectionne les contrôles
selon les fichiers modifiés, leurs consommateurs et le risque réel :

- **Documentation pure** : diff et intégrité Git ciblés en DEVELOPMENT. La
  gouvernance documentaire complète est appliquée avant publication par le
  pre-push et reste incluse dans FULL ; elle n'est pas relancée à chaque boucle
  FAST.
- **Secrets** : l'audit reste obligatoire sur les fichiers staged au pre-commit
  et sur le candidat exact au pre-push. FAST ne le duplique pas ; FULL et DEPLOY
  conservent leurs contrôles canoniques.
- **Correctif local non sensible** : tests de régression ciblés et contrôles
  techniques nécessaires, sans campagne massive ni mesure systématique de
  couverture avant/après.
- **Lot fonctionnel substantiel** : campagne proportionnée au périmètre et à ses
  consommateurs directs, avec mesure de couverture pertinente.
- **Changement sensible** : toutes les preuves de sécurité, AuthN/AuthZ, RLS,
  PostgreSQL, concurrence et intégrité nécessaires.

Ne jamais relancer manuellement un contrôle que les hooks (`pre-commit` /
`pre-push`) exécutent déjà avec une couverture équivalente, sauf nécessité de
diagnostic. Les validations larges non nécessaires à la preuve locale du lot
sont déléguées à la CI (sans attendre systématiquement leur conclusion pour
clôturer une correction ordinaire publiée, en signalant leur statut réel).
Pour la suite Vitest Web (`apps/web/vitest.config.mts`), la configuration par
défaut utilise `pool: "threads"` (`maxWorkers: 6` hors CI), `reporters: ["dot"]`
et `silent: "passed-only"` afin de limiter la charge mémoire et le volume de
sortie tout en conservant erreurs, warnings pertinents, compteurs et codes de
sortie ; pour un diagnostic détaillé ou un artefact, surcharger ponctuellement
avec `--reporter=default --silent=false` ou `--reporter=json --outputFile=...`.
En mode `DEVELOPMENT`, privilégier `npm run test -w apps/web -- <fichier(s)>`
sur les tests directement concernés et leurs consommateurs plutôt que de
relancer la suite intégrale.

Extension aux autres familles de validation :
- **Vitest Mobile** (`apps/mobile/vitest.config.ts`) : `reporters: ['dot']` et
  `silent: 'passed-only'` pour supprimer le bruit `stderr` des tests réussis.
- **Couverture Web** (`apps/web/package.json`) : `test:coverage` impose
  `--pool=forks --maxWorkers=4`. Le pool `threads` avec `@vitest/coverage-v8`
  sous Node 24/Windows provoque un crash natif `0xC0000005` et augmenter
  `maxWorkers` au-delà de `4` sature la RAM des workers V8.
- **Tests Node** (`npm run test:scripts` via `scripts/ci/run-script-tests.mjs`) :
  exécution avec `--test-reporter=dot`, lot parallélisable à
  `--test-concurrency=6` puis lot exclusif à `--test-concurrency=1` pour les
  tests manipulant des preuves de couverture ou gardes Git partagés. Ce
  parallélisme augmente le pic mémoire Node mesuré de `587,4 Mo` à
  `1 142,6 Mo` (`+94,5 %`) en contrepartie du gain de durée.
- **Playwright E2E et SQL/pgTAP** : `playwright.config.ts` utilise le reporter
  compact `"line"` en local comme en CI tout en conservant `workers: 1` et
  `fullyParallel: false` (serveur `localhost:3000` unique, `storageState` Clerk
  partagé et état mutable) ; les preuves SQL/concurrence
  (`run-supabase-sql-proof.mjs`) restent sérialisées sur la base PostgreSQL
  éphémère partagée.
- **Optimisations écartées** : `isolate: false` sur Vitest Web (pollution
  inter-fichiers des `vi.mock` et `globalThis`), `pool: "threads"` pour la
  couverture Web V8 (`0xC0000005`), parallélisation des tests Node exclusifs,
  `workers > 1` sur Playwright et parallélisation des preuves SQL/concurrence.
Une extraction, une création de module, une
modification d'import ou un refactor ne déclenche automatiquement aucun
`quality:cycles`, `quality:duplication`, `quality:complexity`,
`quality:dead-code` ou `quality:top-heavy`, y compris avant staging, commit,
push ou clôture. Le writer attribué (ChatGPT ou Codex) reste responsable de la
conception et peut lancer une vérification ciblée lorsqu'un risque concret le
justifie, sans en faire une condition systématique. Les suites Web/mobile
complètes, la couverture globale, GitNexus, Knip, mutation testing, la campagne
E2E complète et les
audits distants restent également hors DEVELOPMENT. Un contrôle différé est
`SKIPPED_BY_POLICY`, jamais `PASS`.

Pour un changement exécutable, la séquence de gouvernance de couverture est
explicite : changement exécutable → tests adaptés → preuve comportementale et
rapport V8 selon la politique → correction d'une violation → validation →
commit/push. Le runner Web conserve une preuve comportementale liée au candidat
et à sa base exacts, à l'arbre, aux tests réussis et aux empreintes de leurs
sources. Le publisher et le hook pre-push vérifient cette preuve ; ils ne
relancent Vitest que si elle est absente, invalide ou d'un mode insuffisant.
Le contrôle V8 reste séparé et suit `COVERAGE_ENFORCEMENT_SUSPENDED` : suspendu,
il n'est pas requis ; réactivé, le gate exige sa preuve exacte en plus de la
preuve comportementale. Les validations longues s'exécutent sur candidat
immuable avant le verrou `publication-finalization`. Sous verrou, le publisher
rafraîchit les refs, confirme HEAD et origin/main, puis pousse. Si l'une avance
de manière compatible, le candidat est recalculé et seules ses preuves
dépendantes sont réexécutées ; une divergence reste bloquante. Une preuve
absente, non exécutée, invalide ou en échec reste `FAIL`/`BLOCKED`, jamais
`PASS`.

La sélection est dérivée du diff Git du candidat : une modification
documentaire seule ne déclenche pas de couverture ; le Web, le mobile, Node et
Python restent des périmètres distincts. La CI peut vérifier le résultat après
un push vers `main`, mais cette exécution post-publication ne bloque pas le
push déjà accepté. Cette limite est distincte d'une protection de branche
GitHub préalable, qui n'est pas créée ni modifiée par ce dépôt.

Le périmètre Python est sélectionné pour les sources exécutables sous
`maintenance/python/src/` et `maintenance/python/scripts/`, ainsi que pour les
manifestes effectivement consommés par les lanes Python :
`requirements.txt`, `requirements-dev.txt`, `requirements-lock.txt` et le
manifeste source isolé de la lane SonarQube. Une modification de dépendance
déclenche donc l'installation et la validation Python sur le SHA candidat
exact ; une installation réussie seule ne constitue pas une preuve de
compatibilité, et ne remplace pas l'exécution des tests et de la couverture.
Cette sélection n'élargit pas automatiquement les suites Web ou mobile.

### FULL — préproduction exhaustive

`FULL` est déclenché uniquement sur demande explicite ou dans une préparation
Vercel explicitement demandée :

```bash
npm run checks:full
```

`checks:full` examine tous les domaines, indépendamment des fichiers modifiés :
suite Web complète avec `test:coverage` puis `quality:coverage`, tests mobile,
typecheck/lint, scripts/Python, qualité structurelle, sécurité, build, E2E,
Vercel, GitHub Security et Supabase. `test:security` et
`test:regression-gates` sont marqués `ALREADY_PROVEN` lorsqu'ils sont couverts
par la suite Web complète ; une modification du candidat invalide toute preuve
réutilisée. Les accès distants indisponibles restent `BLOCKED_ACCESS` et ne
peuvent jamais produire un FULL vert.

Lorsqu'un `FULL` est explicitement lancé, rapporter chaque échec actionnable
avec son scope et sa preuve. Corriger les fichiers attribués au lot ; préserver
et exclure les chemins étrangers conformément à R07. Un défaut étranger ne peut
être pris en charge qu'après réattribution explicite (R08). Les blocages
externes, décisionnels ou d'environnement restent `BLOCKED_*`, conservent leur
preuve et ne peuvent pas être masqués ni comptés comme un succès.

Une exécution ne lance qu'un seul `FULL` : le runner refuse un second `FULL`
concurrent et ne relance pas automatiquement la campagne lorsqu'une ref
avance. Le SHA candidat est capturé avant le premier contrôle ; le rapport et
la preuve sont conservés sous ce SHA immuable. Si `main` avance pendant la
campagne, le SHA observé à la fin est signalé séparément et ne remplace jamais
le candidat auquel le résultat est attribué.

Le verrou `artifacts/validation/full/running.json` est fail-closed pendant son
initialisation : un fichier vide, partiel, illisible ou d'identité incertaine
reste en place et ne peut pas être récupéré automatiquement. Un verrou valide
dont le propriétaire est absent est réclamé par renommage atomique vers un
chemin privé de récupération ; un seul récupérateur peut donc devenir
propriétaire et la libération reste conditionnée à l'identifiant exact du
processus qui l'a acquis.

La preuve FULL distingue l'observation de l'attestation. Elle conserve
`candidateSha` et `completionSha`, compare l'empreinte du checkout au début et
à la fin via `candidateFingerprint` et `completionFingerprint`, et publie
`checkoutStable`/`attestationStatus`. Une évolution de `HEAD` ou du checkout
rend la preuve `NOT_ATTESTED_CHECKOUT_CHANGED` et force
`RELEASE_READY: NO`. Un checkout `WORKTREE` mouvant n'est jamais présenté
comme `COMMITTED_SNAPSHOT`.

### Orchestration et progression de `checks:full`

Le runner affiche dès le démarrage le SHA observé, le scope, le mode, le
nombre exact de contrôles et la limite de concurrence. Chaque contrôle est
ensuite suivi avec son identifiant, sa catégorie (`Web`, `Mobile`, `Python`,
`Security`, `Governance`, `Quality`, `Build`, `E2E` ou `External`), son état,
sa durée et le compteur réel des contrôles terminés. Les états `PENDING`,
`RUNNING`, `PASS`, `FAIL`, `BLOCKED`, `REUSED` et `NOT_RUN` restent distincts.
En terminal interactif, la ligne de progression est rafraîchie ; en CI ou en
sortie redirigée, chaque événement est horodaté. Un contrôle silencieux émet
également un heartbeat toutes les 15 secondes, sans fabriquer d'ETA ni de
pourcentage autre que le ratio contrôles terminés / contrôles planifiés.

La limite par défaut est de deux contrôles simultanés. Pour diagnostiquer ou
reproduire strictement l'ordre historique, utiliser :

```bash
npm run checks:full -- --max-parallel=1
```

L'ordonnanceur ne chevauche que des contrôles déclarés compatibles et dont les
ressources sont disjointes. Les contrôles de couverture, mutation, ratchets
artefactés, GitNexus, mobile, build, E2E et services externes restent isolés ;
`quality:coverage` attend la preuve `test:coverage` (ou sa preuve exactement
réutilisée) et la couverture mobile attend le test mobile. Une erreur d'un
contrôle n'interrompt pas les contrôles indépendants déjà en cours ; les
dépendants deviennent explicitement `BLOCKED`. Un timeout, une interruption
ou un nettoyage de processus conserve son verdict et ne transforme jamais un
contrôle non exécuté en succès.

Le rapport final ajoute les durées par contrôle, triées par durée décroissante,
et la durée totale. Cette instrumentation mesure le coût observé ; elle ne
modifie ni le périmètre FULL, ni les seuils, ni les baselines, ni les
exclusions. Une amélioration de durée ne peut être annoncée qu'après une
comparaison reproductible avec `--max-parallel=1` sur une candidate et un
environnement comparables.

Dans la CI GitHub, `workflow_dispatch` avec `validation_mode=FULL` sélectionne
explicitement tous les domaines et ne dérive aucun périmètre à partir d'un
diff ; le checkout et les preuves restent liés à `github.sha`. Les événements
pour le ciblage DEVELOPMENT. Un `workflow_dispatch` DEVELOPMENT ne disposant
pas de référence de base conserve un périmètre vide explicite et ne devient pas
automatiquement FULL. La détection considère comme couverture Web les fichiers
instrumentables ainsi que les fichiers techniques qui peuvent modifier sa
politique, son classificateur, son instrumentation ou son gate. Un Markdown
seul, y compris sous `apps/web/`, reste documentaire et ne déclenche pas la
suite lourde. Les preuves Web sont téléchargées à la racine du checkout pour
préserver les chemins canoniques consommés par `quality:coverage` ; une
archive absente, mal placée ou incomplète échoue explicitement.

### Campagnes E2E et SQL éphémères proportionnées

Les workflows `.github/workflows/e2e-supabase.yml` et `.github/workflows/supabase-sql-proof.yml`
s'appuient sur le planificateur `scripts/ci/select-e2e-sql-plan.mjs` :

- **Documentation pure** (`docs_only=true`) ou aucun chemin pertinent : aucune
  instance Supabase éphémère ni aucun scénario Playwright ou SQL n'est lancé
  (`SKIPPED_BY_POLICY`).
- **Correctif local** : le plan transporte les projets (`PLAYWRIGHT_PROJECTS`),
  les fichiers Playwright exacts (`PLAYWRIGHT_TEST_FILES`) et, lorsque le
  catalogue établit une correspondance vérifiée, les titres de scénarios
  (`PLAYWRIGHT_GREP`). Le runner reçoit les chemins sélectionnés comme filtres
  Playwright ; les dépendances `setup`/`teardown` restent celles du projet
  existant. Un changement direct de test ne lance que ce fichier. Pour un
  changement runtime, le catalogue relie les surfaces fonctionnelles aux
  specs/scénarios concernés ; sans relation assez précise, le plan garde tous
  les specs du projet touché. Les preuves AuthZ, persistance, concurrence et
  intégrité ne sont pas écartées par la sélection. Les preuves SQL/concurrence
  (`CMM_SUPABASE_SQL_TARGETS`) restent sélectionnées indépendamment, sans
  rejouer les tests métier Vitest déjà couverts par `ci.yml`.
- **Contrat partagé ou sensible** (migrations, `seed.sql`, `config.toml`, AuthZ,
  `proxy.ts`, infra E2E/SQL) : les intégrations et suites concernées sont
  sélectionnées automatiquement. Une modification du sélecteur/catalogue/runner
  E2E utilise ses tests de contrat sous `test:scripts` et des smokes public et
  authentifié représentatifs. Les changements de configuration Playwright,
  setup/teardown, fixtures, bootstrap ou dépendances transversales gardent la
  campagne projet complète. Une sélection incertaine reste conservatrice.
- **Campagne complète** : planification hebdomadaire (`schedule`) ou
  `workflow_dispatch` avec `validation_mode=FULL`/`RELEASE`. Cette voie ajoute
  les projets publics `compat firefox` et `compat webkit` à la sélection
  Chromium existante ; le projet `compat chromium` reste local seulement pour
  éviter de répéter la campagne Chromium. L'exécution produit des durées
  Playwright par projet/scénario pour suivre le coût réel.

Pour une réception navigateur ciblée, le workflow E2E accepte en
`workflow_dispatch`/`DEVELOPMENT` l'entrée `target_e2e_files` avec un ou
plusieurs fichiers E2E actifs, de premier niveau et mappés au catalogue CI :

```bash
gh workflow run e2e-supabase.yml --ref main \
  -f validation_mode=DEVELOPMENT \
  -f target_e2e_files=e2e/authenticated-enterprise-organization.test.ts
```

Le planificateur choisit seulement les projets associés aux fichiers et ne
lance pas la lane SQL ; il transmet aussi les fichiers exacts au runner au lieu
de réexécuter tout le `testMatch` des projets choisis. Les filtres de scénario
ne sont utilisés que lorsqu'ils sont inscrits au catalogue. Le résumé public
conserve la sélection, le nombre de specs/scénarios, la durée de découverte,
le bootstrap et le processus Playwright, ainsi que les durées observées par
scénario ; les artefacts bruts restent privés et exclus de la publication.
Sans cette entrée, un dispatch manuel DEVELOPMENT n'a
pas de diff fiable et reste conservateur (E2E/SQL complet) ; ne pas l'utiliser
pour exécuter un scénario isolé. L'entrée cible est invalide hors DEVELOPMENT.
Avant le dispatch, lire les runs actifs et l'état de la candidate ; ne pas
relancer un scénario identique sans changement pertinent. Un échec avant le
setup ou le scénario ne prouve pas son comportement. Après l'échec, lire les
logs d'étapes et l'artefact autorisé avant un nouveau dispatch pour localiser
le premier point de rupture. Un `ECONNRESET`, un HTTP 500 ou un timeout sans
trace causale établit le symptôme, pas la cause racine ; la classer comme
inconnue plutôt que d'inférer un crash applicatif.

  Sur un snapshot du checkout Windows avant le correctif final du renderer PDF
  et les adaptations E2E clavier, la campagne complète du 29 novembre 2026 a
  duré 33 min 20 s : 88/120 cas-moteur réussis. Les cas de filtres et reset de
  carte passent sur les trois moteurs. Les échecs restants couvrent des
  sélecteurs/contrôles publics à rapprocher du DOM courant (annuaire, formulaires
  et rapports), des requêtes/chunks qui ne se chargent pas (homepage, carte
  Firefox, chat Firefox) et des timeouts Playwright/Next, surtout sous WebKit.
  Le téléchargement PNG de la carte n'est pas validé sous WebKit : le menu
  clavier a produit CSV/GeoJSON mais l'attente du téléchargement PNG a expiré.
  Une attente du renderer PDF fondée sur l'identité du `Document` a été
  corrigée pour utiliser l'URL blob réelle et `readyState` ; les tests unitaires
  et popup WebKit ciblés passent. Les 9 tests PDF ciblés passent sur les trois
  moteurs ; `%PDF-` reste vérifié uniquement sous Chromium. Sa couverture V8 est
  78,88/78,94/81,25/81,81 % (statements/branches/fonctions/lignes). Les tests
  Firefox/WebKit valident le HTML/CSS A4, la sécurité et un `print()` simulé ;
  ils ne valident pas l'impression native. La campagne complète n'a pas été
  relancée après cette correction. Le test WebKit de préférences passe au rerun
  avec assertion d'état radio ; le parcours de méthodologie reste en échec de
  synchronisation entre fixture de persistance et bannière consentement chargée
  dynamiquement, et l'export PNG WebKit reste en échec après CSV/GeoJSON.
  Le précédent résultat 78/120 (42 échecs) n'a pas
  d'artefact JSON : son détail scénario par scénario reste incertain.

  La configuration Playwright a expiré à 120 s en lançant son serveur Next.
  Une campagne V8 indépendante tournait alors et utilisait environ 2,2 Go ; le
  lancement manuel du serveur a pris 53 s sous cette charge, contre 2,8 s lors
  d'un essai précédent. Revalider hors contention. Les parcours authentifiés Clerk
  Development/Supabase éphémère et les mesures de performance restent
  `NOT_RUN`. Les moteurs restent en validation jusqu'à une campagne applicable
  verte ; leur sélection seule ne prouve pas la compatibilité.

Les caches CI portent uniquement sur `node_modules` (clé sur `package-lock.json`
et `apps/web/.nvmrc`) et `~/.cache/ms-playwright` (clé sur le lockfile Playwright
et la sélection Chromium seule ou les trois moteurs) ;
aucun état de base PostgreSQL/Supabase mutable n'est mis en cache. En CI,
Playwright fonctionne avec `retries: 0` par défaut (`PLAYWRIGHT_CI_RETRIES=1`
opt-in uniquement) afin de ne pas masquer les tests instables, et les suites
indépendantes (intégration SPOGOMI vs E2E persistants ; preuves SQL/pgTAP/concurrence)
continuent de s'exécuter même si une suite indépendante échoue. Les durées par
preuve et par scénario sont instrumentées via `scripts/ci/ci-timing-report.mjs`
et `run-supabase-sql-proof.mjs` dans `GITHUB_STEP_SUMMARY` et les artefacts
publics expurgés.

### DEPLOY — validation Web autonome pour une demande Vercel

Le profil DEPLOY est une attestation distincte de FULL :

```bash
npm run checks:deploy -- --deployment-ref=<sha-production-verifie> --deployment-proof=<preuve-vercel.json>
npm run release:check -- --sha=<sha-valide> --target=production --profile=deploy
```

DEPLOY est indépendant de FULL. Si aucun SHA de la Production active ne peut
être vérifié, le bootstrap explicite est :

```bash
npm run checks:deploy -- --bootstrap-unverified-production
npm run release:check -- --sha=<sha-valide> --target=production --profile=deploy
```

Le bootstrap vérifie l'alias actif via l'API Vercel, exige l'absence de
provenance Git et valide l'inventaire Web du candidat publié. Il n'écrit pas de
référence historique. Ses contrôles couvrent build, sécurité, intégrité,
configuration Vercel, compatibilité Supabase et tests critiques sélectionnés.

Lorsque le SHA de production est vérifié mais que le diff publié n'a aucun
changement Web, `--validate-web-inventory` conserve la référence attestée et
valide l'inventaire Web complet. La preuve sépare le diff Git réel du scope
`WEB_INVENTORY`; elle ne requiert ni FULL ni une campagne Mobile, Python, E2E ou
de couverture globale.

Lorsqu'une preuve DEPLOY doit être produite dans un `DYNAMIC_CANDIDATE`, lancer
le runner avec `--dependency-mode=isolated` : les builds Web et les exécutables
Vitest doivent résoudre leurs dépendances depuis l'arbre candidat. Fournir
`SUPABASE_PROJECT_REF` dans l'environnement du runner; le préflight transmet
explicitement cette référence aux contrôles Supabase en lecture seule et ne
dépend pas du marqueur de liaison local ignoré.

Pour publier automatiquement la candidate validée sur `origin/main`, le
workflow explicite ajoute une attribution complète des fichiers du chantier :

```bash
npm run checks:deploy -- --auto-publish \
  --candidate-file=<chemin-1> --candidate-file=<chemin-2> \
  --publish-attribution=<sha-commit-local>=<chemin-attribue> \
  --deployment-ref=<sha-production-verifie> \
  --deployment-proof=<preuve-vercel.json> \
  --commit-message="feat(scope): publish validated candidate"
```

`--auto-publish` est réservé à DEPLOY. Avant toute validation, le runner
capture un index temporaire dérivé de `HEAD`, puis y matérialise explicitement
les fichiers `--candidate-file`, qui attribuent le seul commit que ce run crée.
Chaque commit antérieur à publier doit être attribué explicitement par SHA avec
une option répétée `--publish-attribution=<sha-commit>=<chemin>` ; plusieurs
chemins d'un même commit peuvent être déclarés séparément. Le publisher
énumère tous les commits de `origin/main..HEAD` et compare chacun de leurs
chemins modifiés à son attribution, même si un changement est annulé ensuite.
Le scope cumulatif depuis Production Vercel reste celui des validations ; il
n'accorde aucune attribution aux commits publiés. Les modifications étrangères staged,
unstaged, untracked ou ignorées restent hors de cet index et du commit, sans
bloquer ce candidat indépendant. Un chemin attribué manquant ou généré
(`artifacts/`, `coverage/`, `.next/`, `dist/`, `build/`, rapports de test ou
`.vercel/`), ou une opération Git en cours, bloque la candidate concernée ;
aucun secret ou artefact ne peut être ajouté implicitement. Le fichier de
preuve Vercel reste une entrée de validation, pas une partie de la candidate.

L'interface bas niveau `npm run publish:main` exige `CMM_ATTRIBUTED_COMMITS`,
un tableau JSON d'objets `{ "commitSha": "<sha>", "files": ["<chemin>"] }`.
Chaque commit de la plage doit avoir une attribution non vide et chaque chemin
modifié doit appartenir à ses lots attribués ; une attribution manquante,
étrangère à la plage ou une comparaison impossible arrête la publication.

La preuve Vercel normale identifie le commit Git de la dernière Production
effectivement vérifiée et contenir `provider=vercel`, `projectName=web`,
`rootDirectory=apps/web`, `target=production`, `verified=true`, une
`verificationMethod` explicite, l'identifiant du projet et du déploiement,
ainsi que l'alias Production. DEPLOY vérifie ensuite ces données en lecture
seule via l'API Vercel authentifiée : projet `web`, racine `apps/web`, dépôt
`maxd4/CleanmyMap`, déploiement actif `production` en état `READY`, SHA Git
cohérent et alias attaché à ce déploiement. `verified=true` dans le fichier
local ne constitue jamais une preuve indépendante ; l'absence, l'illisibilité
ou l'incohérence de la vérification Vercel bloque le mode normal. Le plan
calcule alors les changements par
`git diff <sha-production-verifie>..<candidate-sha>` sur un candidat `main`
propre. Une base `--base-ref` arbitraire, plus récente ou différente de cette
référence est refusée ; une référence absente, non ancestrale ou sans preuve
de provenance bloque également le mode normal. Le bootstrap est une option
séparée et ne se rabat jamais silencieusement sur le contenu vide du worktree
après publication.

Pour une portée Web exploitable, DEPLOY vérifie l'intégrité du candidat,
l'audit des secrets, les tests de sécurité et de régression Web, les tests
co-localisés affectés, le typecheck, ESLint, le build production et le
préflight Vercel. Les audits de dépendances, la cohérence lockfile, les
contrats de migrations et le smoke Web sont ajoutés uniquement lorsque les
fichiers affectés le nécessitent. Une modification limitée aux scripts de
`package.json` ne lance pas l'audit npm ; une modification de `dependencies`,
`devDependencies`, `optionalDependencies` ou `overrides` le déclenche et rend
l'absence de mise à jour du lockfile bloquante.
Pour une candidate mixte, les changements `apps/mobile/` ajoutent les
contrôles Mobile (typecheck, tests, sécurité et lint), et les changements
`e2e/` ajoutent la sécurité des artefacts et la campagne E2E. Un DEPLOY qui ne
contient aucun changement Web exploitable reste bloqué ; ces contrôles
supplémentaires ne transforment pas un DEPLOY Web incomplet en succès. Python,
mutation testing, couverture globale et audits structurels restent hors plan
sans dépendance démontrée.

L'attestation est conservée séparément sous
`artifacts/validation/deploy/<sha>.json`, liée au SHA, à l'arbre candidat, à
la base vérifiée et à la liste exacte des contrôles planifiés. Elle ne peut
jamais être interprétée comme une preuve FULL. `release:check` n'autorise
`RELEASE_READY: YES` que si tous les contrôles DEPLOY planifiés sont présents,
réussis, non bloqués, non omis, et si la provenance `origin/main`, le projet
Vercel `web`, `apps/web`, la cible `production` et
`git.deploymentEnabled=false` sont vérifiés. Aucun déploiement n'est déclenché
par ces commandes.

Lorsque `--auto-publish` atteint `PASS`, le runner vérifie une dernière fois
l'empreinte du worktree et l'identité de `HEAD`, restaure l'index réel, puis
stage uniquement l'allowlist attribuée. Il exige que l'arbre staged soit
strictement égal à l'arbre validé, exécute `precommit:guard`, crée un commit
isolé sur `main`, rejoue la release gate en mode publication différée et
réutilise `publish-main.mjs` pour le push fast-forward avec le SHA distant de
base attendu. Le hook `pre-push` reste applicable. Après le push, `HEAD` et
`origin/main` doivent être identiques et la divergence doit être `0/0`.

Une modification apparue après la validation, un SHA ou arbre différent, une
validation absente ou bloquée, un fichier étranger, un secret, une divergence
distante ou un échec de guard/push bloque la publication. Un échec après le
commit peut laisser ce commit local, mais ne doit jamais être présenté comme
publié ; il faut alors traiter explicitement ce commit avant toute nouvelle
tentative. Ce cycle ne déclenche aucun déploiement Vercel et ne modifie pas
Supabase.

### RELEASE — publication contrôlée

Après un FULL vert sur le SHA exact, vérifier :

```bash
npm run release:check -- --sha=<sha-valide> --target=production
```

La commande exige un worktree propre, une preuve FULL v2 persistée pour le SHA
exact, la couverture de tous les contrôles FULL requis sans échec ni résultat
préexistant, une provenance `origin/main` dont le SHA distant correspond au
candidat, et une cible Vercel `web` / `apps/web` avec une cible attendue
`production` explicitement égale à la cible réellement fournie par
`--target`. `git.deploymentEnabled: false` reste requis pour empêcher les
déploiements Git automatiques. Elle n'exécute aucun déploiement. Une commande
Vercel explicite reste nécessaire après cette preuve.

Chaque exécution produit un rapport avec `VALIDATION_MODE`, `CANDIDATE_SCOPE`,
`ELAPSED_SECONDS`, `TIME_BUDGET_SECONDS` (`none` pour `FULL`),
`CHECKS_PASSED`, `CHECKS_FAILED`,
`CHECKS_NOT_RUN` et `VERDICT`. `TIME_BUDGET_EXCEEDED` et
`NOT_RUN_TIME_BUDGET` restent des résultats explicites pour les modes qui ont
un budget, jamais des succès.

Les alias historiques suivants restent disponibles pour compatibilité ; ils ne
constituent pas une autorisation implicite de lancer `FULL` :

```bash
npm run checks:changed
npm run checks
```

Ils convergent respectivement vers `DEVELOPMENT` et `FULL`. Les commandes
spécialisées restent utiles pour une preuve isolée :

```bash
npm run typecheck
npm run lint
npm run test:scripts
npm run test
npm run test:coverage
npm run quality:coverage
npm run build
npm run quality:dead-code
```

La commande canonique `npm run lint` utilise le seuil natif ESLint
`--max-warnings=0` : tout nouveau warning est bloquant, comme toute erreur.
Les modes `DEVELOPMENT` et `FULL`, ainsi que la CI qui appellent ce lint,
conservent ce même contrat.

Les états de contrôle sont `PASS`, `FAIL`, `SKIPPED_BY_POLICY`, `NOT_RUN`,
`BLOCKED_ACCESS`, `BLOCKED_ENVIRONMENT` et `BLOCKED_DECISION`. Pendant FULL,
aucun état autre que `PASS` ou `ALREADY_PROVEN` ne peut contribuer à
`RELEASE_READY: YES`. Les scopes Git `WORKTREE`, `STAGED`, `PUSH_CANDIDATE` et
`DYNAMIC_CANDIDATE` décrivent le candidat contrôlé ; ils ne constituent pas de
nouveaux modes.

Le gate `quality:cycles` est actuellement `SKIPPED_BY_POLICY` par décision
explicite : ses commandes restent vérifiables, mais ne lancent pas GitNexus et
ne produisent aucune mesure de cycles. Ce statut est conservé dans les preuves
et doit rester distinct de `PASS` jusqu'à une réactivation documentée.

La lane maintenance reste disponible à part, comme compatibilité spécialisée :

```bash
npm run checks:maintenance
```

Ou directement :

```bash
powershell -ExecutionPolicy Bypass -File scripts/ci/run_checks.ps1 -Scope full
```

Les E2E ne sont pas lancés automatiquement par défaut.

## Preuves des contrôles de sécurité CI

Les contrôles de sécurité existants conservent chacun leur propre sémantique et
leur propre niveau de preuve. Ils peuvent produire `PASS`, `FAIL`,
`SKIPPED_BY_SCOPE` ou `NOT_RUN` ; aucun de ces états n'est converti en score
global de cybersécurité. Les tests AuthN/AuthZ/API restent des tests
comportementaux et ne sont pas transformés en scanners.

`security:secrets`, `security:dependencies`, `check:github-actions` et
`check:semgrep` écrivent, à partir de leur exécution courante, une evidence JSON
compacte sous `artifacts/security-evidence/`, liée au `candidateSha`. L'audit
des secrets n'écrit que le nombre de findings et des métriques non sensibles ;
il ne téléverse aucun rapport brut. Les messages utiles d'une policy restent
dans les logs et les contrôles restent bloquants en cas d'échec.

Semgrep conserve deux preuves séparées : l'analyse architecturale et les tests
de fixtures. Un manque d'outil est `NOT_RUN`, une analyse exécutée avec des
findings est `FAIL`, et une fixture en échec ne devient pas un finding
architectural. CodeQL n'est pas dupliqué dans `ci.yml` : son workflow et son
SARIF natifs restent la source de preuve CodeQL.

Le planner continue de distinguer `dependencyGraphRelevant` et
`dependencyAuditRelevant` pour la sélection des contrôles locaux et des autres
jobs. Sur chaque `push` vers `main` et chaque `pull_request` ciblant `main`, le
job GitHub `dependency-audit` s'exécute toutefois indépendamment du scope et
produit uniquement la preuve de son exécution réelle. Il lance d'abord `node --test
scripts/security/audit-dependencies.test.mjs`, puis le véritable
`npm run security:dependencies`. Les Job Summaries sont produits dans les
jobs qui exécutent réellement ces contrôles et les JSON compacts sont
conservés à court terme ; aucun job final ne télécharge des rapports bruts
uniquement pour agréger un résultat.

Le même planner expose `securityToolingRelevant`. Un changement sous
`scripts/security/` sélectionne le job `web-static`, qui exécute alors
`node --test scripts/security/workflow-security-contract.test.mjs
scripts/security/zap-baseline-contract.test.mjs`. Le test
`audit-dependencies.test.mjs` reste exécuté par le job `dependency-audit`, et
les fixtures/règles Semgrep restent couvertes par `npm run check:semgrep`.
Ce signal ne devient pas `web_code_relevant` et ne déclenche pas de build Web
sans contrat applicatif modifié. De même, `mobile-validation` s'exécute sur
chaque `push` vers `main` et chaque `pull_request` ciblant `main`, avec ses
contrôles sécurité, typecheck, tests, couverture et lint ; `scope` reste
disponible pour les contrôles conditionnels des autres jobs.

## Triage des échecs CI

Avant d'attribuer un échec au lot courant, comparer le workflow, le job, le
step et l'environnement avec un run antérieur pertinent.

- Si le même step était déjà rouge avant le lot et qu'aucun fichier causal
  n'est touché, classer l'échec `PREEXISTING_CI_FAILURE` pour en conserver la
  provenance. Lorsqu'un `FULL` a été explicitement lancé, cette classification
  n'autorise toutefois pas à laisser l'erreur actionnable rouge : elle doit
  être corrigée dans l'exécution courante, quel que soit le périmètre initial.
- Si `npm ci` échoue sur Windows avec un fichier verrouillé ou `EPERM`, classer
  le blocage `HOST_ENVIRONMENT` et conserver le diagnostic exact : chemin,
  opération et erreur native.
- Un `npm install` réussi après cet incident ne constitue pas une preuve
  équivalente à `npm ci` ; signaler explicitement la différence.
- Un override npm qui force une version hors de la plage semver déclarée par
  un consommateur est une mitigation temporaire et doit être signalé comme
  dette, jamais présenté comme la résolution durable.
- Pour une erreur `server-only`, appliquer uniquement cette méthode de
  classification et comparer les runs pertinents. Ne pas transformer le bug
  observé en comportement attendu dans la documentation.

Les classes `PREEXISTING_CI_FAILURE` et `HOST_ENVIRONMENT` décrivent la preuve
du blocage ; elles ne rendent pas la validation courante verte et doivent
rester distinctes de `PASS`, `FAIL` et `NOT_RUN`.

Pour les validations pré-commit obligatoires, y compris couverture quand elle
est bloquante, Vitest, Playwright sur Chromium/Firefox/WebKit, PostgreSQL, E2E,
CI et intégration, construire un candidat immuable depuis un index isolé et
exécuter la preuve avant commit. Après réussite, commiter exactement ce
candidat. Les contrôles qui exigent son SHA commité doivent réussir sur ce SHA
avant de pousser immédiatement et vérifier le SHA distant. Seules les
modifications touchées par un défaut obligatoire démontré et non résolu restent
dirty/hors staging. Avant une clôture partielle, inventorier les changements,
démontrer les dépendances bloquantes et publier les lots indépendants conformes.
Un worktree dirty, l'absence V8, une divergence globale ou une attribution
historique inconnue ne bloque pas ; justifier factuellement toute publication
non réalisée dans le rapport final. Un échec exige diagnostic et correction attribuée avant
nouvelle validation ; seuls les changements affectés par un défaut obligatoire
démontré et non résolu restent dirty/hors staging. Publier chaque sous-ensemble
indépendant conforme, même si une campagne globale échoue ou reste incomplète.
Avant toute clôture partielle, inventorier les changements restants, démontrer
leurs dépendances bloquantes et publier les lots indépendants conformes. Un
worktree dirty, une absence V8, une divergence globale ou une attribution
historique inconnue ne bloque pas. Ne jamais contourner un hook, une protection
GitHub ou un contrôle obligatoire.
Les résultats historiques Firefox/WebKit ci-dessus ne changent pas de statut
avant qu'une nouvelle campagne réelle soit exécutée sur le candidat courant.

## Commandes ciblées

```bash
npm run security:secrets
npm run check:root-files
npm run check:doc-governance
npm run check:stack-doc-drift
npm run check:agent-skills

npm run typecheck
npm run lint
npm run test:scripts
npm run test
npm run test:security
npm run test:regression-gates
npm run build

npm run typecheck -w apps/mobile
```

## Découverte ciblée des tests d'un changement

L'inventaire de fichiers et les métriques de couverture ne sont pas une
sélection de validation suffisante. Pour localiser les tests, réutiliser le
graphe d'imports existant et les propriétaires ci-dessous, plutôt qu'un
nouveau registre manuel de tous les tests.

| Besoin | Point d'entrée technique |
|---|---|
| Politique de sélection locale et groupes Web | `scripts/checks/validation-policy.mjs` |
| Sélection de lanes CI sur diff | `scripts/ci/detect-scope.mjs` |
| Imports directs, consommateurs et tests | `scripts/reports/generate-architecture-import-graph.mjs` |
| Métriques par module, couverture attestée ou non | `scripts/reports/generate-module-test-metrics.mjs` |
| Inventaire de contrôles contextualisé | [quality-check-coverage-matrix.md](./quality-check-coverage-matrix.md) (SNAPSHOT) |
| Projets navigateur | `e2e/` et catalogue `scripts/ci/e2e-project-catalog.mjs` |
| Contrats SQL | `apps/web/supabase/tests/`, migration, test de contrat et lane PostgreSQL concernée |

Pour chaque fichier modifié, relever les tests voisins, les importeurs de
test, les consommateurs de production et leurs tests. Compléter par les
références indirectes (HTTP, RPC, RLS, jobs, imports dynamiques, fixtures et
configurations), puis appliquer la politique de validation et le risque réel.
L'absence d'arête ou de test homonyme n'est pas une preuve d'absence de test.
Les groupes security/regression du sélecteur ne garantissent pas à eux seuls
la couverture du changement. Le rapport de métriques par module ne remplace
pas les fichiers de preuve et leur provenance.

Pour préparer un plan sans lancer les tests, l'owner expose :
```text
node scripts/checks/validation-policy.mjs --scope changed --changed-file apps/web/src/lib/actions/publication.ts --json
```
Cet exemple produit le plan du sélecteur sur les chemins fournis, pas une
preuve d'exécution. Compléter le plan par les tests directement pertinents
avant de lancer les commandes du workspace. Conserver séparément Web,
Mobile, Node, Python, E2E et PostgreSQL ; ne pas déclencher FULL ni supprimer
une preuve requise pour satisfaire un budget de temps ou de contexte.

### Itérations Web locales et télémétrie Vitest

Le runner canonique `scripts/ci/run-targeted-web-coverage.mjs` conserve sa
sélection `vitest related` complète pour les preuves de commit/publication. Il
accepte un override ponctuel `--maxWorkers=2|4|6|11`; le défaut Vitest reste
inchangé. Il journalise les suites sélectionnées, les phases réellement
horodatées, la durée totale, le temps CPU, le RSS maximal échantillonné et le
plafond de workers. Les rapports JSON Vitest sont archivés sous le dossier de
publication du SHA avec un fichier d'identité contenant SHA, base et empreinte
du rapport. `TIMEOUT`, `INTERRUPTED`, `FAIL` et `PASS` restent distincts ; un
timeout est plafonné à 30 minutes et termine le processus enfant.

Pour comparer les workers sur une sélection historique attestée, utiliser
`scripts/ci/benchmark-vitest-workers.mjs` dans un `DYNAMIC_CANDIDATE` créé par
`run-dynamic-candidate-check.mjs`, avec `--workers=2,4,6,11` afin de comparer
les réglages dans le même snapshot et sans réinstaller les dépendances à chaque
passage. Il relance `vitest related` sur les chemins runtime attestés puis
exige les mêmes compteurs de suites et de tests ; il conserve le rapport JSON
et les mesures séparées. Aucun chemin de test n'est passé en argument un à un,
ce qui évite la limite de longueur de commande Windows.

Pour raccourcir une itération locale après modification d'un module très
central, `scripts/ci/run-vitest-graph-focus.mjs` dérive les tests candidats du
graphe architectural construit sur le snapshot Git exact :

```text
node scripts/ci/run-vitest-graph-focus.mjs --base-ref=<base-sha> --target=apps/web/src/lib/env.ts --depth=1 --maxWorkers=4
```

Cette observation ne produit jamais une preuve comportementale réutilisable et
ne remplace pas le runner canonique. Le graphe est une projection statique ;
ses limites, chemins non importés et associations indirectes doivent rester
considérés. La validation finale garde tous les consommateurs sélectionnés par
Vitest. Pour `env.ts`, l'import partagé provoque une sélection large par
construction : la découverte graph-focus permet d'itérer sur les tests proches
à faible profondeur, puis la campagne complète reste requise avant publication.
