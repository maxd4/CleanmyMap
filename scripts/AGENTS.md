# Gouvernance locale — `scripts`

Appliquer le
[contrat de défaillance bornée](../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources)
aux scripts et contrôles. Borner aussi leurs diagnostics, processus enfants et reprises.

`AGENTS.md` est l'owner unique du workflow général (R01–R06). Héritage : gouvernance racine → ce périmètre scripts. Ce fichier concerne les
contrôles, audits, helpers CI, nettoyage, données, design, développement,
médias et rapports présents sous `scripts/`.

## Intention des outils

- ne jamais affaiblir un check uniquement pour obtenir un résultat vert ;
- avant de créer une nouvelle commande `check:*` ou `audit:*`, appliquer le [cahier des charges canonique](../documentation/development/testing-quality-audits.md#cahier-des-charges-dune-nouvelle-commande-check-ou-audit) (owner unique, `quality-control-inventory.mjs`, portabilité `fileURLToPath`, JSON déterministe, démarrage `informational`, exclusions motivées, tests CLI et doc `CURRENT`). Les routes HTTP `GET /api/*` restent gouvernées par `apps/web/src/app/api/AGENTS.md` ;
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
- pour lancer un outil externe, transmettre les arguments structurés avec `shell: false`, fixer le `cwd` et résoudre la capacité réelle via le helper canonique `ci/python-executable.mjs` pour Python ; ne pas supposer qu'un alias (`python3`, `.cmd`) existe. Sur erreur d'environnement, qualifier l'erreur, tester les candidats disponibles sans répéter la commande incompatible, puis corriger le mécanisme propriétaire si le défaut est reproductible. Voir [exécution locale](../documentation/operations/agent-resource-recovery.md#exécution-locale-des-outils).
- les tests qui créent un worktree Git allouent une destination unique par
  exécution, marquent la ressource comme possédée seulement après la réussite
  de `git worktree add` et ne retirent que les worktrees ainsi créés. Un échec
  de création ou une destination préexistante ne doit jamais déclencher une
  suppression récursive de cette destination ; couvrir la concurrence et le
  chemin préexistant par des tests déterministes.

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

[AGENTS.md](../AGENTS.md) et la [procédure R05](../documentation/operations/agent-governance-procedures.md#r05--détails-git-attribution-et-publication) portent les invariants universels; conserver ici les gates et mécanismes propres aux scripts.

Utiliser `npm run publish:main`, jamais `git commit` direct. Le hook `.githooks/commit-msg` exige un trailer UUID `CleanMyMap-Attribution-Intent`; publisher/recovery créent leurs commits avec `commit-tree` et l'intention préalable.

Tout titre de commit rattaché à un lot doit inclure explicitement son identifiant/nom (ex. `fix(route): [ROUTE-ALG-01] refill budget after 2-opt` ou `ROUTE-ALG-01: fix(route) refill budget after 2-opt`) afin d'assurer la traçabilité directe entre prompts, commits et revues.

Si un commit local concurrent bloque `publish:main`, fetcher `origin main`, réconcilier et retenter une fois le seul périmètre attribué avant `BLOQUE`. Si un commit local étranger déjà présent devant `origin/main` est propre et déjà attesté, sa publication conjointe est autorisée pour débloquer le lot courant (sans bypass, sans force-push et sans pousser un commit connu en échec), en signalant son titre dans `LIMITES / ATTENTION_REVUE`.

Avant commit, lancer `npm run check:lot-quality -- --base-ref=<base> --files=<chemins-exacts>` sur le lot. Par défaut, complexity/functionLength, top-heavy et les signaux quality-gaming de maintenabilité (dont duplication et documentation-maintainability) sont consultatifs : le gate les affiche en `QUALITY_ADVISORY` et les conserve dans la preuve. Utiliser `--strict` pour les lots explicitement consacrés à la qualité, où ces findings redeviennent bloquants. `gate-owner-modified` et `active-doc-exclusion` restent toujours bloquants et inexemptibles; toute erreur technique ou preuve absente/malformée échoue aussi de façon fermée. `commitCandidate` relance le gate une fois sur le candidat isolé en mode par défaut, sans `--strict`, et conserve ses avertissements dans l'attestation. Une exemption quality-gaming exige finding/code et chemin exacts plus une raison. `qualityDeltaExemptionReason` ne couvre que la marge top-heavy REVIEW et reste dans l'attribution. Les contrôles de sécurité, d'intégrité, de secrets, de tests, d'attribution et `git diff --check` restent bloquants; les hooks ne lancent pas ce gate.

Ne jamais interrompre un `check:lot-quality` actif; avancer sur des checks légers ou attendre sa fin.

Sur pression mémoire, OOM, timeout ou sortie V8 vide sans finding réel (notamment
sur un gros lot de 14 fichiers ou plus), scinder obligatoirement le lot en
sous-lots cohérents (p. ex. 3–6 fichiers) et publier chaque sous-lot validé
l'un après l'autre seulement après réussite technique de `check:lot-quality`; le
statut stylistique `ADVISORY` en mode par défaut n'est pas un échec technique.
Aucun moteur ni contrôle bloquant ne se contourne.

Pour les gros lots, garder `--files` limité à l’inventaire attribué, sans ajouter les fichiers devenus dirty ensuite; `LOT_QUALITY_TIMINGS=1` affiche les durées des moteurs sans changer le verdict ni la sortie par défaut. Les moteurs ESLint ciblés peuvent tourner en parallèle, mais l’analyse typée différentielle s’exécute après eux et ne relit la base que pour les fichiers modifiés qui ont encore un finding `TYPE_SAFETY` après changement.

- Distinguer `WORKTREE_LIVE`, `STAGED`, `COMMITTED_SNAPSHOT`, `PUSH_CANDIDATE` et `DYNAMIC_CANDIDATE`; réutiliser une preuve seulement si ses entrées correspondent.
- `run-validation-mode --auto-publish` exige le patch exact des hunks attribués, leurs chemins `--candidate-file` et un index isolé depuis `HEAD`; le patch seul ne prouve pas l'attribution.
- Inventorier `--no-renames`; produire les patches `--binary --full-index`. Les vérificateurs publisher/remote lient intentions, arbres, chemins, scope, preuves et attestation; ils ne prouvent pas l'exécution des tests. Mise à jour distante : SHA attendu, fast-forward sans force.
- Avant récupération d'index, utiliser le snapshot vérifié `UNKNOWN_PREEXISTING`. Réconciliation exige entrées stables et preuves de chemins; reconstruction suit [UNPUBLISHED_CHAIN_RECOVERY.md](ci/UNPUBLISHED_CHAIN_RECOVERY.md).
- Le verrou d'index attend au plus 120 secondes, avec intervalle de 40 à 500 ms. À acquisition, revérifier
  refs, candidat et index. Ne réessayer que la contention explicite, sans supprimer un verrou actif.
  Après expiration, si `.git/index.lock` est prouvé orphelin (métadonnées inchangées, aucun processus
  `git`/`node`/publisher actif le détenant), l'agent supprime lui-même le verrou orphelin après journalisation
  de sa taille, de son `mtime` et du contrôle de processus, puis revérifie refs, index et worktree avant reprise.
- Pour un conflit d'index sauvegardé, vérifier manifeste et empreintes index/patch/travail; consigner, réappliquer seulement les hunks compatibles et préserver les autres selon R05. La preuve d'orphelin reste obligatoire avant suppression d'un lock.
- Pour les deux paliers et la réutilisation des scans, suivre
  [le guide de validation](../documentation/development/validation-execution-guardrails.md).

### Coordination multi-sessions

- Construire chaque candidat avec l'index isolé du publisher. Après publication
  réussie et mise à jour des références, rafraîchir l'index partagé uniquement
  pour les chemins publiés dont le worktree est propre (`git reset -q HEAD --
  <chemins>`). Si un chemin est encore modifié, préserver son index et son
  worktree et le signaler; ne jamais faire de reset global. Le diagnostic
  `PUBLISH_INDEX_PHANTOM_DELETIONS` est informatif et ne modifie aucun état.
- Toute refactorisation Web qui change une signature partagée, un type partagé
  ou du JSX déclenche `npm run typecheck -w apps/web` avant publication.
- Granularité : un commit porte une unité logique complète et testable (code,
  tests directs et documentation `CURRENT` impactée), avec environ 3 à 8
  fichiers visés. Scinder uniquement les domaines indépendants, un fichier
  bloqué par un hunk étranger ou une suppression staged fantôme, ou un refactor
  volumineux de plus d'environ 10 fichiers. Éviter les micro-commits artificiels
  qui multiplient les runs CI/CodeQL annulés.
- Les sessions concurrentes attendent le verrou de finalisation avec une borne
  explicite et un message de diagnostic. Ne jamais supprimer ni déplacer un
  verrou détenu par un processus actif.
- **Zéro résidu dirty abandonné en fin de lot** : corriger les findings qualité
  (`cycles`, `top-heavy`, `quality-gaming`, `unused-vars`, `lint`, TypeScript)
  de ses propres fichiers avant clôture au lieu de les laisser en attente dans
  le worktree. Laisser un fichier attribué non publié exige un blocage concret
  et démontré, consigné avec sa signature exacte.
- **Isolation stricte de l'inventaire initial** : tout fichier devenu dirty
  ou non suivi après l'ouverture d'un lot est étranger à ce lot ; ne jamais
  l'ajouter au `--files` de `check:lot-quality` ni l'inclure dans le commit.
- **Découpage immédiat sur échec ou lenteur d'un gros lot** : lorsqu'un lot de
  plus d'environ 10 fichiers échoue sur `check:lot-quality`, le découper sans
  attendre par sous-famille fonctionnelle (3 à 8 fichiers), corriger chaque
  cause racine (sans contournement ni affaiblissement de seuil).
- **Priorité aux cycles et erreurs TypeScript** : tout cycle d'import ou toute
  erreur `typecheck` présente dans un sous-lot attribué est corrigée dans ce
  même sous-lot avant publication, jamais reportée ni contournée.
- **Gate** : un seul `check:lot-quality` par checkout (queue auto) ; pas de double run avant `publish:main`.
- **Sous-lots PASS** : publier via `npm run publish:main` après PASS du gate et
  des tests directs.
- **Tests** : TS/TSX Web via `npm run test -w apps/web -- <chemins>` ;
  `node --test` réservé aux `.mjs` de `scripts/`.

- Les candidats documentaires durables utilisent `CANDIDATE.manifest.json` sous
  `documentation/specs/<chantier>/` . Les validations restent sous `artifacts/validation/` . Pour les
  campagnes longues et migrations sensibles, appliquer les contrats ci-dessous et
  [TESTING.md](../documentation/development/TESTING.md) .

### LEGACY / COMPATIBILITY

Les anciens noms `workspace:*`, `codex/*`, `publish/*`, les claims, locks,
worktrees liés et métadonnées de runs ne décrivent que la migration historique.
Ils ne gouvernent aucun nouveau lot et ne doivent pas être consommés par les
guards CURRENT.

## Portée Git des contrôles

### Audits quality dans le checkout canonique

Le runner `npm run audit:quality -- <mode>` accepte un checkout dirty ou concurrent et capture `auditedHead` ,
`runId` , l’état initial et la provenance `COMMITTED_SNAPSHOT` ou `WORKTREE_LIVE` . Les contrats des engines,
artefacts et de rétention sont dans
[testing-quality-audits.md](../documentation/development/testing-quality-audits.md) . Ne pas attribuer le
worktree au SHA ni modifier automatiquement seuils, baselines ou justifications.

Le préflight Supabase classe les instructions SQL exécutables en `ORDINARY` , `SENSITIVE` ou `REVIEW_REQUIRED`
. Une migration ordinaire compatible ne requiert pas de replay complet ; sécurité, RLS, intégrité et
concurrence gardent leurs preuves ciblées.

Les contrôles Git des scripts distinguent les portées suivantes.

- les contrôles manuels de changements peuvent utiliser la portée `WORKTREE` :
  c’est l’état partagé et évolutif du checkout, qui peut inclure le dirty state
  et les untracked étrangers ; ce scope n’autorise pas à modifier un chemin
  étranger et ne constitue pas une preuve de commit ou de publication ;
- le pré-commit utilise exclusivement le contenu exact de `git diff --cached`
  (`STAGED`), sans dirty state ni untracked étrangers ;
- le pre-push scanne exclusivement les références/commits du protocole
  (`PUSH_CANDIDATE`) et leurs ranges, jamais `HEAD`, `origin/main` ou le checkout ;
- chaque check statique reçoit `--ref=<local-sha>` et lit son arbre exact, sans
  index, worktree ni commit étranger. Dédupliquer les SHA; une ref supprimée
  n'a pas d'arbre candidat ;
- le pre-push bloque les vérifications de protocole/fast-forward, whitespace,
  secrets, syntaxe SQL et les contrôles de configuration sensible directement
  touchés par le PUSH_CANDIDATE exact. Les audits de dépôt généraux, suites
  comportementales complémentaires, lint/typecheck globaux, V8 et duplication
  sont transférés à la CI; ils ne conditionnent pas la publication Git ;
- les gates lourdes `-Full` (`test:scripts`, lint, typecheck, Vitest, build)
  utilisent un `DYNAMIC_CANDIDATE` éphémère sous
  `artifacts/validation/prepush-candidate/<sha>/`, construit depuis le seul SHA
  candidat et isolé du WORKTREE. Gates compatibles : `--dependency-mode=reuse`;
  builds npm/Vercel : `isolated`. Opt-in par `npm run prepush:guard -- -Full` ;
  les validations larges restent dans les commandes release canoniques ;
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

`DEVELOPMENT` utilise les contrôles ciblés ; `checks:development` est disponible pour plusieurs familles. `FULL` exige une demande explicite et ne conditionne pas le push ordinaire. Les déploiements Production suivent le runbook Vercel depuis un SHA publié, sans pipeline DEPLOY local. [AGENTS.md](../AGENTS.md) R03 et R05 régissent les statuts, la réutilisation des preuves et les protections.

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

Une mutation distante exige une autorisation et les garde-fous du script. Un nettoyage destructif exige
provenance démontrée, cible explicite et périmètre vérifié. Préserver preuves référencées, chemins suivis,
liens ambigus, owners inconnus et travaux concurrents. Un dry-run ne prouve aucune mutation.

`npm run artifacts:inventory -- --retained-candidates` inspecte métadonnées et liens sans les suivre.
`npm run artifacts:clean` est un dry-run ; `npm run artifacts:clean -- --apply` ne retire que les candidates
éligibles après contrôle du marqueur, propriétaire et enfants absents, références, chemins et empreinte
inchangés. Le verrou `artifacts/.lifecycle.lock` protège la récupération. Les liens sont retirés comme entrées
sans parcourir leur cible. Les preuves de qualité, publication, duplication, backups et exports restent sous
leurs owners.

Les résidus temporaires marqués sont rééligibles après 24 h, les logs et rapports Playwright bruts après 7
jours et diagnostics compacts après 30 jours. Les références illisibles, marqueurs invalides ou suppressions
incertaines préservent les cibles avec diagnostic. Les familles et budgets sont définis ci-dessous et dans
[TESTING.md](../documentation/development/TESTING.md) .

La validation ciblée utilise `node --test <fichier.test.mjs>` avec les options du script. Réserver
`npm run test:scripts` à une modification du runner, de la découverte, de l’ordonnancement ou du harness
partagé, à une demande explicite ou à un risque transversal démontré. Vérifier coût, état mutable et
dépendances exclusives ; une preuve sur worktree mouvant ne vaut pas preuve du candidat.

## Récupération exceptionnelle d'une chaîne locale non publiable

Toute demande d'implémentation ou de publication porte l'autorisation permanente
du propriétaire pour reconstruire une chaîne locale non publiée avec un rejeu
exact; aucune confirmation supplémentaire n'est requise si manifeste stable et
`--dry-run` prouvent l'équivalence. Comme unique développeur, l'agent est autorisé
par défaut à reconstruire toute chaîne locale non publiée `origin/main..HEAD`,
même sans intent source ou avec des commits empilés. Suivre
[`UNPUBLISHED_CHAIN_RECOVERY.md`](ci/UNPUBLISHED_CHAIN_RECOVERY.md) pour le backup
et les preuves. Les quatre étapes sont :

1. Après fetch, enregistrer `origin/main`, `HEAD` et les commits; créer et vérifier
   `refs/cleanmymap/recovery/<id>` vers l'ancien `HEAD`. Sauvegarder index, patches
   binaires et octets/modes/liens dirty et untracked.
2. Inventorier chaque delta dans l'ordre. Si un intent manque, vérifier parent,
   arbre, chemins et hash du patch dans les objets Git locaux; ne rien attester
   rétroactivement. Préserver tous les hunks étrangers. Pour un `D` indexé et un
   `??` homonyme bloquant, restaurer l'entrée d'index depuis `HEAD` seulement si
   contenu et mode sont prouvés identiques octet par octet.
   Lors de la synchronisation post-commit, le publisher peut aussi rétablir un
   `D` indexé accompagné de son `??` homonyme seulement si les entrées blob de
   base et du candidat ont le même mode et le même objet, et si le fichier
   disque est régulier, non symlink, de hash identique et de mode compatible
   (bit exécutable conservé sur POSIX). Il répète ces contrôles sous verrou
   avant `update-index --cacheinfo`; le fichier disque n'est jamais réécrit.
   Une suppression réelle, une divergence, un mode différent ou une course
   reste préservée et bloquante.
3. Rejouer les deltas sur index isolé depuis `origin/main`, avec un intent neuf
   avant chaque commit, lié au nouveau parent, arbre, chemins et preuves. Publier
   les lots dans l'ordre avec `npm run publish:main`.
4. Rafraîchir `origin/main`, vérifier les SHA attribués, la parité du tree et la
   CI. Supprimer la ref temporaire seulement après parité confirmée. Ne jamais
   réécrire la ref distante ni forcer son push; garder le backup en cas de conflit.

Le rejeu utilise `recover:unpublished-chain` quand ses preuves et son `--dry-run`
suffisent. Sinon, le hash du patch original et les métadonnées des objets locaux
peuvent prouver le delta, mais chaque commit reconstruit garde obligatoirement son
intent neuf préalable et passe par `publish:main`.

## Contrat de quotas par famille (artifacts v2)

Les nouvelles écritures utilisent exclusivement les familles canoniques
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
quality-analysis-cache 80 Mio/3 fichiers; quality-audits 1 024 Mio;
coverage-publication 384 Mio; duplication-publication 128 Mio; reports 768 Mio;
logs 512 Mio; backups 1 024 Mio; exports 1 024 Mio.
Le plafond couvre les preuves gardées; les runs actifs ont leur monitor.
Rétention : validation temporaire fin de run/résidus 24 h; CI 7 j/2, diagnostics
30 j/2; Playwright 7 j/2; cache 3 j/3/80 Mio; audits dernier complet+SHA courant
+références, max 1 024 Mio; couverture SHA courant+3/384 Mio; duplication
2 SHA/128 Mio; rapports 30 j/3; logs 7 j, 32 Mio/fichier, 128 Mio/type;
backups sans purge; exports 30 j/3 si régénérables. Racines historiques bornées :
`quality-structure`, `audit-runs`, `architecture-import-graph`,
`repository-inventory`, `audit-exports`, `quality-hardening`,
`classification-comparison`. `sql-proof-*`, `supabase-proof-*`, `lot*-*`,
`ci-run-*`, `ci-evidence-*` expirent à 7 j; `tmp` et `.remove-*` à 24 h.

`artifacts:clean -- --dry-run` simule; `--apply` purge. `prepareHeavyArtifactBudget` purge sous verrou et bloque au-delà de 3 Gio inactifs. Les chemins suivis, référencés, actifs, ambigus, symboliques et `backups/` restent protégés.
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
