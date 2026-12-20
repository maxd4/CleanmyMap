# Testing — surfaces et intégration

Ce module porte les validations des surfaces applicatives et les preuves d'intégration.

[Retour au guide canonique](./TESTING.md).

## Regression gates

La commande canonique est :

```bash
npm run test:regression-gates
```

La composition exacte de cette suite est définie par le code courant dans :

```text
scripts/checks/validation-policy.mjs
```

Ne pas maintenir dans la documentation une deuxième liste de fichiers de test.

Cette suite protège notamment les contrats à fort risque autour :

- du contrat unifié des actions ;
- de la cohérence registry/navigation ;
- des invariants Vercel explicitement couverts ;
- des routes protégées et du proxy.

Lorsqu'un chantier migre un contrat déjà protégé par ces gates :

1. ajouter ou adapter le garde-fou ;
2. préférer un changement additif et compatible lorsque la migration l'exige ;
3. migrer les consommateurs par périmètre cohérent ;
4. supprimer l'ancien chemin uniquement après validation du contrat cible.

Une baseline, une fixture ou un test de garde ne doit pas être modifié uniquement
pour faire disparaître un échec. Vérifier d'abord si le changement fonctionnel
attendu justifie réellement l'évolution de la preuve.

## E2E

### Mode Supabase lié uniquement

Sur le poste utilisateur, Docker est en pause complète : aucune validation ne
doit démarrer ou sonder Docker, WSL ou Supabase local. Les migrations destinées
au projet lié utilisent exclusivement la CLI Supabase, après vérification
read-only de la cible, de l'historique, du dry-run et des contrôles de sécurité.
La commande d'application et la vérification post-application sont décrites
dans [`testing-execution.md`](testing-execution.md).

La lane GitHub Actions éphémère décrite ci-dessous peut encore utiliser un
runtime Docker fourni par son runner pour une preuve PostgreSQL isolée ; cela
ne constitue ni une action locale Codex ni le chemin d'application du projet
lié. Si cette lane est indisponible, la preuve reste
`DB_SEMANTICS_NOT_EXECUTED`.

Lister les E2E locaux sans persistence Supabase :

```bash
npm run test:e2e:list
```

Exécuter :

```bash
npm run test:e2e
```

Pour la preuve locale ciblée du ruban de navigation, utiliser la configuration
canonique versionnée sous `e2e/` :

```bash
npm run test:e2e:navigation:local
```

La campagne publique de compatibilité navigateur se lance séparément :

```bash
npm run test:e2e:compat
```

Elle réutilise les six suites publiques sélectionnées littéralement dans
`playwright.config.ts` et teste Chromium, Firefox et WebKit. La commande
historique `npm run test:e2e` reste inchangée. Dans la lane éphémère, `FULL`,
`RELEASE` et le planning hebdomadaire exécutent ces mêmes suites sur Firefox et
WebKit en complément des projets Chromium déjà sélectionnés ; Chromium n'est
pas répété via `compat chromium`. Les durées par projet/scénario sont ajoutées
au résumé CI. Le décompte des scénarios exécutés exclut ceux sans tentative
effective. Les scénarios ignorés, non exécutés et les retries récupérés restent
distincts. La somme des tentatives mesurées n'est pas le temps mural du runner ;
un total incomplet n'est pas publié comme une durée exhaustive.
Le diagnostic compact reste borné à 4 Ko par défaut et ne déduit pas un PASS
d'un rapport vide, incomplet ou dont les compteurs contredisent le statut.
WebKit Playwright sur runner Linux ne prouve pas Safari réel sur macOS/iOS.

