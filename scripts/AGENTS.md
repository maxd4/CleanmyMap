# Gouvernance locale — `scripts`

Appliquer le [contrat de défaillance bornée](../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources) aux scripts et contrôles. Borner aussi leurs diagnostics, processus enfants et reprises.

Héritage : gouvernance racine → ce périmètre scripts. Ce fichier concerne les
contrôles, audits, helpers CI, nettoyage, données, design, développement,
médias et rapports présents sous `scripts/`.

## Intention des outils

- ne jamais affaiblir un check uniquement pour obtenir un résultat vert ;
- avant toute lecture de logs CI bruts, captures ou traces Playwright, consulter
  d'abord le rapport de l'exécution sous
  `artifacts/ci/playwright-diagnostics/<candidate-sha>/<execution-id>.json`
  (l'ancien `artifacts/ci/playwright-diagnostic.json` reste lisible) ; utiliser
  ensuite les preuves locales brutes uniquement pour les signatures qu'il ne
  permet pas de trancher ;
- `scripts/ci/playwright-compact-diagnostics.mjs` garde les rapports détaillés
  sous leurs owners existants et écrit cette projection agent à 4 Ko maximum
  par défaut, isolée par SHA candidat et identité d'exécution ;
  `CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES` l'étend explicitement et
  `CMM_PLAYWRIGHT_DIAGNOSTIC_PATH` choisit une sortie locale distincte. Les
  mesures I3 jointes doivent avoir le même SHA et la même identité ;
- lorsqu'un garde-fou est modifié, conserver son intention et tester au moins
  un cas positif et un cas négatif lorsque cela est pertinent ;
- distinguer les scripts d'audit ou read-only des scripts pouvant muter une
  donnée, un artefact ou un environnement ;
- privilégier une validation ciblée avant une suite lourde.

Pour un lot local de scripts, appliquer la sobriété définie par la
gouvernance racine : prompts courts et bornés, lecture limitée aux callers,
consommateurs et tests pertinents, et arrêt dès que la `STOP CONDITION` est
atteinte. Ne pas recopier les contrats déjà canoniques ni relancer une suite
identique déjà réussie sur le même SHA sans justification liée au candidat ;
réserver les audits globaux aux changements transversaux. La relecture de
`main`, des règles scoped, du code et des tests concernés reste obligatoire.

Après un échec CI/Playwright/SQL, utiliser d'abord le diagnostic structuré.
Pendant la suspension E2E, conserver les échecs et différer la réception
navigateur sauf demande explicite du propriétaire portant sur les E2E.
Les preuves SQL restent exécutables. Hors suspension,
rejouer le plus petit scénario sélectionné par les owners E2E/SQL existants,
avec son setup et ses dépendances requis. Les échecs de démarrage, de DB,
d'authentification ou de découverte de tests sont traités avant les assertions
métier. Les reporters Playwright et SQL ajoutent les tentatives locales à
`artifacts/validation/investigation-state.json` ; les échecs CI peuvent être
consignés par `validation-investigation-state.mjs record-failure`. Avant une
nouvelle tentative, `retry-check` compare signature, entrées pertinentes et
nombre d'échecs. À partir de deux échecs identiques, fournir une hypothèse
causale distincte et son indice avant toute relance. Le registre est local,
ignoré par Git, et ne remplace aucune preuve ni aucun contrôle du hook ou de la
CI. Étendre les contrôles après réussite ciblée uniquement si le risque ou le
résultat l'exige, puis valider les obligations applicables sur le candidat
exact. Les campagnes E2E applicatives automatiques et manuelles
sont `SUSPENDED / NOT_RUN` du 13 décembre 2026 au 13 mars 2027 inclus; cette
règle ne réduit pas les preuves SQL, sécurité, intégrité, portabilité ou les
validations comportementales proportionnées. Maintenir la politique V8
canonique sans modifier assertions, seuils, AuthN/AuthZ ni codes de sortie.

Avant toute relance PostgreSQL, examiner ensemble l'assertion et sa fixture,
les callers, contraintes, triggers, grants/RLS et l'état attendu/interdit. Le
diagnostic doit distinguer erreur de fixture, assertion métier erronée, refus
AuthZ attendu ou inattendu et régression SQL. Après deux échecs identiques,
aucune relance sans correction ou nouvel indice discriminant enregistré. Les
artefacts `DIAGNOSTIC` peuvent localiser une migration ou une phase fautive,
mais seul un replay `PROOF` complet sur candidat publié exact peut attester la
convergence.

### Modularité préventive des scripts

Avant d'ajouter un traitement substantiel à un script, décider
`EXTEND_EXISTING`, `CREATE_MODULE` ou `RESTRUCTURE_FIRST` en distinguant
l'orchestration CLI, le parsing, le traitement métier, les accès filesystem,
les processus externes et les diagnostics. Vérifier la taille et la croissance
du fichier, son owner, ses consommateurs, ses effets et ses tests. Une
responsabilité autonome rejoint directement son module définitif ; elle ne doit
pas grossir un runner historique ni être déplacée intacte dans un helper.

Après l'implémentation, relire les tailles avant/après, les fonctions et
processus touchés, les imports et consommateurs, puis vérifier qu'aucune
frontière autonome n'a été oubliée. Les scripts qui produisent une couverture
suivent leur politique existante sans créer de rapport parallèle ni de
baseline ; les fichiers Web runtime concernés sont contrôlés individuellement
par le gate ciblé canonique de `AGENTS.md`.

## Mécanismes Git et validation

`AGENTS.md` est l'owner unique du workflow général (R01–R06). Ce fichier
précise les mécanismes propres aux scripts et hooks.

Une demande explicite « publie tout le worktree » autorise l'intégration des
modifications manuelles préexistantes destinées au dépôt après inventaire et
inspection de leurs hunks staged, unstaged et untracked. Cette exception au
traitement usuel des changements non committés étrangers exige un patch exact
dans l'index isolé et une nouvelle intention authentique préparée avant le
commit; elle ne crée aucune attribution historique. Les snapshots `UNKNOWN_PREEXISTING`,
les protections multi-writer, hooks, contrôles de sécurité et le publisher
canonique restent obligatoires. Les documents `CANDIDAT`/`PLAN` restent à leur
statut documentaire et leur publication ne vaut ni validation ni promotion en
`CURRENT`.

- Les scopes `WORKTREE_LIVE`, `STAGED`, `COMMITTED_SNAPSHOT`,
  `PUSH_CANDIDATE` et `DYNAMIC_CANDIDATE` identifient des contenus distincts;
  une preuve n'est réutilisable que si les entrées pertinentes correspondent.
- Préserver les fichiers, hunks et index staged étrangers. Le candidat est
  reconstruit dans un index isolé depuis `HEAD` (`GIT_INDEX_FILE`) par application du
  patch attribué; les hooks vérifient le scope et l'attestation exacts.
  `run_validation_mode --auto-publish` exige `--candidate-patch-file` contenant
  uniquement les hunks du lot; `--candidate-file` doit énumérer exactement les
  chemins réels de ce patch. Le fichier patch est une entrée locale, pas une
  preuve d'attribution à lui seul : il doit être construit à partir des
  modifications prévues après inspection des changements préexistants.
- Les inventaires de chemins utilisent `--no-renames` afin qu’un renommage
  soit explicitement représenté par la suppression du chemin source et la
  création du chemin destination. Construire les patches avec `--binary
  --full-index`; ils préservent les octets et les modes des binaires. Les
  créations, suppressions et deux côtés de renommage restent tous dans le
  scope et l’attestation du candidat.
- Un lot fonctionnel conforme est commité et poussé immédiatement. Les hooks
  bloquent les invariants de sécurité/intégrité et les risques directs du lot;
  tests exhaustifs, coverage V8 et audits qualité non critiques sont transférés
  à la CI. Aucun contrôle ne peut contourner secrets, AuthN/AuthZ, RLS,
  intégrité, syntaxe SQL sensible ou protection Git.
- Le publisher `npm run publish:main` synchronise `origin/main`, puis ne pousse
  qu'un préfixe conforme. Chaque nouveau commit exige une intention préalable
  liée aux parents, au périmètre, au patch, à l'arbre et aux preuves. Le
  publisher et le hook pre-push vérifient une attestation cohérente; les faits
  Git seuls et une provenance enregistrée après commit ne suffisent pas.
  Les déclencheurs obligatoires et la procédure de réconciliation sont définis
  uniquement dans `AGENTS.md` R05; invoquer ce même publisher à l'ouverture,
  avant commit, après désynchronisation ou échec, et à la clôture. Après un
  refus, rafraîchir `origin/main`, inventorier à nouveau les deux côtés et
  traiter les causes résolubles avant une nouvelle tentative; conserver les
  diagnostics des préfixes sans preuve suffisante. Ne pas ajouter de second
  mécanisme de publication ni intégrer les changements non committés étrangers.
  Aux mêmes déclencheurs, inventorier séparément les changements tracked,
  staged, unstaged et untracked; attribuer les hunks au moyen des intentions et
  manifestes existants, puis les classer selon `AGENTS.md` R05. Ne jamais
  utiliser de staging global ni exiger un working tree globalement propre. En
  clôture, comparer les hunks du lot aux objets commités et expliquer tout
  résidu de sa portée. L'exception de reconstruction locale non publiée reste
  définie dans `scripts/ci/UNPUBLISHED_CHAIN_RECOVERY.md`; elle n'autorise jamais
  la réécriture de `origin/main` et repasse ensuite par `npm run publish:main`.
  L'historique déjà sur `origin/main` est la transition explicite; ne pas le
  réécrire. Un préfixe conforme indépendant peut être poussé sans propager un
  commit non conforme, si cela ne requiert pas de réécriture.
- À chaque prompt, noter `SESSION_START_SHA`, la portée attribuée par intention
  et attestation, et la `STOP CONDITION`. Les commits publiés par réconciliation
  restent hors du lot courant. Une avance étrangère ne relance aucun contrôle
  coûteux par défaut; réutiliser les preuves dont les entrées ne changent pas et
  répéter uniquement les contrôles invalidés. Une fois les commits attribués
  atteignables depuis `origin/main`, une avance compatible ultérieure ne demande
  pas un autre push. Les tentatives s'additionnent à l'échelle du prompt et des
  invocations, selon `validation-investigation-state.mjs`; aucun retry identique
  après épuisement sans cause nouvelle et vérifiée.
- Le vérificateur `scripts/ci/remote-commit-attribution.mjs` partage le contrat
  d'attribution avec `publish-commit-attribution.mjs` et `publish-main.mjs`.
  Une contribution distante est une paire linéaire de commits : commit
  d'intention sans changement de tree, enfant du SHA de base attendu, puis
  commit candidat référant cette intention. Le payload lie SHA/tree de base,
  tree et chemins candidats exacts, périmètre et état des preuves. Le vérificateur
  rejette une preuve vide ou mal formée, un commit intercalé non attribué, une
  base différente ou un SHA/tree/chemin divergent. Il établit l'intégrité de
  l'attribution, pas la véracité d'une sortie de test. Rapporter séparément les
  preuves locales, checks GitHub du SHA exact, preuves distantes et validations
  `NOT_RUN`; ne jamais promouvoir un statut absent en `PASS`.
- Le circuit distant n'est autorisé qu'à l'acteur GitHub authentifié déjà permis
  par les protections. Les objets sont créés via Git Database API; `main` est mis
  à jour par `updateRefs` GraphQL avec `beforeOid` égal au SHA courant attendu,
  `afterOid` candidat et `force: false`. Refus de SHA, fast-forward ou ruleset
  signifie relire et reconstruire depuis la nouvelle base ou s'arrêter. Ne pas
  modifier les règles, contourner les checks, créer une branche de publication
  ou ajouter un second publisher. À la réconciliation locale, vérifier les
  paires distantes avant tout fast-forward/fusion; préserver le worktree et les
  hunks étrangers et isoler les divergences incompatibles.
- Avant toute écriture, relire la version actuelle, examiner les écarts à
  `HEAD`, identifier le travail préexistant et vérifier l'empreinte avant
  l'application ciblée. En cas de changement concurrent, relire et réappliquer
  le seul patch prévu. Ne jamais restaurer une lecture, un SHA ou un candidat
  ancien à l'aveugle. Une allowlist de chemins n'est pas une attribution; le
  candidat comprend uniquement des modifications réelles attestées. Ne pas
  prétendre contrôler les écritures d'éditeurs externes.
- Avant toute récupération de hunks staged non attribués, y compris ceux créés
  avant l'intention préalable, le publisher écrit et vérifie sous le registre
  existant une copie immuable de l'index brut, du patch `--binary --full-index`
  et des octets/modes worktree des chemins qui recouvrent le candidat. Une
  évolution de l'index pendant la capture invalide l'opération. Le reçu porte
  `UNKNOWN_PREEXISTING` et ne vaut jamais attribution ni preuve que le writer
  est inactif. La reprise autonome utilise seulement ce reçu vérifié et une
  réapplication sans conflit; sinon le candidat dépendant reste isolé, les
  deux contributions sont conservées et les lots indépendants continuent.
- Exception ciblée lorsqu'un prompt demande explicitement de résoudre des
  suppressions staged conflictuelles depuis un snapshot : le publisher peut
  réconcilier uniquement les chemins nommés du candidat si le snapshot est
  vérifié, son parent est ancêtre du parent candidat, les chemins n'ont pas
  changé entre les deux parents, et les entrées staged actuelles concordent
  avec le snapshot. Il atteste les empreintes antérieures et synchronise ces
  chemins sous le verrou d'index partagé; tout autre hunk reste inchangé.
- Résoudre les obstacles de façon autonome : analyser un conflit ou un échec,
  essayer les options compatibles, corriger la cause et relancer la preuve
  ciblée. Un fichier dirty, un premier refus ou un problème local ne justifie
  pas d'abandonner les lots indépendants; ne jamais affaiblir une protection ni
  retirer une assertion pour obtenir artificiellement un PASS.
  Ne jamais solliciter l'utilisateur pour identifier le propriétaire ou le
  thread des hunks étrangers. Examiner les traces disponibles; leur identité
  inconnue seule ne bloque pas la réconciliation. Préserver l'index partagé,
  réappliquer les hunks compatibles dans l'index isolé et reconstruire/revalider
  depuis la nouvelle base, avec au plus trois tentatives. Un conflit sémantique
  irréductible isole seulement le candidat dépendant; conserver les deux
  contributions, rapporter les chemins et diagnostics, puis poursuivre les
  candidats indépendants.
  Une contention temporaire d'index n'est pas un blocage définitif et ne
  justifie jamais l'arrêt d'un lot. La sécurité, l'intégrité, la convergence
  Git et l'achèvement de la publication priment sur la vitesse et l'économie de
  tokens. Laisser le publisher atteindre son résultat terminal; les timeouts
  des outils doivent couvrir les attentes bornées et les validations du
  publisher. Ne pas interrompre un processus qui attend un verrou ou n'émet
  momentanément aucune sortie; ne pas remplacer l'attente par une déclaration
  d'impossibilité, une recommandation manuelle ou un bilan prématuré. Après
  libération, reprendre la publication après revalidation du candidat et des
  preuves. Après expiration, examiner réellement la contention et chercher une
  résolution sûre; ne relancer que si les conditions ont évolué. Utiliser
  `GIT_OPTIONAL_LOCKS=0` pour les lectures compatibles. Réserver les mutations
  de l'index partagé et des références aux mécanismes canoniques coordonnés.
  Ne pas interrompre un autre writer, supprimer son verrou, écraser ses
  modifications ou demander son identité pour poursuivre un lot indépendant.
  Ne pas terminer un chantier tant qu'un commit conforme et publiable attend;
  `BLOCKED` n'est acceptable qu'après épuisement des récupérations applicables,
  avec diagnostics et preuves observées. Aucune optimisation de temps, tokens
  ou appels outils ne dispense de ces obligations.
  L'acquisition du `index.lock` partagé attend au plus 120 secondes avec un
  intervalle progressif de 40 à 500 ms. À l'acquisition, revérifier refs,
  empreintes, candidat, attestations et hunks étrangers avant toute écriture.
  Ne jamais supprimer un lock étranger dont le propriétaire n'est pas établi;
  l'expiration doit distinguer contention persistante, propriétaire inconnu et
  conflit sémantique. Une attente ne consomme pas le budget de reconstruction.
  En réconciliation, réessayer uniquement les erreurs Git explicites de
  contention d'index; les conflits de contenu restent des erreurs distinctes.
- Les candidats durables restent décrits par un manifeste
  `CANDIDATE.manifest.json` sous `documentation/specs/<chantier>/`; les sorties
  de validation éphémères restent sous `artifacts/validation/`. Les empreintes
  source/cible du manifeste établissent la provenance des candidats.
- Les longues campagnes Playwright/SQL sont sérialisées par le runner existant.
  Les validations DEVELOPMENT restent ciblées; `FULL` est réservé à une
  demande explicite d'audit global. DEPLOY/RELEASE s'exécutent uniquement pour
  une opération de déploiement ou release demandée.
- L'enforcement V8 reste dans l'état défini par
  `scripts/checks/coverage-policy.mjs`. Ne pas modifier seuils, exclusions ou
  baselines pour obtenir un résultat vert.

Le préflight Supabase distingue `ORDINARY`, `SENSITIVE` et `REVIEW_REQUIRED` à
partir des instructions SQL exécutables. Une migration ordinaire compatible ne
requiert pas un replay PostgreSQL complet; les changements touchant sécurité,
RLS, intégrité ou concurrence gardent les preuves ciblées requises.
### LEGACY / COMPATIBILITY

Les anciens noms `workspace:*`, `codex/*`, `publish/*`, les claims, locks,
worktrees liés et métadonnées de runs ne décrivent que la migration historique.
Ils ne gouvernent aucun nouveau lot et ne doivent pas être consommés par les
guards CURRENT.

## Portée Git des contrôles

### Audits quality dans le checkout canonique

`npm run audit:quality -- <mode>` peut démarrer dans un checkout dirty ou
concurrent, avec des fichiers untracked, des commits locaux non publiés ou
`HEAD != origin/main`. Le runner capture le SHA immédiatement, ne prend pas
ces états comme une autorisation d'attribuer le worktree au SHA, et conserve
dans chaque manifeste l'état initial, les changements observés, le statut de
l'engine et sa provenance de lecture. Les engines qui lisent un arbre Git
immuable portent `COMMITTED_SNAPSHOT`; ceux qui lisent le checkout courant
portent `WORKTREE_LIVE`. Une évolution du dépôt pendant l'exécution produit
une sortie informative ou en échec, jamais une suppression silencieuse des
résultats.

Les exécutions utilisent un `runId` dans des noms de fichiers plats sous
`artifacts/quality-audits/<SHA>/` :
`<audit>--<runId>--{report,manifest}.json` et
`<audit>--<runId>--summary.md`. Le mode `all` ajoute le même triplet avec
`audit=all`. Le `runId` et l'écriture atomique empêchent deux audits parallèles
de s'écraser. L'enregistrement et la lecture d'un marqueur d'exécution passent
par le même verrou borné que l'inventaire, la migration et la rétention, ce qui
empêche un démarrage de se glisser entre l'inventaire et une suppression. Un
owner du même hôte dont le PID est démontré absent peut être récupéré ; les
marqueurs anciens, ambigus ou invérifiables restent préservés avec diagnostic.
Après chaque audit terminé, le runner conserve les trois SHA les plus récemment
exécutés et, en complément, le SHA du dernier run `all` complet et valide
identifiable par ses manifestes, son rapport agrégé et son résumé. Ce dernier
run peut avoir un verdict `FAIL` et sa provenance reste informative ; les
auxiliaires présents sont pris en compte sans imposer une liste liée à une
version donnée du runner. Le plafond normal est donc de trois ou quatre SHA,
hors SHA encore actifs ou ambigus. Le runner migre les variantes legacy
reconnues sans supprimer un fichier inconnu, un lien symbolique ou une archive.
Les informations de provenance et les résultats auxiliaires restent descriptifs
et non bloquants pour ce runner : ils ne constituent pas une preuve de candidat
publié et aucun audit ne modifie automatiquement une baseline, une
justification ou un seuil.

`ui-density` est un auxiliaire du même runner. Il lit uniquement le snapshot Git
du SHA audité, dans les scopes `apps/web/src` ou `apps/mobile`, et écrit son
rapport non bloquant au triplet standard. Ses proxies TypeScript/JSX ne
constituent pas une mesure du rendu ; toute évolution de ses exclusions,
heuristiques, champs ou artefacts doit conserver les gates historiques,
`all`, le Quality Index et la rétention des rapports.

Pour `all`, les projections `quality-index--<runId>--{index.json,summary.md,bundle.zip}`
restent dans le dossier SHA et sont des artefacts système reconnus par le même
inventaire uniquement lorsqu'un manifeste `all` valide du même SHA et du même
`runId` les rattache au run. Une projection orpheline, comme un rapport ou
résumé classique sans manifeste correspondant, rend le SHA ambigu : aucune
preuve du dossier ne doit alors être migrée ou supprimée, et le diagnostic doit
identifier l'artefact concerné. Les projections valides sont supprimées avec
le dossier lorsqu'il sort des trois versions conservées et n'est pas le SHA du
dernier `all` complet protégé. Aucun ZIP système n'est stocké hors de ce
périmètre ; les fichiers externes, noms inconnus, preuves ambiguës et
suppressions incertaines restent préservés avec un diagnostic explicite. Une
rétention différée par verrou ou protection active ne modifie pas la limite de
référence et expose son état (`LOCK_ACTIVE`, owner ambigu ou `DELETE_FAILED`)
au caller.

Le mode `all` ajoute aussi, dans le rapport agrégé et la projection consolidée,
une dimension documentaire non bloquante calculée sur les fichiers Markdown et
MDX suivis par Git du SHA audité. Elle mesure lignes, octets, titres, sections,
liens internes et cycle de vie explicitement attesté ; elle n'applique pas les
seuils du code TypeScript et ne modifie aucun document inspecté. Un ancien run
dont le rapport agrégé ne contient pas cette dimension reste `NOT_MEASURED` en
projection offline.

- les contrôles manuels de changements peuvent utiliser la portée `WORKTREE` :
  c’est l’état partagé et évolutif du checkout, qui peut inclure le dirty state
  et les untracked étrangers ; ce scope n’autorise pas à modifier un chemin
  étranger et ne constitue pas une preuve de commit ou de publication ;
- le contrôle de pré-commit doit utiliser exclusivement la portée `STAGED`,
  c’est-à-dire le contenu exact issu de `git diff --cached`, en ignorant le
  dirty state et les untracked étrangers ;
- le contrôle de pré-push réel doit utiliser exclusivement la portée
  `PUSH_CANDIDATE`, c’est-à-dire les références et commits effectivement
  transmis par le protocole pre-push Git ; il doit scanner les ranges réellement
  envoyés plutôt que `HEAD`, `origin/main` ou le checkout courant ;
- chaque check statique du pre-push doit recevoir `--ref=<local-sha>` et lire
  l'arbre Git exact correspondant, sans staged, unstaged, untracked ni commit
  local étranger. Les SHA identiques sont dédupliqués ; une ref supprimée n'a
  pas d'arbre candidat ;
- le pre-push bloque les vérifications de protocole/fast-forward, whitespace,
  secrets, syntaxe SQL et les contrôles de configuration sensible directement
  touchés par le PUSH_CANDIDATE exact. Les audits de dépôt généraux, suites
  comportementales complémentaires, lint/typecheck globaux, V8 et duplication
  sont transférés à la CI; ils ne conditionnent pas la publication Git ;
- les gates dynamiques lourdes du pre-push complet (`test:scripts`, lint,
  typecheck, Vitest et build) utilisent `DYNAMIC_CANDIDATE` et un arbre
  éphémère construit exclusivement depuis le SHA candidat sous
  `artifacts/validation/prepush-candidate/<sha>/`. Elles ne doivent jamais
  lire le WORKTREE ni ses fichiers étrangers ; les gates compatibles invoquent
  le matérialiseur avec `--dependency-mode=reuse`, tandis que les builds
  npm/Vercel utilisent explicitement `--dependency-mode=isolated`. Cette voie
  complète est opt-in avec `npm run prepush:guard -- -Full`; les validations
  larges restent disponibles via les commandes de release canoniques ;
- les tests comportementaux et mesures V8 complémentaires sont lancés par la CI
  selon les chemins concernés; `-Full` reste une voie d'audit explicitement
  demandée et ne conditionne jamais un push ordinaire ;
- `work/` est interdit à la racine du dépôt, y compris pour les fichiers
  temporaires ; aucun générateur ne doit y écrire. `artifacts/` est la
  destination par défaut de tous les rapports, audits, preuves, exports, ZIP
  et temporaires, avec SHA et `runId` lorsque disponibles. Une exception
  n'existe que si un contrat précis impose une sortie native d'outil, un cache
  technique, un fichier de production ou une documentation durable ; toute
  nouvelle exception est documentée et vérifiable. Aucun dossier racine ad hoc
  n'est autorisé ; une preuve durable destinée au dépôt relève de
  `documentation/` ;
- les lifecycle temporaires réutilisent
  `scripts/ci/candidate-lifecycle.mjs` : candidates dynamiques sous
  `artifacts/validation/prepush-candidate/<sha>/`, sorties Next sous
  `artifacts/validation/playwright-next/<runId>/.run-<id>/`, et SQL
  read-only éphémère sous
  `artifacts/validation/supabase-inspection/<runId>/.run-<id>/`. Chaque cible
  porte son owner local et ses PIDs enfants ; le runner arrête et attend ses
  enfants avant suppression, détache ses liens puis vérifie l'absence. Une
  interruption abrupte laisse un résidu marqué pour inventaire ; elle ne le
  rend pas automatiquement supprimable ;
- aucun `publication-candidate`, clone, worktree ou copie persistante n'est
  autorisé ; le check read-only `check:candidate-lifecycle` signale les
  résidus sans les supprimer ;
- les réservations de familles d'artefacts réutilisent le verrou lifecycle
  partagé : chaque run réservé consomme immédiatement un slot et une seconde
  réservation du même `type/runId` est refusée. Les sorties sont résolues sans
  suivre de lien symbolique ou jonction dans les parents existants. La lecture
  `getArtifactReservationSummary` ne récupère ni ne supprime de réservation ;
  les propriétaires morts ne peuvent être récupérés que pendant l'admission
  verrouillée. Pour `validation/`, le plafond inactif reste 1 Gio et le run
  temporaire actif peut réserver jusqu'à 10 Gio, sous la surveillance globale.
  Les preuves compactes des contrôles sont bornées et réservées sous
  `artifacts/ci/quality-evidence/<gate>/` ou
  `artifacts/ci/security-evidence/<gate>/`; leur écriture est atomique et le
  workflow téléverse ces mêmes destinations.
  Les preuves publiques E2E et SQL sont isolées par run sous
  `artifacts/ci/public-evidence/<githubRunId>/`; leur création réserve la place
  et ne supprime pas le contenu d'un autre run.
  Une limite de runs ne déclenche jamais une suppression générique : seul
  l'owner canonique peut effectuer une rotation quand expiration, inactivité,
  références et chemins suivis sont vérifiés; à défaut, le producteur échoue
  explicitement fermé ;
- le contrôle examine aussi les enfants directs du parent du checkout et
  signale les entrées nommées `CleanMyMap` qui présentent la signature d'un
  checkout ou d'une copie. Il ne parcourt pas récursivement les dossiers
  étrangers et ne supprime aucune entrée ;
- `npm run check:candidate-lifecycle -- --strict` applique le ratchet contre
  `scripts/checks/candidate-lifecycle-baseline.json` : toute nouvelle
  candidate générée, entrée canonique inconnue, entrée ad hoc ou copie externe
  est bloquante.
  La baseline ne contient plus de résidu historique ; aucune entrée inconnue
  n'est supprimée automatiquement ;
- un rapport de script qui crée une candidate doit indiquer
  `CANDIDATE_CREATED`, `CANDIDATE_PATH` et `CANDIDATE_CLEANUP`. Un cleanup en
  échec est bloquant pour un verdict final `terminé` ;
- un outil ou une dépendance absente est un blocage `HOST_ENVIRONMENT` explicite,
  jamais un `SKIPPED_PARALLEL_CHANTIER`. Le fallback manuel matérialise `HEAD`
  comme candidat dynamique. `HOST_ENVIRONMENT` décrit une validation
  `BLOCKED`, mais ne bloque pas la publication si elle n'appartient pas aux
  protections impératives du commit ou du push ;
- l'invocation manuelle du guard sans protocole peut utiliser le fallback
  `origin/main...HEAD`, affiché explicitement comme `manual-fallback`, mais
  ses checks statiques doivent utiliser `--ref=HEAD` ;
- le hook `.githooks/pre-commit` reste automatique et bloquant sur `STAGED` en
  sélectionnant les contrôles selon les fichiers stagés (tout en conservant
  systématiquement sentinelles canoniques, audit des secrets et `git diff
  --cached --check`) ; le hook `.githooks/pre-push` doit exécuter le garde
  essentiel sur le `PUSH_CANDIDATE` exact transmis par Git. Ne jamais contourner
  les gardes de sécurité, secrets, AuthN/AuthZ, RLS ou intégrité. En cas d'échec,
  diagnostiquer et corriger la cause réelle; un fichier dirty étranger seul ne
  bloque pas le push d'un candidat indépendant. La CI porte les validations
  complémentaires et publie leurs résultats sur les commits concernés ;
- `npm run checks:changed` reste l'alias `WORKTREE` du mode `DEVELOPMENT`; il
  aide au diagnostic mais n'est pas une condition générale de publication ;
- `STAGED` et `PUSH_CANDIDATE` sont distincts : le premier décrit le contenu
  exact candidat du commit, le second les refs et commits effectivement
  publiés par le push ;
- toute modification d'un hook ou d'un script de scope doit préserver ces
  frontières, ne jamais utiliser `git add -A` et tester au moins un fichier du
  candidat et un fichier étranger hors candidat lorsque pertinent.

## Modes de validation

- `DEVELOPMENT` est la voie courante : lancer les tests et contrôles ciblés
  nécessaires au changement; `checks:development` reste disponible si plusieurs
  familles sont touchées ou si le risque le justifie.
- `FULL` lance l'audit global uniquement à la demande explicite. Il ne conditionne
  ni le développement, ni le commit, ni la publication Git ordinaire.
- Les déploiements Production utilisent l'API Git native de Vercel depuis un
  SHA publié, selon le runbook Vercel. Ne pas exécuter un build local, un
  candidat dynamique ou le pipeline DEPLOY pour créer un deployment.

Les profils ne dispensent jamais des contrôles de sécurité et d'intégrité
applicables. Réutiliser une preuve exacte lorsqu'elle couvre le candidat et que
ses entrées restent inchangées. Les rapports et états `PENDING`, `FAIL`,
`BLOCKED` ou `NOT_RUN` ne sont pas des succès.
### Qualification et priorité des familles jscpd

Lire les deux occurrences CURRENT et regrouper les fingerprints par
responsabilité avant toute mutation. Une famille reçoit une qualification :

- `MIGRATE_TO_CANONICAL` : migrer les consommateurs vers un owner déjà établi ;
- `CENTRALIZE_OWNER` : créer un owner commun seulement si une règle métier
  durable est réellement partagée et que la divergence évitée est démontrée ;
- `DELETE_PROVEN` : suppression justifiée après vérification des consommateurs ;
- `KEEP_INTENTIONAL` : duplication nécessaire à une frontière, une sémantique
  distincte, une lisibilité ou une preuve indépendante ;
- `TEST_SHARED_HARNESS` : mutualiser seulement l'infrastructure de tests, sans
  absorber les assertions métier ni de sécurité ;
- `NO_ACTION_NOISE` : similarité de texte sans gain architectural réel.

Prioriser les familles selon le risque et la source canonique :

```text
P0 sécurité, AuthN/AuthZ, RLS, ownership, scope, invariant sensible
P1 sources de vérité métier concurrentes
P2 duplication runtime de domaine, persistance ou API
P3 infrastructure runtime réutilisable
P4 infrastructure commune de tests
P5 duplication intentionnelle
P6 bruit textuel
```

Traiter P0 à P3 avant P4, sauf test nécessaire à la protection immédiate du
runtime ; pour une famille mixte, traiter d'abord son owner runtime. P5 et P6
ne sont pas des objectifs de réduction. Les preuves et le schéma persistant
des justifications sont définis dans
`documentation/development/TESTING.md` ; les familles conservées restent
réexaminables si leur contrat change.

### Condition d’arrêt des lots de duplication en FULL

Un lot de duplication ne peut être clôturé qu’après, dans cet ordre :

```text
rapport jscpd courant lu
→ familles touchées qualifiées
→ priorité P0–P6 justifiée
→ mutations cohérentes
→ validations de contrats ciblées
→ FULL : quality:duplication sur le candidat final exact
→ aucun nouveau fingerprint
→ métriques finales observées
```

Le cadre universel est dans `AGENTS.md` ; la qualification et la priorité
P0–P6 sont définies ici. La mesure jscpd et ses ratchets restent dans
`documentation/development/TESTING.md`. Pendant `DEVELOPMENT`, jscpd n'est pas
déclenché automatiquement par une extraction, un import ou un refactor et ne
constitue pas une condition de staging, commit, push ou clôture. Une
vérification ciblée reste possible si un risque concret est démontré. En
`FULL`, `SKIPPED` ou `NOT_RUN` pour jscpd ne constitue pas une validation : le
rapport doit mesurer le même candidat final que celui qui sera committé, et
toute modification ultérieure impose de l'actualiser.

Ne jamais relever seuil, grâce, baseline ou exclusion pour fermer le lot. Une
mise à jour de baseline n’est recevable que pour ratifier une amélioration
mesurée sous la politique existante. Si une validation de sécurité directement
concernée échoue, la condition d’arrêt reste non satisfaite.

## Nettoyage et mutations

- un cleanup destructif exige une provenance démontrée, une cible explicite et
  un périmètre vérifié ;
- conserver les artefacts utiles et les chantiers parallèles ; ne jamais
  nettoyer ou réinitialiser une zone étrangère ;
- ne pas transformer un diagnostic, un rapport ou un dry-run en preuve de
  mutation appliquée ;
- respecter les options et garde-fous propres à chaque script avant toute
  opération distante.

Les artefacts générés doivent rester dans les emplacements prévus par le
script ou dans les dossiers techniques existants, jamais à la racine par
commodité.

`npm run artifacts:inventory` parcourt uniquement les métadonnées sous
`artifacts/`, ignore les liens sans les suivre, déduplique les identités de
fichier disponibles et signale les volumes logiques et uniques, provenance,
SHA/runId détectables, propriétaires et diagnostics. `npm run artifacts:clean`
est en dry-run ; `npm run artifacts:clean -- --apply` supprime les candidates
éphémères seulement si leur marqueur complet concorde avec famille, clé, dépôt
et chemin, si le propriétaire local et tous ses enfants sont absents, si les
chemins sont sûrs et non suivis, et si l'empreinte n'a pas changé. Les builds
Next reconnus par un `tsconfig` généré ou un layout `.next/dev` strictement
allowlisté sont supprimés après confirmation sous verrou qu'aucun serveur
Playwright/Next n'est actif ; une erreur ou un état processus inconnu préserve
les cibles. Une racine contenant des liens est éligible seulement si leur
chemin et leur cible concordent avec la provenance enregistrée ; le retrait
supprime l'entrée du lien sans parcourir sa cible. Le verrou
`artifacts/.lifecycle.lock` protège aussi l'identité
réobservée d'un verrou périmé avant sa récupération. Les liens, jonctions,
liens sans provenance vérifiable, preuves référencées, owners inconnus, backups
et exports restent préservés.
Les hooks n'exécutent pas ce scan récursif.

L'inventaire en lecture seule `npm run artifacts:inventory --
--retained-candidates` énumère tous les runs prepush et Playwright par volume
décroissant, avec taille logique/unique, âge, état owner/enfants, références,
état de provenance des liens et cause exacte de conservation. Les marqueurs
invalides distinguent l'erreur de lecture, le JSON invalide et chaque champ de
validation rejeté. Les diagnostics ne sont pas tronqués. L'inventaire inspecte
les liens avec `lstat`/`readlink` et ne suit jamais les jonctions vers leurs
dépendances.

Rétention opérationnelle : les candidates et builds isolés sont nettoyés en fin
d'exécution ; un résidu marqué est rééligible après 24 h, vérification de son
owner et de ses enfants, relecture des références, des chemins suivis et d'une
empreinte incluant les liens. Le retrait récursif ne suit jamais les liens :
il retire uniquement les entrées de lien contenues dans la racine temporaire
marquée, sans toucher leurs cibles. Les runs sans marqueur, owners inconnus,
références illisibles et chemins suivis restent conservés. Les rapports bruts Playwright et logs
ordinaires ciblés expirent après 7 jours ; les diagnostics compacts après 30
jours. Le reporter Playwright, la fermeture du serveur de validation, le
producteur de logs bornés et `artifacts:clean -- --apply` déclenchent le même
nettoyage. Les logs ordinaires limités aux fichiers `.log` racine, `logs/` et
`qa/` expirent ; les sorties `validation/`, CI, backups et exports restent
hors de cette règle générale. Avant mutation, il vérifie les références des manifests de preuve,
les chemins suivis, les liens, l'activité et l'empreinte. La politique
quality-audits reste gérée par son owner canonique. Les archives de coverage-
publication et duplication-publication ne sont candidates à la rétention qu'avec
un manifeste validé par le contrat complet du producteur, aucun chemin suivi
par Git, aucun lien ni référence, un âge d'au moins
30 jours et hors SHA courant ; les trois SHA les plus récents par famille
restent conservés. Pour la couverture, la preuve validée doit aussi appartenir
au dossier SHA examiné ; une preuve réutilisable d'un autre SHA ne suffit pas.
Toute preuve mal formée ou structure inconnue reste protégée.
Backups, exports, références ambiguës et provenance inconnue restent aussi
protégés. Le volume visé est ≤3 Gio hors preuves protégées et sorties actives.
Le budget est contraignant : le runner attend l'acquisition du verrou de
campagne, exécute ensuite le cleaner canonique et réobserve le volume avant
toute matérialisation ; il bloque au-delà de 10 Gio inactifs ou sous 15 Gio libres.
Une découverte Playwright --list ne nettoie pas et ne matérialise pas de candidate.
Au-delà de 3 Gio inactifs il signale le dépassement sans supprimer de preuve.
Les materializations dynamiques sont surveillées : plafond de 10 Gio par run
et arrêt contrôlé dès que l'espace libre passe sous 3 Gio. Les candidats
abandonnés gardent le délai minimal de 24 h. Ces seuils sont partagés depuis
`candidate-lifecycle.mjs`; les familles visibles sont toutes sorties par
l'inventaire, sans troncature des lignes de volume. Une référence trop grande,
illisible ou ambiguë bloque la suppression. Les outputs Playwright/logs bruts
expirent après 7 jours et diagnostics compacts après 30 jours. Les résultats
et rapports HTML Playwright sont redirigés dans la racine éphémère dédiée ; le
moniteur couvre cette racine entière, y compris builds Next.js, rapports,
résultats et dépendances isolées. L'owner quality-audits conserve les 3 SHA
récents et les preuves complètes/actives. Les runs Playwright écrivent chacun sous un identifiant d'exécution dédié ; le
collecteur de logs borne une capture à 32 Mio au maximum (les producteurs
existants utilisent 4 ou 8 Mio).
Backups, exports, preuves liées, owners actifs ou inconnus et travaux
concurrents restent protégés.

Validation locale des scripts lorsque les tests associés existent : commencer
par lancer directement le fichier de test associé s'il est autonome (`node
--test <fichier.test.mjs>`, avec les options Node propres au fichier) ou la
commande ciblée canonique du script. Utiliser `npm run test:scripts` pour une
itération locale complète uniquement lorsque le runner, sa découverte,
l'ordonnancement ou un harness partagé est modifié, qu'une validation complète
est explicitement demandée, ou qu'un risque transversal démontré exige la suite.
Avant cette suite, vérifier son
coût, l'état mutable du worktree et ses dépendances exclusives. Un résultat
obtenu sur un worktree mouvant n'est pas une preuve du candidat immuable ;
après une modification, relancer d'abord les tests exacts affectés. Ne pas
annoncer le runner complet comme PASS si un échec reste présent. Cette boucle
locale ne remplace ni ne saute un contrôle complet rendu obligatoire par un
hook, le publisher canonique ou la CI.

```bash
node --test scripts/ci/select-e2e-sql-plan.test.mjs
```

## Récupération exceptionnelle d'une chaîne locale non publiable

La reconstruction d'historique est autorisée uniquement pour une chaîne
strictement non publiée dont chaque contribution est démontrée par une
intention pré-commit enregistrée et dont la base est `origin/main`. Toute
demande d'implémentation ou de publication porte l'autorisation permanente du
propriétaire pour cette récupération contrôlée : après un manifeste stable et un
`--dry-run` qui démontre le rejeu exact, poursuivre sans confirmation
supplémentaire. Cette autorisation ne crée pas de preuve d'attribution. Le mécanisme
exécutable canonique est `npm run recover:unpublished-chain -- --manifest=<json>`
(`--dry-run` pour l'inspection sans écriture de référence ni de provenance).
Le manifeste d'entrée énumère la base distante attendue, le `HEAD` local attendu,
et les SHA/intention d'origine des commits dans leur ordre parent-enfant.

Avant toute reconstruction, le mécanisme prend le verrou de finalisation et le
verrou exclusif de l'index. Il refuse une branche autre que `main`, une chaîne
non linéaire, un `HEAD` ou `origin/main` mouvant, une intention absente ou
ambiguë, un patch dont les chemins diffèrent de l'intention, ou un conflit au
replay. Il écrit sous `.git/cleanmymap-commit-attribution/unpublished-chain-recoveries/`
un backup vérifiable comprenant les commits d'origine par ref dédiée, les
intentions, attestations, patches binaires, l'index brut, patches staged et
worktree, ainsi que les octets et modes des entrées locales affectées. Le
manifeste et les empreintes des payloads sont vérifiés avant poursuite; ce
répertoire Git commun est hors de la rétention des artefacts de validation.

Chaque commit reconstruit reçoit une nouvelle intention avant sa création et
un trailer valide avant attestation. Une intention historique exactement
enregistrée peut prouver un patch préparé sur un ancêtre plus ancien seulement
si cet ancêtre est vérifié, les chemins correspondent au commit d'origine et
le patch s'applique sans conflit sur le parent réel et produit exactement le
tree du commit d'origine. Si le tree de l'intention correspond au commit mais
que son patch depuis l'ancêtre contient des changements déjà hérités, seule la
delta parent/tree réellement portée par le commit peut être rejouée, et
uniquement si ses chemins sont exactement ceux de l'intention; les deux patches
sont sauvegardés et qualifiés séparément. Les attestations anciennes
divergentes sont préservées comme données historiques mais ne sont pas acceptées
comme preuve.
Le mécanisme vérifie l'équivalence du tree final, l'empreinte inchangée de
l'index/worktree, et la stabilité de `origin/main`, puis met à jour `main` par
`update-ref` avec l'ancien SHA comme valeur attendue. Une interruption avant
cette comparaison laisse `main` intact et conserve le backup pour diagnostic.

En cas d'évolution concurrente ou d'échec transitoire, actualiser les refs,
réinventorier l'index et le worktree, reconstruire le manifeste depuis le dernier
état réconcilié et refaire le dry-run. Ne pas répéter un conflit déterministe
sans changement d'entrée, mais ne pas clore partiellement au seul premier échec
transitoire. La récupération ne s'applique jamais à un commit déjà publié.

Cette exception ne s'applique jamais à un commit déjà contenu dans
`origin/main`; aucun push forcé, amend, rebase distant, trailer fabriqué,
attestation rétroactive ou contournement du publisher n'est permis. Après
récupération, les validations applicables sont réexécutées et la publication
reste exclusivement `npm run publish:main`, qui revalide les attestations et
le fast-forward.

## Contrat de quotas par famille (artifacts v2)

Les nouvelles écritures utilisent exclusivement les dix familles canoniques
déclarées par `ARTIFACT_FAMILY_POLICIES` dans
`scripts/ci/candidate-lifecycle.mjs`. Toute sortie persistante réserve sa
taille maximale avant création avec `reserveArtifactFamily`, sous
`artifacts/.lifecycle.lock`, avec un type stable et un `runId` vérifié dans
`artifacts/<famille>/<type>/<runId>/`. Le writer appelle `check()` pendant ou
après l'écriture et `release()` dans `finally`; un dépassement ou une mesure
ambiguë bloque le run. Les réservations concurrentes comptent dans le budget,
et les réservations d'un owner étranger ou inconnu restent protégées. Ne pas
supprimer manuellement une réservation, contourner ce contrat par un autre
chemin ou déplacer une sortie hors famille.

Plafonds d'admission : validation 1 024 Mio; CI 768 Mio; Playwright 512 Mio;
quality-audits 512 Mio; coverage-publication 768 Mio; duplication-publication
256 Mio; reports 768 Mio; logs 512 Mio; backups 1 024 Mio; exports 1 024 Mio.
Le plafond couvre les fichiers conservés, preuves protégées incluses; les runs
actifs ont leur monitor séparé. Les rétentions sont : temporaires validation
supprimés en fin de run, résidus après 24 h; CI 7 jours/2 runs, diagnostics
compacts 30 jours/10 runs; Playwright 7 jours/2 runs; audits 3 SHA/2 runs par
type/SHA; publications au moins 30 jours, SHA courant et trois SHA récents,
observations de couverture 2 par scope/SHA; rapports 30 jours/3 runs par
domaine/type; logs 7 jours, 32 Mio par fichier et 128 Mio par type; backups
sans effacement générique; exports 30 jours/3 par type uniquement si leur owner
les qualifie de régénérables. La rétention est une borne maximale, pas une
permission de supprimer une preuve, un chemin suivi, une donnée liée ou un
owner ambigu.
Le générateur `assemble-impact-report.mjs` écrit uniquement sous
`artifacts/reports/product/current/` et réserve jusqu'à 16 Mio avant de créer
ou remplacer le rapport.
L'audit d'architecture écrit sous `artifacts/reports/architecture/<SHA>/` et
réserve sa taille mesurée avant écriture. Si l'admission atteint la limite de
trois SHA, son owner de rétention peut retirer uniquement un rapport vérifié,
âgé d'au moins 30 jours, non suivi, non référencé et hors des trois SHA récents;
les racines historiques `artifacts/architecture/` restent préservées jusqu'à
leur migration vérifiée.

Le monitor global reste obligatoire : cible inactive 3 Gio, blocage à 10 Gio,
15 Gio libres avant campagne lourde, 10 Gio par run temporaire et arrêt sous
3 Gio libres. `artifacts:inventory -- --summary` publie également les budgets mesurés et
les racines historiques non classées; celles-ci restent préservées et toute
production y est interdite jusqu'à migration vérifiée. Le déplacement ne
réduit jamais le volume et ne doit pas créer une nouvelle racine.
