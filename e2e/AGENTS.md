# Gouvernance locale — `e2e`

Ce fichier hérite de `AGENTS.md`. `documentation/development/TESTING.md` reste
la source de vérité des procédures, commandes et contrats E2E.

- Classer chaque parcours selon sa surface : `PUBLIC`,
  `PROTECTED_SERVER_ONLY` ou `PROTECTED_CLERK_CLIENT`.
- Pour les parcours navigateur authentifiés Clerk, utiliser Clerk Development
  et les projets, fixtures et setup/teardown Playwright existants.
- Aucune Supabase locale mutable persistante hors de la lane CI éphémère
  prévue ; les campagnes persistantes utilisent uniquement cette lane.
- Ne jamais publier de `storageState`, cookies, tokens, traces/HAR ou vidéos
  contenant des données sensibles.
- Avant d'ouvrir les logs Playwright bruts, captures ou traces, lire d'abord
  le fichier de l'exécution concernée sous
  `artifacts/ci/playwright-diagnostics/<candidate-sha>/<execution-id>.json` ;
  consulter ensuite
  seulement les éléments locaux strictement liés aux signatures encore
  inexpliquées. Le diagnostic compact ne remplace pas les preuves détaillées.
  Son identité vient du SHA du candidat et de `CMM_PLAYWRIGHT_EXECUTION_ID`
  (GitHub run ID + tentative et nonce propre à chaque lancement en CI ; UUID
  local par défaut). Les mesures I3 ne sont jointes que si leur SHA et leur
  identité d'exécution correspondent.
  Le plafond est de 4 Ko ; une analyse plus large peut définir
  `CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES` et conserver sa sortie locale dans un
  chemin distinct avec `CMM_PLAYWRIGHT_DIAGNOSTIC_PATH`.
- Après l'échec, traiter d'abord le premier signal d'infrastructure, de setup,
  d'authentification ou de découverte avant l'assertion métier. Reproduire
  ensuite un seul scénario ciblé avec ses dépendances requises, en réutilisant
  les projets, fixtures et sélecteurs du catalogue E2E/SQL existant ; élargir
  seulement si le risque ou le résultat l'exige. Les reporters locaux inscrivent les signatures
  dans `artifacts/validation/investigation-state.json`. Avant une relance,
  vérifier la signature et les empreintes pertinentes avec
  `node scripts/ci/validation-investigation-state.mjs retry-check`. Après deux
  échecs de la même signature, documenter une hypothèse causale distincte et
  son indice avant une nouvelle exécution. Une preuve E2E est rattachée au
  candidat exact lorsqu'elle sert à l'attester; une preuve antérieure compatible
  est réutilisable après vérification de son identité. Une campagne plus large
  n'est lancée que si elle est demandée ou nécessaire au risque du changement.