Ces commandes sélectionnent uniquement les projets Playwright locaux qui ne
requièrent pas de base Supabase mutable. Les E2E persistants ne sont pas une
obligation pour chaque petit commit : la lane GitHub Actions les sélectionne à
partir des dépendances du diff. Du 13 décembre 2026 au 13 mars 2027 inclus,
les campagnes applicatives automatiques sur push et la campagne complète
hebdomadaire sont suspendues par `scripts/ci/e2e-campaign-policy.mjs` et
signalées `SUSPENDED / NOT_RUN`. Les dispatchs manuels DEVELOPMENT et les modes
`FULL`/`RELEASE` restent exécutables; la réactivation automatique intervient le
14 mars 2027. Les preuves SQL, les tests SPOGOMI indépendants de Playwright et
la portabilité des scripts restent actifs, et aucune campagne E2E n'est
exigée systématiquement pour clôturer un lot de développement. Les projets
entreprise, SPOGOMI public, SPOGOMI authentifié, actions, signalements, compte
et IA restent distincts.
Pour SPOGOMI Cachan, le scénario mixte conserve toutes ses assertions HTTP et
PostgreSQL pendant cette fenêtre; seule sa dernière étape Chromium est marquée
`SUSPENDED / NOT_RUN`. Le plan distingue donc `run_spogomi_integration` de
`run_spogomi_browser`. Le job garde Supabase éphémère et ses contrôles d'accès
pour l'intégration métier, mais ne restaure ni n'installe les navigateurs si
aucune autre campagne persistante ou validation navigateur n'est sélectionnée.
Le lancement direct du scénario conserve le parcours navigateur complet par
défaut; les campagnes manuelles `FULL`/`RELEASE` restent complètes.
Les lanceurs locaux d'inventaire ciblé restent disponibles sans appeler Docker
ni le cycle de vie Supabase :

```bash
npx playwright test --list --project="enterprise organization" --project="spogomi public" --project="spogomi authenticated"
```

La lane `.github/workflows/e2e-supabase.yml` utilise un runner Linux GitHub
hébergé et éphémère. Le bootstrap Supabase utilise une configuration temporaire
qui désactive les migrations applicatives et le seed ; après démarrage des
services, un unique `supabase db reset` avec la configuration canonique applique
les migrations `apps/web/supabase/migrations/` et charge
`apps/web/supabase/seed.sql`, puis la lane lance
Next.js contre cette instance locale du runner, puis arrête la stack. Elle
vérifie les identifiants Clerk Development avant l'installation et le démarrage
de l'environnement éphémère ; leur absence arrête la lane sans rejouer les
migrations. Les PR externes échouent avant l'accès aux secrets. Aucun projet
Supabase distant, URL de production ou clé de production ne doit être injecté.
Cette lane applicative ne lance pas le runner pgTAP/SQL/concurrence. Elle peut
échouer sur Clerk ou Playwright sans modifier l'attestation SQL ni bloquer à
elle seule la convergence.

En mode `DEVELOPMENT`, un diff limité à l'entreprise sélectionne son projet
Playwright et son contrat PostgreSQL ; il ne lance pas SPOGOMI. Les migrations
SPOGOMI nommées sélectionnent les contrats SQL liés au sous-domaine, sans
lancer toutes les campagnes E2E. Une migration non qualifiée ou une surface
transversale reste conservatrice. `FULL`, `RELEASE` et le déclenchement
hebdomadaire exécutaient la campagne E2E complète avant la fenêtre de
suspension. Pendant celle-ci, les dispatchs `FULL`/`RELEASE` restent actifs,
le planificateur hebdomadaire marque l'E2E `SUSPENDED / NOT_RUN`, et les
workflows SQL distincts conservent leurs déclenchements et preuves.

L'installation Node, le démarrage Supabase et le replay des migrations/seed
ont des étapes Actions séparées. La lane E2E journalise séparément les deux
phases Clerk, le démarrage du serveur Web et la durée totale Playwright dans ses
logs assainis.
Playwright reste à un worker : ses identités Clerk et fixtures PostgreSQL ne
sont pas indépendantes. Les résultats déjà actifs ne sont pas annulés par un
push ultérieur. Une erreur de préflight interrompt les étapes dépendantes ; les
étapes de nettoyage restent exécutées.

La chronologie documentée de l'incident de démarrage et de replay du
14 novembre 2026 est conservée dans
[`supabase-ephemeral-validation-2026-11-14.md`](../operations/audits/supabase-ephemeral-validation-2026-11-14.md).
Elle distingue les causes démontrées, les corrections publiées, les preuves
partielles et les écarts restant non attribués ; elle ne constitue pas une
validation permanente ni une autorisation de relance aveugle.

Cette lane utilise donc Clerk Development réel et une instance Supabase
éphémère. Les sorties Playwright authentifiées restent locales au runner pour le
diagnostic et ne sont jamais téléversées. L'artefact public est construit dans
`artifacts/ci/public-evidence/<githubRunId>/`, limité par allowlist et quota,
puis contrôlé par
`scripts/checks/check-public-e2e-artifact.mjs`; il ne contient qu'un résumé
synthétique ou une capture explicitement autorisée, jamais de `storageState`,
cookie, trace, HAR, vidéo, header ou token.

L'étape de démarrage demande à la CLI une sortie structurée JSON, conserve la
même suppression du journal brut et ne passe jamais `--ignore-health-check`.
En cas d'échec, `scripts/ci/diagnose-supabase-start.mjs` publie uniquement un
diagnostic borné : catégorie et code stable, phase, service Supabase connu,
versions, disponibilité du daemon, état des images et du réseau Docker,
conflits de ports, santé et présence des services indispensables à cette lane
(`db`, `kong`, `rest`, `storage`), `supabase status`, contrat minimal de
`apps/web/supabase/config.toml` et durée observée. Le script partagé
`scripts/ci/start-supabase-ephemeral.sh` conserve temporairement les logs privés
et interroge les événements Docker de la fenêtre de démarrage; le diagnostic
ne publie que le premier signal spécifique allowlisté, le service reconnu et,
si disponible, son code de sortie. Un message générique ne masque pas un signal
spécifique trouvé plus loin dans le journal. Les événements Docker `die` et
`destroy` sont des événements de cycle de vie/cleanup, pas la cause initiale ;
ils sont publiés séparément avec un type `lifecycle` ou `cleanup`. L'état du
réseau est déterminé par le nom exact fourni par le workflow appelant ; il ne
dépend pas d'un préfixe `supabase`.
Pendant `supabase start`, le runner conserve aussi temporairement les logs du
conteneur PostgreSQL et ses fichiers JSON internes dans son espace privé
jusqu'à l'extraction du diagnostic, puis les supprime avec les autres journaux.
Le diagnostic n'en publie que le
SQLSTATE, un type PostgreSQL de la liste autorisée et, si le serveur le fournit,
un emplacement numérique d'instruction, ainsi qu'un indicateur de disponibilité
du journal PostgreSQL. Un identifiant de migration n'est publié que lorsqu'une
ligne d'échec le rattache explicitement ; un nom de migration simplement voisin
du SQLSTATE reste non attribué. Si le journal contient l'instruction fautive,
son texte reste privé et l'ID n'est attribué que lorsque cette instruction
correspond de façon unique au contenu d'une migration du candidat.
Les sondes ne publient ni ce nom, ni nom d'image, ni sortie Docker, ni variable
d'environnement. Une sortie
`UNCLASSIFIED` reste une absence de preuve causale ; elle ne doit pas être
transformée en cause supposée. `START_TIMEOUT` signifie seulement qu'aucun
conteneur et aucun statut n'ont été observés après au moins 80 secondes alors
que le réseau attendu est absent ou non observable ; il ne prouve pas à lui seul
une cause réseau ou image. Les codes et les tests du
diagnostic sont la source de preuve pour enrichir la prochaine exécution sans
publier de journal, credential, JWT, URL sensible ou configuration brute.

La preuve des conteneurs distingue explicitement trois situations. Lorsque
`docker ps` réussit avec une sortie vide, `NO_SUPABASE_CONTAINERS` signifie
`OBSERVED_ZERO` : zéro conteneur a été observé. Lorsque l'inspection échoue,
le diagnostic émet `SUPABASE_CONTAINERS_UNOBSERVED`, rend le nombre
`unavailable` et rend chaque état (`running`, `exited`, `created`,
`restarting`, `other`) `unavailable`. Une inspection impossible ne doit donc
jamais être publiée comme une absence confirmée ; son stderr et les identifiants
de conteneurs restent supprimés.

La classification du démarrage utilise le code de sortie du processus `timeout`
qui supervise `supabase start` et les sondes opérationnelles recueillies après
sa fin. `START_SUCCEEDED` exige un code zéro, les services requis prêts et
sains, ainsi qu'un `supabase status` disponible. Le code zéro sans ces preuves
est `START_INCOMPLETE` ou `HEALTHCHECK_FAILURE`, jamais un succès. Le code 124
atteste le timeout interne (`START_TIMEOUT`) ; une terminaison par signal est
classée `START_CANCELLED` et ne se confond pas avec un timeout observé. Une
durée longue seule n'établit aucune de ces causes.