- Le harness charge les variables par `e2e/clerk-environment.mjs` avant le
  lancement du serveur Next et dans le global setup/teardown. En worktree, la
  source est `apps/web/.env.local`. Dans un `DYNAMIC_CANDIDATE` dont le fichier
  ignoré est absent, le helper lit en mémoire le fichier du checkout canonique
  uniquement si le scope, le chemin du candidat et le chemin canonique fournis
  par le runner concordent ; aucun secret n'est copié dans le candidat ou
  affiché. Une paire Clerk complètement héritée est prioritaire ; une seule
  clé héritée est refusée pour éviter de mélanger deux sources. Le global setup
  exécute ensuite `clerkSetup({ dotenv: false })` puis
  `clerk.signIn({ page, emailAddress })`
  sans mot de passe (`E2E_CLERK_USER_PASSWORD` n'est jamais requis). Il déduit
  `TEMPORARY` de l'absence de `E2E_CLERK_USER_EMAIL` et
  `PERSISTENT_DEVELOPMENT` de sa présence ; `CMM_E2E_CLERK_LIFECYCLE` peut
  sélectionner explicitement le lifecycle, et `TEMPORARY` ignore l'adresse
  persistante du fichier d'environnement (une adresse héritée reste refusée).
  Le lifecycle ne prouve ni n'accorde aucun rôle. Seul un utilisateur temporaire dont
  le marqueur distant et l'adresse de test concordent peut être supprimé ; le
  compte persistent ne l'est jamais automatiquement.
- Le setup Playwright s'exécute dans un processus distinct des workers : il
  transmet l'identité provisionnée et les fichiers Clerk sous
  `artifacts/playwright/clerk/runs/<campaign-id>/`. Le `campaign-id` unique est
  propagé avec `CMM_E2E_CLERK_CAMPAIGN_ID` ; l'identité runtime inclut aussi
  l'identité d'exécution et les marqueurs temporaires portent le run et la
  campagne. Le teardown ne supprime que les marqueurs dont l'identité locale
  et les métadonnées Clerk distantes concordent. Les scénarios lisent l'identité
  via `e2e/worker-clerk-identity.mjs` ; ils ne déduisent pas l'identité
  temporaire des seules variables d'environnement du setup.
- Pour la lane E2E persistante, l'origine de l'application, le bind Next et
  l'origine Playwright restent tous `http://localhost:3000`. Cette cohérence
  évite les erreurs de proxy `socket hang up` reproduites avec un bind
  `127.0.0.1` et des requêtes `localhost`.
- Interdiction de déclarer `AUTH_SESSION / BLOCKED` sur l'absence de mot de
  passe, sur l'absence de `E2E_CLERK_USER_EMAIL` pour un scénario compatible
  `TEMPORARY`, ou sur la simple inspection du terminal avant chargement effectif
  de la source d'environnement canonique et exécution réelle du harness
  (`npx playwright test --project=...`, jamais `--list` seul). La paire de
  clés réellement utilisée n'est démontrée correspondante qu'après réussite
  du flux Clerk officiel jusqu'à la surface authentifiée côté serveur ; les
  seuls préfixes `pk_test_`/`sk_test_` ne prouvent pas la même instance.
- Les scénarios admin utilisent uniquement un compte déjà autorisé ou une
  session humaine préautorisée ; le setup n'élève aucun compte.
- Respecter les projets Playwright et les fixtures existants ; ne pas créer une
  seconde matrice ni une seconde procédure E2E.
- En `DEVELOPMENT`, suivre la sélection exacte produite par
  `scripts/ci/select-e2e-sql-plan.mjs` : le runner persistant reçoit les fichiers
  et, lorsque le catalogue relie sans ambiguïté une surface à des titres, les
  scénarios correspondants. Les dépendances `setup`/`teardown` viennent des
  projets Playwright existants et restent actives. Une relation source/test
  absente ou ambiguë conserve tous les tests du projet concerné ; une
  modification AuthZ, persistance, concurrence, intégrité ou infrastructure
  réellement transversale garde les preuves critiques applicables.

- Du 13 décembre 2026 au 13 mars 2027 inclus, les campagnes applicatives
  automatiques sur push et la campagne complète hebdomadaire sont centralement
  suspendues. Les sélecteurs les signalent `SUSPENDED / NOT_RUN`; les agents ne
  demandent pas systématiquement une campagne E2E pour clôturer un lot de
  développement. Les validations manuelles, `FULL`/`RELEASE`, preuves SQL et
  tests indépendants de Playwright restent disponibles et proportionnés au
  risque. La réactivation est automatique à partir du 14 mars 2027.

- Les serveurs Playwright utilisent le lifecycle commun : chaque `NEXT_DIST_DIR`
  est propre à son `runId` sous `artifacts/validation/playwright-next/` et est
  supprimé seulement après fermeture du processus serveur. Une interruption
  arrête et attend l'enfant avant cleanup ; un résidu inattendu reste marqué et
  protégé jusqu'à vérification d'inactivité.
  Le mode `CMM_PLAYWRIGHT_QA_PREVIEW=1` passe aussi par ce runner commun : le
  build Next QA preview, les résultats et le rapport HTML sont surveillés dans
  le même budget du run, puis le build temporaire est nettoyé après fermeture.
- Les traces, vidéos, rapports bruts et diagnostics ne sont jamais effacés par
  un nettoyage workspace générique. Le lifecycle dédié expire les rapports
  bruts après 7 jours et les diagnostics compacts après 30 jours, uniquement
  quand aucune référence de preuve, validation active, activité de processus,
  chemin tracked ou ambiguïté de provenance ne les protège. Il s'exécute à la
  fermeture du serveur de validation Playwright, après les sorties du reporter,
  et via `npm run artifacts:clean -- --apply`. Les identités de run récentes
  restent intactes ; les preuves et références hors délai restent conservées.
Les parcours E2E sont ciblés selon le risque. Une campagne full ne conditionne
pas le push d'un lot; pendant la fenêtre ci-dessus, les campagnes push et
hebdomadaires portent le statut `SUSPENDED / NOT_RUN`, jamais `PASS`. Les
tests unitaires/métier ciblés, les contrats PostgreSQL/RLS/RPC/concurrence,
CodeQL et les intégrations SPOGOMI sans Playwright restent des validations
actives; pour une surface sensible, retenir les preuves comportementales qui
couvrent directement son risque.
Le sélecteur sépare les assertions HTTP/PostgreSQL du dernier rendu Chromium de
l'intégration SPOGOMI Cachan. Pendant la suspension, l'intégration métier peut
rester sélectionnée et s'exécuter sur Supabase éphémère, alors que le navigateur
porte seul `SUSPENDED / NOT_RUN`; l'installation des navigateurs Playwright ne
s'exécute que si un scénario navigateur ou une campagne persistante l'exige.
Les commandes manuelles directes gardent leur scénario complet par défaut.
Tout lot conforme est commité et poussé immédiatement; seuls les invariants de
sécurité et d'intégrité directement touchés restent des gardes bloquants.