Le bootstrap garde le PID du groupe `setsid timeout` séparé de celui du
collecteur FIFO. Les observateurs Docker et Postgres ont également leurs groupes
et leurs collecteurs bornés. À la fin ou lors d'une interruption, le script
demande TERM, attend brièvement, envoie KILL si le groupe subsiste, puis récolte
les processus et supprime les journaux privés. Le runner Node des preuves SQL
applique la même terminaison de groupe à la commande et à ses descendants ; son
délai comprend la fermeture des flux hérités. Les journaux bruts restent privés
et les artefacts publics ne reçoivent que les diagnostics allowlistés.

Pendant `supabase start`, la lane exécute en parallèle une sonde bornée toutes
les cinq secondes. Elle conserve uniquement une chronologie NDJSON temporaire
des états synthétiques (`DOCKER_READY`, `IMAGES_OBSERVED`,
`NETWORK_OBSERVED`, `CONTAINERS_OBSERVED`, `SERVICES_READY` ou
`DOCKER_UNAVAILABLE`), les nombres d'images/conteneurs et l'état du réseau et
des services requis. Le fichier est supprimé avec le journal brut ; le rendu
final ne publie que le nombre et la chronologie des observations. Cette
chronologie apporte une preuve de sous-état sans transformer une observation en
cause causale et sans prolonger le délai de `supabase start`.

Les commandes `supabase start`, `supabase status`, `supabase db reset` et
`supabase stop` sont donc réservées à cette CI éphémère explicitement dédiée au
replay ; elles ne font pas partie du workflow local.

### Contrats PostgreSQL existants et pgTAP

Le workflow `.github/workflows/supabase-sql-proof.yml` est l'unique lane
d'exécution de la preuve SQL; son nom GitHub est
`supabase-sql-proof-ephemeral`. Il démarre une instance éphémère, rejoue les
migrations canoniques et `seed.sql`, puis
`scripts/ci/run-supabase-sql-proof.mjs` dérive son
inventaire des fichiers présents sous `apps/web/supabase/tests/` et `e2e/` :

- les fichiers `*.pgtap.sql` passent par `supabase test db --local` et leur
  `plan(N)` est comparé soit au flux TAP détaillé, soit au résumé `pg_prove`
  (`Files=1`, `Tests=N`, `Result: PASS`) lorsqu'il est produit ; le rapport
  conserve le mode de vérification et ne transforme pas un résumé en assertions
  TAP inventées ;
- les scripts SQL contractuels sont exécutés avec `supabase db query --local`
  selon leur protocole propre et doivent émettre leur marqueur de fin ;
- les scripts de concurrence à deux sessions existants sont lancés séparément et
  doivent produire leur propre marqueur de fin.

L'ajout d'un fichier de preuve sans protocole enregistré fait échouer la lane.
Le rapport JSON `supabase-sql-evidence.json`, copié dans l'artefact public
allowlisté `evidence/supabase-sql.json`, contient le SHA exact testé, les
catégories, le résultat et la raison de toute non-exécution ; il ne contient
pas les sorties SQL brutes. Une défaillance conserve aussi le chemin de suite,
la phase, le SQLSTATE et, si le test le fournit, le nom de contrainte sous forme
de champs structurés, ainsi que le code d'erreur et la routine allowlistés si
le test les fournit, avec un extrait assaini. Les statuts sont
`INTEGRATION_PROOF`, `NOT_RUN` ou `DB_SEMANTICS_NOT_EXECUTED`. Une CI
déclenchée par `push` sur `main` vérifie le commit déjà publié : elle fournit
une vérification post-publication et ne constitue pas une protection serveur
préalable à l'admission du push.
La lane d'E2E applicatif et le workflow backup/restore ont leurs propres
instances et résultats; ils ne réexécutent pas l'inventaire SQL complet et
leurs échecs ne modifient pas l'attestation de cette preuve.

Le dispatch `mode=isolate-replay` du même workflow est un diagnostic distinct :
il démarre Supabase avec migrations/seed désactivés, teste d'abord le préfixe
complet, puis isole la première frontière par préfixes. Chaque essai conserve
un log privé et une entrée versionnée avec le résultat et le code de sortie.
Après la dichotomie, le préfixe précédent est rejoué et doit réussir ; le
préfixe candidat est ensuite rejoué avec la même commande Supabase et doit
échouer. Une migration n'est attribuée que si cette paire est reproductible ;
sinon l'artefact indique `INCONCLUSIVE` sans version causale. Les logs bruts du
CLI, de Docker et de PostgreSQL restent dans le runner. L'artefact ne publie que
le SHA, les empreintes SQL et les champs PostgreSQL expurgés. Une exécution
complémentaire avec `psql` est rapportée dans un champ indépendant et ne peut
pas remplacer le résultat du replay Supabase : notamment, un SQLSTATE `42501`
isolé ne démontre pas la cause d'un `22P02` canonique. `psql` active la verbosité
avec `-v VERBOSITY=verbose`, sans `SET` privilégié dans le SQL rejoué. Les logs
PostgreSQL privés peuvent aussi corréler l'instruction à une ligne source exacte ;
l'artefact ne publie que cette ligne si l'égalité est unique. Cette exécution reste
limitée à la base éphémère du runner. Ce mode ne produit pas une
attestation d'intégration, ne lance pas pgTAP/concurrence et n'est jamais
consommé par la convergence Production. `complete-proof` reste la seule voie
d'attestation.

Ou via le lanceur Node portable qui choisit Windows PowerShell sur Windows et
PowerShell Core (`pwsh`) sur Linux/macOS :

```bash
node scripts/ci/run-powershell.mjs scripts/ci/run_checks2.ps1 -Scope full -IncludeE2E
```

Les hooks Git gardent leur interpréteur POSIX ; seul Git for Windows utilise
`ps -W` pour traduire le PID MSYS en PID Windows. La résolution de l'ancêtre Git
et le rapport des processus locaux passent par l'owner Node existant, avec une
commande `ps` POSIX sur Linux/macOS. Les arguments PowerShell sont transmis
comme un tableau, et le rapport de processus masque les valeurs de jetons, clés,
cookies et secrets. Les lanceurs `.bat` restent des raccourcis Windows
facultatifs ; ils ne sont pas le contrat de commande.

Le job `Portable script contracts` de `e2e-supabase.yml` valide sur
`windows-latest`, `ubuntu-latest` et `macos-latest` un `npm ci --ignore-scripts`,
les tests Node ciblés, le self-test PowerShell du scanner de dépôt et la syntaxe
des hooks Bash. Ce job n'exécute aucun build Web, ne démarre pas Supabase et ne
reçoit aucun secret. Il vérifie le graphe de dépendances optionnelles natives
du lockfile, sans prétendre remplacer un build de chaque workspace sur chaque
OS.

Le premier périmètre E2E doit rester limité aux parcours à fort risque :

- pages publiques essentielles ;
- health endpoints ;
- frontière admin ;
- absence d'indexation des surfaces privées ;
- parcours authentifiés critiques quand un `storageState` sécurisé est disponible.

## TypeScript

Commande standard :

```bash
npm run typecheck
```

Diagnostic détaillé :

```bash
npx tsc --noEmit --pretty false
```

Pour exclure un résultat issu du cache TypeScript web :

```bash
npx tsc --noEmit --pretty false --skipLibCheck --incremental false
```

Sortie complète :

```bash
npx tsc --noEmit --pretty false --noErrorTruncation > typescript-errors.txt
```

Méthode :

1. lire la sortie ;
2. grouper les erreurs par cause ;
3. corriger le blocage commun ;
4. relancer le typecheck ;
5. ne pas remplacer mécaniquement `any` par `unknown` sans narrowing.

## Build

Ordre recommandé :

1. lire l'erreur complète ;
2. classer : TypeScript, import, route, Next.js, Vercel, env, Supabase, bundler ;
3. lancer typecheck, lint et tests ciblés ;
4. corriger un lot cohérent ;
5. lancer un seul build complet.

Commandes :

```bash
npm run typecheck
npm run test:regression-gates
npm run build
npm run audit:vercel -- quota
```

Si le build semble utiliser un cache incohérent :

```bash
npm run build:clean -w apps/web
```

Ne jamais fabriquer manuellement un fichier interne `.next`.

## Application mobile

Minimum obligatoire :

```bash
npm run mobile:typecheck
npm run mobile:test
npm run mobile:security
npm run mobile:lint
npm run quality:mobile-coverage
```

Pour un changement de code mobile, le mode DEVELOPMENT sélectionne les
contrôles mobiles pertinents ainsi que les garde-fous communs de secrets et de
Semgrep. Le mode FULL ajoute systématiquement la validation Web complète, les
contrôles partagés Knip, jscpd, cycles GitNexus et le build. Un changement
mobile seul n'autorise donc jamais à déclarer le Web non vérifié en FULL,
Vercel ou Playwright.

Le mobile est `CURRENT / ACTIVE DEVELOPMENT` depuis le lot M0, mais reste
`NOT_PRODUCTION_READY`. Les contrats Clerk, RLS et la finalisation des métriques
par trigger invoker sont finalisés et invariants. La baseline de tests couvre :

- restauration d'une mission active ;
- buffer offline ;
- refus des permissions GPS ;
- finalisation d'une mission ;
- erreurs Supabase ;
- propriété d'une mission ;
- cohérence identité Clerk → Supabase ;
- absence d'écriture client directe de `distance_m` et `duration_s`.

Pour les changements de synchronisation GPS, les tests ciblés doivent également
exercer les branches de concurrence et de reprise, et pas seulement vérifier la
présence des appels : ajout/suppression owner-scoped sérialisés, coalescence des
reprises, changement de compte avant émission, identité stable d'un point entre
envoi direct, buffer et rejeu, perte d'acquittement, redémarrage avec un buffer
historique et conservation de `client_point_id` lors de la lecture du tracé.
Les tests unitaires et les assertions statiques de migration prouvent le contrat
du code, mais ne prouvent ni l'unicité PostgreSQL ni les courses RLS à deux
sessions. Une preuve SQL réelle doit utiliser l'environnement Supabase
éphémère autorisé ; à défaut, le compte rendu doit déclarer explicitement
`DB_SEMANTICS_NOT_EXECUTED`.

Cette lane est une validation de code et de contrats. Elle ne constitue pas un
test sur téléphone réel, une validation du background headless ou une preuve de
préparation à la production.

## QA UI

Pour une page visible modifiée, seulement lorsque demandé :

1. lancer localement ;
2. capturer le rendu desktop ;
3. exporter `.MD this page` ;
4. comparer visuel et sémantique ;
5. vérifier CTA, titres, statistiques, sources, états et accessibilité.

Référence : la section `Vérification UI` de `documentation/pages_site/README.md`.

```text
documentation/pages_site/README.md
```

## Smoke de production

Après déploiement significatif :

```text
/sign-in
/dashboard
/admin
/actions/new
/actions/map
/reports
/api/health
/api/uptime
```

Vérifier :

- auth ;
- admin ;
- pages métier ;
- export si concerné ;
- `criticalStatus: "ok"` sur `/api/uptime`.

## Clerk local

Avant toute validation navigateur, classifier la surface :

- `PUBLIC` : navigateur intégré ou Playwright public, sans bypass ;
- `PROTECTED_SERVER_ONLY` : launcher local canonique, `CMM_DEV_AUTH_BYPASS=1`,
  rôle minimal, port 3000 préféré avec fallback et URL effectivement annoncée ;
- `PROTECTED_CLERK_CLIENT` : si la route consomme `useUser`, `useAuth`, l'UI
  Clerk, `SignedIn`/`SignedOut` ou une vraie session navigateur, le bypass
  serveur est insuffisant. Utiliser le harness Playwright Clerk Development,
  `localhost:3000` strict, `CMM_DISABLE_DEV_AUTH_BYPASS=1` et le
  `storageState`/la session du global setup. `/onboarding` est un exemple ;
- `PROD_SMOKE` : session Clerk Production réelle selon le playbook, sans
  bypass ;
- `E2E_MUTABLE_SUPABASE` : uniquement la lane CI éphémère dédiée, jamais
  Docker/Supabase local.

Le harness Clerk (`e2e/global.setup.ts`) charge `apps/web/.env.local`,
utilise `clerkSetup({ dotenv: false })` puis `clerk.signIn({ page, emailAddress })`
(aucun mot de passe `E2E_CLERK_USER_PASSWORD` n'est requis) et distingue deux
cycles de vie sans créer une seconde source de configuration :

- `TEMPORARY` si `E2E_CLERK_USER_EMAIL` est absent. Le setup crée une adresse
  Development de test, écrit un marqueur local d'appartenance borné au run et
  le teardown ne peut supprimer que cet utilisateur si le marqueur distant
  Clerk et l'adresse `+clerk_test` concordent ;
- `PERSISTENT_DEVELOPMENT` si `E2E_CLERK_USER_EMAIL` est configuré. Le setup
  réutilise l'utilisateur par adresse et ne supprime jamais ce compte, qu'il
  soit préexistant ou provisionné une seule fois avec les credentials Clerk
  Development vérifiés. Aucun rôle privilégié n'est ajouté implicitement.

Il est interdit de déclarer un blocage `AUTH_SESSION / BLOCKED` sur l'absence
de mot de passe, sur l'absence de `E2E_CLERK_USER_EMAIL` pour un scénario
compatible `TEMPORARY`, ou sur la simple inspection des variables du terminal
avant chargement effectif de `apps/web/.env.local` et exécution réelle du
harness (`npx playwright test --project="dashboard clerk validation"`, jamais
`--list` comme substitut d'exécution).

Le fichier `managed-user.json` est donc un marqueur local temporaire, jamais
une autorisation de suppression à lui seul. Un marqueur absent, invalide,
humain, persistent ou non possédé est conservé sans suppression distante ; les
fichiers `storageState`, cookies, tokens et traces restent ignorés et ne sont
jamais publiés. En CI, l'absence d'email dédié conserve le cycle `TEMPORARY`.

Si le compte dédié n'est pas disponible, utiliser d'abord le protocole Clerk
Development prévu. Une session humaine préautorisée peut servir de repli
manuel, sans demander ni copier mot de passe, code, cookie ou token dans les
sorties ; elle ne doit pas être transformée en privilège ou en session forgée.
Un scénario admin exige un compte de test déjà autorisé ou cette session
humaine préautorisée ; le harness ne donne jamais le rôle `admin` par défaut.

GitHub Codespaces est un environnement interactif Development : il utilise une
vraie AuthN Clerk avec les credentials Development fournis hors dépôt et ne
peut jamais activer `CMM_DEV_AUTH_BYPASS`, même si `CODESPACES=true` et si un
lanceur a laissé cette variable. Si les credentials Clerk requis manquent, le
démarrage doit échouer avec une erreur de configuration explicite. Le bypass
synthétique reste réservé au launcher Codex localhost explicite.

Le launcher manuel/Codex utilise `3000` de préférence et peut basculer sur un
port libre ; reprendre l'URL annoncée. Le harness Clerk doit libérer l'ancien
serveur et rester strict sur `3000`. Ne jamais lancer Playwright Clerk contre
un serveur bypass, ni supposer `localhost:3000` après un fallback.

La configuration Playwright utilise `http://localhost:3000` par défaut, en
cohérence avec la configuration Clerk Development locale. Pour lancer
explicitement le scénario sans fallback de port :

```powershell
$env:PLAYWRIGHT_BASE_URL = "http://localhost:3000"
$env:DEV_HOST = "localhost"
$env:CMM_DISABLE_DEV_AUTH_BYPASS = "1"
npx playwright test --project="soft-gate authentication"
```

`PLAYWRIGHT_BASE_URL` est refusée pour toute origine distante, tout protocole
autre que HTTP ou tout port différent de `3000`.

### Tester le redirect automatique de Clerk

Pour prouver le retour produit par le composant Clerk `<SignIn>`, exercer le
formulaire UI sur le parcours `PROTECTED_CLERK_CLIENT` : depuis la route
anonyme, cliquer le CTA, vérifier l'URL `/sign-in?redirect_url=...`, terminer
une vraie connexion Clerk Development puis attendre le `waitForURL` de la route
cible. Ne pas appeler `page.goto()` vers la cible après la connexion : cela
masquerait un redirect cassé. `clerk.signIn()` et un `storageState` servent à
préparer une session pour tester une route protégée ; ils ne prouvent pas le
callback de navigation du composant `<SignIn>`.

Pour une connexion par code email en Development, le setup Playwright utilise
l'adresse `+clerk_test` et le code de test `424242`. Attendre `clerk.loaded`,
utiliser le formulaire Clerk et attendre la réponse `attempt_first_factor`.
Dans le widget actuel, la saisie complète du code lance elle-même la
vérification et désactive le bouton principal pendant le traitement : ne pas
cliquer une seconde fois. `setupClerkTestingToken({ page })` ne crée pas de
session et ne remplace pas l'authentification ; il prépare les requêtes Clerk
au test navigateur.

Après la réponse Clerk, vérifier dans cet ordre : session et utilisateur
présents sur `window.Clerk`, URL cible exacte, gate anonyme absent, contenu
authentifié visible. Une réponse HTTP 200 seule ne prouve pas une session. Si la
réponse FAPI indique `status: "complete"` et un premier facteur `verified`,
mais que `window.Clerk.session` reste absent, classer d'abord le blocage comme
`AUTH_SESSION` ; le redirect du composant n'a pas encore été isolé. Éviter de
modifier `forceRedirectUrl` tant qu'une session active n'est pas observée.

Commande ciblée du scénario de retour :

```bash
npx playwright test --project="soft-gate authentication" --grep="returns to the canonical route"
```

Le projet dépend du global setup Clerk et de son teardown. Le teardown supprime
uniquement un utilisateur `TEMPORARY` dont l'appartenance est prouvée ; il ne
supprime jamais un compte `PERSISTENT_DEVELOPMENT`. Exécuter ce parcours seul,
sans test parallèle utilisant le même harness.

Annoncer avant le test :

```text
AUTH_SURFACE: PUBLIC | PROTECTED_SERVER_ONLY | PROTECTED_CLERK_CLIENT
BROWSER_HARNESS: INTEGRATED_BROWSER | PLAYWRIGHT_CLERK
AUTH_MODE: NONE | DEV_BYPASS | CLERK_DEVELOPMENT
HOST_URL: URL réellement utilisée
ROLE: rôle réel/simulé
PERSISTENCE: NONE | REMOTE_READONLY | CI_EPHEMERAL
```

Les rôles de bypass canoniques sont `benevole`, `coordinateur`,
`scientifique`, `entreprise`, `elu`, `admin` et `max`. Ne jamais utiliser de
clé Clerk Production sur localhost et ne jamais committer session, token ou
secret.

## Critères de réussite

Une validation est réussie seulement si :

- toutes les commandes réellement exécutées passent ;
- aucune erreur critique n'est masquée ;
- les contrôles non exécutés sont explicitement signalés ;
- le niveau de validation correspond au niveau de risque du changement.

## Protocole manuel des formulaires Actions

Avant de tester les formulaires Actions sur le terrain :

1. Verrouiller le scénario de test : une action terrain réelle ou quasi réelle,
   un flux d'action à créer ou modifier, un flux `Rejoindre une action` à
   ouvrir, rejoindre ou modérer, et un objectif de validation par flux.
2. Préparer les comptes : un admin, un créateur d'action, deux à trois
   bénévoles et un compte déjà rejoint pour tester les états déjà inscrits.
   Vérifier que les pseudos et profils sont propres, car ils apparaissent dans
   les journaux et files d'attente.
3. Vérifier les chemins critiques : création et édition admin d'une action,
   journal des modifications, publication/validation, ouverture/fermeture du
   flux de groupe, file d'attente, acceptation/refus, accès admin direct et
   reprise mobile.
4. Faire un test à blanc avec des données factices. Noter ce qui casse, ce qui
   est trop long et ce qui n'est pas compréhensible ; corriger les textes
   ambigus avant d'impliquer les bénévoles.
5. Préparer un protocole terrain avec cinq tâches courtes, un critère de
   réussite par tâche et un canal de retour rapide. Définir qui valide quoi et
   à quel moment.
6. Sécuriser le suivi : journal des erreurs et retours, possibilité de revenir
   en arrière après une modération ou une modification, et vérification du
   pseudo de l'admin dans les journaux.

À confirmer manuellement : affichage du journal sur la fiche action,
lisibilité mobile, états vide/chargement/erreur et droits d'accès du créateur,
de l'admin et du bénévole.
