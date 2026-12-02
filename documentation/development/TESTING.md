# Testing Guide

Guide canonique de validation du dépôt CleanMyMap.

## Principe

Une commande ne doit jamais être présentée comme « globale » si elle ne couvre qu'une partie du dépôt.

Le workflow CleanMyMap distingue les modes `DEVELOPMENT`, `FULL`, `DEPLOY` et
`RELEASE`. DEPLOY valide les exigences essentielles d'un candidat Web pour
Vercel indépendamment de FULL ; RELEASE accepte une preuve FULL globale ou une
attestation DEPLOY autonome lorsque la cible est une release Web. Les tests
spécialisés restent des briques appelables séparément.

Les quality/security gates distinguent `PASS` (aucune anomalie bloquante ni
avertissement), `PASS_WITH_WARNINGS` (contrôle exécuté, avertissements visibles
et motivés, sans anomalie bloquante), `FAIL` (violation démontrée) et `BLOCKED`
(contrôle impossible ou preuve indisponible). Un avertissement reste présent
dans le JSON de preuve et les résumés CI ; il ne devient jamais un succès
silencieux. `BLOCKED` n'est ni exécuté avec succès ni accepté comme passage.
Les défauts secondaires documentaires peuvent avertir ; les violations de
gouvernance canonique, secrets, migrations, skills ou données privées restent
bloquantes selon le contrat spécialisé.

## Attribution, scopes et preuves de livraison

Au démarrage, chaque exécution capture sa référence initiale (`HEAD`,
`origin/main`, index, chemins tracked dirty et untracked) et l'allowlist de ses
fichiers attribués. Référence et périmètre restent gelés jusqu'à la clôture.
Un worktree dirty n'arrête pas les opérations indépendantes. Chaque commit
contient uniquement les changements explicitement attribués et validés pour
son lot ; les changements étrangers staged, unstaged ou untracked sont
préservés et exclus. Plusieurs lots ne partagent un commit qu'avec attribution
et validation explicites pour chacun. Une écriture concurrente sur le même
chemin est une collision à préserver et signaler ; elle bloque seulement les
opérations dépendant de ce chemin.

Une évolution ultérieure de `HEAD`, `origin/main`, de l'index ou du worktree ne
déclenche ni extension de périmètre, ni resynchronisation fonctionnelle, ni
rejeu de preuve, ni nouvelle validation globale. Les validations globales
utilisent les candidats immuables des mécanismes existants dans `scripts/ci`
(arbre statique par SHA ou `DYNAMIC_CANDIDATE`). Une preuve issue du worktree
mutable ne peut être attribuée à un SHA. Le rapport conserve tout échec observé
sur le candidat vérifié : corriger uniquement les causes attribuables au lot,
et signaler séparément les défauts préexistants ou étrangers.

Les règles universelles R01–R12 ont une source unique dans la gouvernance
racine. Le
périmètre d'un commit (lot courant attribué) est distinct du périmètre d'un push
(tous les commits locaux validés en avance sur `origin/main`, quel que soit
leur writer). Le publisher inventorie automatiquement les commits Git, leurs
auteurs, parents, trees et chemins réellement modifiés. Le responsable du lot
reste une donnée distincte ; s'il est inconnu, il n'est pas inféré et cette
absence seule ne bloque pas la publication.
Appliquer les modalités MAIN-ONLY d'`AGENTS.md` : au début et à la fin du lot,
fetcher puis vérifier la divergence, et reprendre la file avec `npm run publish:main`
si les refs diffèrent, même sans nouveau commit. Un checkout seulement en retard
est synchronisé par fast-forward compatible ; les fichiers dirty étrangers et
leur staging restent intacts. Une fois le retard résorbé,
si aucun commit n'est en avance, constater la convergence sans lancer de push.
La clôture d'un lot suit validation du candidat exact, commit attribué, push et
vérification post-fetch de son SHA publié. Un worktree dirty, des commits locaux
bloqués ou une divergence globale ne bloquent pas ce lot indépendant. Le
compte-rendu distingue les lots publiés, modifications dirty préservées,
commits non publiables, dépendances bloquantes et validations manquantes. Les
hooks, contrôles de sécurité, protections et fast-forward restent obligatoires.

Les provenances sont distinctes et doivent être affichées : `WORKTREE_LIVE`
pour le checkout mouvant, `STAGED` pour l'index exact, `COMMITTED_SNAPSHOT`
pour un arbre Git immuable identifié par SHA, et `PUSH_CANDIDATE` pour les refs
réellement transmises au push. Une mesure `WORKTREE_LIVE` est informative si
le checkout évolue et ne constitue jamais une preuve reproductible d'un SHA.
Les exigences de candidat exact pour `FULL`, SonarQube, les releases et le push
restent obligatoires au moment de leur opération ; elles ne bloquent pas les
diagnostics locaux.

Les états `COMMIT_READY`, `PUSH_READY`, `PUBLISHED`, `INTEGRATION_VALIDATED`,
`RELEASE_READY` et `COMPLETED` ont des préconditions distinctes définies en
R03. Les scopes ci-dessus décrivent la provenance d'une preuve, pas l'état de
livraison. `PUBLISHED` exige un push conforme; un bypass est recevable uniquement
pour l'update explicitement autorisé par le ruleset à l'identité courante, puis
un fetch qui prouve le SHA de la candidate effectivement poussée ; il ne signifie
ni convergence globale, intégration runtime, release, ni réception finale. Un statut `BLOCKED` contient le
contrôle exécuté, son résultat, sa cause, le périmètre et l'action requise
(R05). Une exigence impossible à mesurer est `NOT_RUN` ou `BLOCKED`, jamais
`PASS`.

Le hook pre-commit contrôle rapidement le diff `STAGED` attribué (intégrité,
sécurité, syntaxe, gouvernance et historique des migrations). Les contrôles
comportementaux ciblés et validations longues pré-commit sont exécutés sur le
candidat immuable construit depuis un index isolé. Si ces contrôles passent,
commiter exactement son arbre. Tout contrôle canonique exigeant le SHA commité
reste obligatoire avant le push ; après sa réussite, pousser et vérifier
immédiatement le lot. Un commit conforme ne reste pas local en attente d'une
campagne globale. Un échec obligatoire est diagnostiqué et corrigé avant
commit ; seules les modifications touchées par un défaut obligatoire démontré
et non résolu restent dirty, hors staging. Avant une clôture partielle,
inventorier les changements restants, démontrer leurs dépendances bloquantes et
publier chaque sous-ensemble indépendant conforme. Un chantier global
incomplet, l'absence V8, un worktree dirty, une divergence globale ou une
attribution historique inconnue ne bloque pas un lot conforme. Un rapport final
justifie factuellement tout lot conforme sans commit/push tenté. Jusqu'à nouvel
ordre, les mesures V8 restent informatives pour
tous les lots : leur absence, invalidité ou niveau sous cible ne bloque ni
commit ni publication. Les invariants critiques restent obligatoires.

La preuve de lot inclut le parent et l'arbre Git du candidat, empreintes des
sources et tests exécutés, arbre des dépendances, configuration, politique,
rapport V8 et dénominateurs par fichier. Une dépendance, source, test,
configuration ou politique différente invalide toute preuve dont l'identité
est affectée. Au pre-push, l'attribution, la sécurité et l'intégrité sont
vérifiées séparément pour chaque commit de `PUSH_CANDIDATE`. Jusqu'à nouvel
ordre, les rapports V8 éventuellement produits sur le candidat final exact
restent informatifs ; une preuve absente ou invalide ne bloque pas la
publication. Les preuves comportementales, sécurité et intégrité restent
distinctes et obligatoires selon le contrat.
Ces preuves autorisent uniquement la publication : elles ne valent pas
couverture globale, `INTEGRATION_VALIDATED` ni `RELEASE_READY`. FULL conserve
ses contrôles globaux ; DEPLOY et RELEASE exigent les contrôles correspondant
à leurs profils et à la cible, tandis que la mesure V8 reste informative
pendant la suspension. Un échec global
préexistant hors périmètre ne bloque une publication incrémentale que si la base
est vérifiée et l'indépendance du défaut démontrée ; toute régression nouvelle,
dépendance affectée non validée ou preuve ciblée manquante bloque.

### Cycle de validation et publication indépendante

Construire un index isolé et un candidat immuable par sous-ensemble cohérent.
Exécuter sur cet arbre les contrôles rapides bloquants et toutes les validations
longues pré-commit obligatoires. Tout gate qui requiert le SHA commité reste
exécuté sur ce commit exact et doit réussir avant le push. Si un contrôle échoue, diagnostiquer et
corriger le lot ; si un défaut obligatoire demeure démontré et non résolu,
laisser uniquement les changements concernés dirty, hors staging/candidat.
Les changements étrangers staged, unstaged et untracked sont préservés. Après
réussite, commiter exactement le candidat puis pousser immédiatement chaque lot
indépendant et vérifier son SHA distant.
Pour un historique déjà commité, publier le préfixe validé ; le premier préfixe
en échec bloque seulement ses descendants. Ne pas réécrire l'historique ; une
correction ultérieure doit préserver tout son contenu. La convergence globale
de `HEAD` et `origin/main` et un worktree propre ne conditionnent pas la clôture
d'un lot publié. La suspension V8 ne suspend aucun contrôle comportemental,
sécurité, intégrité, AuthZ ou d'intégration obligatoire.
Avant toute clôture partielle, inventorier les changements restants, démontrer
leurs dépendances bloquantes et publier tous les sous-ensembles indépendants
conformes. L'absence V8, l'absence de convergence globale, un worktree dirty ou
une attribution historique inconnue ne bloque pas. Un rapport final ne peut
laisser un changement conforme non commité ou non poussé sans tentative de
publication et justification factuelle.

### Réduire les relances sans réduire la preuve

Avant toute correction, lire le résultat complet de la campagne, ses diagnostics
compacts et les entrées pertinentes du registre anti-relance. Regrouper les
assertions apparentées, inspecter leurs fixtures, callers et contrats, puis
exécuter le plus petit test discriminant. Une campagne inchangée n'est pas
relancée sans nouvelle hypothèse et indice; après deux échecs de même signature,
respecter strictement le protocole de `AGENTS.md` et `scripts/AGENTS.md`.
Pour PostgreSQL, inclure dans la revue préalable les contraintes, triggers,
grants/RLS, setup des rôles et données persistées. Distinguer une fixture
invalide, une assertion métier fausse, un refus AuthZ attendu ou inattendu et
une régression SQL avant toute relance.

Planifier une campagne sensible à partir de toutes les preuves requises avant
son lancement. Une campagne SQL `DEVELOPMENT` peut sélectionner ensemble les
cibles indépendantes. Le préflight lié accepte plusieurs artefacts authentifiés
avec un argument `--evidence=<chemin>` répété ; chaque provenance, stage,
statut et empreinte est vérifié séparément, et seules les entrées exactes
concordantes couvrent l'obligation. Il expose l'ensemble des entrées manquantes
à la fois. `SKIPPED`, `NOT_RUN`, artefact invalide ou digest divergent ne sont
jamais assimilés à `PASS`.

Mesurer le cycle entier avec les reporters existants et distinguer la durée
murale du temps des cas, du démarrage, des installations, des attentes et du
travail parallèle. Comparer uniquement des candidats et protocoles équivalents ;
les objectifs de durée et le budget FAST sont gouvernés par R09 dans
`AGENTS.md`. Une preuve locale rapide guide l'itération mais ne remplace jamais
le gate final obligatoire sur le candidat immuable.

### Itération diagnostique après un échec

Lire d'abord le diagnostic compact et grouper par signature. Suivre le premier
signal causal observable : corriger ou établir le setup, le runner, la
disponibilité DB ou l'authentification avant d'interpréter une cascade
d'assertions métier. Reproduire d'abord un seul scénario pertinent avec ses
dépendances obligatoires, en s'appuyant sur `select-e2e-sql-plan.mjs`, le
catalogue de projets Playwright et les runners SQL/validation ciblée existants.
Après réussite, élargir aux consommateurs liés puis aux campagnes obligatoires.

Les reporters Playwright compact et Supabase SQL inscrivent les échecs locaux
dans `artifacts/validation/investigation-state.json` (fichier ignoré, local,
borné aux 200 dernières tentatives). L'entrée garde SHA/arbre/scope candidat,
signature SHA-256, empreintes des fichiers pertinents, hypothèses, corrections,
résultats et prochaine action. Pour un échec CI distant, l'agent peut créer la
même entrée ainsi :

```bash
node scripts/ci/validation-investigation-state.mjs record-failure --signature-id=<id-du-diagnostic> --candidate-sha=<sha> --files=<chemin-test,chemin-runtime> --phase=<phase> --scenario=<scénario> --file=<fichier> --assertion=<assertion> --category=<catégorie>
```

Avant de relancer, vérifier l'état de la signature et des entrées pertinentes :

```bash
node scripts/ci/validation-investigation-state.mjs retry-check --signature-id=<id-du-diagnostic> --files=<chemin-test,chemin-runtime>
```

Après deux échecs de même signature, le contrôle retourne
`DIAGNOSIS_REQUIRED` et le code 2. Une relance exige alors une hypothèse
causale différente des précédentes et un indice observé, passés avec
`--hypothesis=<cause> --evidence=<indice>` ; joindre aussi `--correction`,
`--result` et `--next-action` lorsque ces éléments sont établis. Le contrôle
note la décision mais n'exécute aucune commande de test. Un changement de
fichier pertinent est mesuré, sans dispenser de l'hypothèse nouvelle après
deux échecs. Une preuve déjà produite n'est réutilisable que par son gate
canonique après vérification de son identité complète. Cette règle évite les
passes répétées de diagnostique, mais ne supprime ni n'écourte une campagne
finale requise sur le candidat exact. La politique V8 actuelle et tous les
contrats, assertions, codes de sortie et protections restent inchangés.

### Comparer un contrôle en échec à la base

Avant de qualifier un échec de préexistant, fetcher `origin/main`, geler le SHA
de base et le SHA candidat, puis exécuter le **même contrôle** sur les deux
arbres immuables avec leurs codes de sortie et findings. Vérifier l'ancestry du
commit ou du fichier allégué ; un auteur, un nom de branche ou un ancien
compte rendu ne prouve pas qu'un changement est local ou distant. L'échec est
indépendant uniquement si la même violation existe sur la base, n'est ni
introduite ni aggravée par les commits candidats, et si les chemins et
consommateurs montrent qu'elle ne dépend pas du lot. Conserver les deux
commandes, SHA, résultats et owner dans le diagnostic compact.

Cette qualification ne neutralise pas un hook obligatoire : si le contrôle
canonique s'exécute sur la candidate et renvoie toujours un code non nul,
`PUSH_READY` n'est pas atteint. Vérifier si le publisher possède explicitement
un traitement de baseline pour ce contrôle ; en son absence, ne pas pousser
pour « confirmer » l'échec ni contourner le hook. Coordonner avec l'owner du
contrôle pour corriger la base ou attendre une procédure canonique qui
conserve le même niveau de protection.

Lorsque `COVERAGE_ENFORCEMENT_SUSPENDED` est basculé à `false`, la voie de
publication ciblée applique l'incrémentalité Web : première mesure de tous les
fichiers runtime instrumentables du lot, conservation des fichiers conformes ou
tolérés, puis nouvelles mesures limitées aux déficits. Le rapport composite
garde les dénominateurs et la provenance par fichier. Les lots de moins de 100
lignes ajoutées et supprimées cumulées peuvent être `EXEMPT_SMALL_DIFF` sans
être qualifiés de PASS V8 ; fichiers critiques, générés, lockfiles et binaires
restent mesurés. À 100 lignes ou plus, V8 est obligatoire. Cette règle ne
s'applique pas pendant la suspension actuellement active et ne remplace jamais
les campagnes globales `FULL`/`RELEASE`.

## Coordination des campagnes lourdes

Dans un `DYNAMIC_CANDIDATE`, `run-dynamic-candidate-check.mjs` résout les alias `npm run` depuis les scripts réels de `package.json`, puis acquiert une seule fois `validation-campaign-lock.mjs` autour de l'exécution. Sont sérialisés les tests Playwright complets, compatibilité, pilote visuel, navigation et persistants, ainsi que `checks:full` et ses alias. `test:e2e:list` reste une simple découverte et peut s'exécuter en parallèle. Le verrou de campagne n'est pas le verrou d'évidence `FULL`; les chemins qui n'entrent pas par ce runner ne doivent pas tenter une acquisition imbriquée. Les contrôles légers (lint, nommage et découverte Playwright) restent parallèles. La suite `validation-campaign-lock.test.mjs` protège la classification des commandes canoniques et la séparation avec les contrôles légers.

## Niveau de preuve et contrats exécutés

Toujours distinguer :

```text
présence textuelle
≠ structure statique
≠ comportement exécuté
≠ propriété métier ou d'intégration démontrée
```

Chaque campagne choisit ses validations selon les risques réels (et non selon
leur facilité ou rapidité), exécute les chemins de production concernés,
contrôle la fidélité des fixtures, assertions, scénarios négatifs et résultats
persistants (y compris l'absence d'effets interdits), et distingue explicitement
les preuves exécutées, réussies, manquantes et encore en cours. Les tests
mockés et le `typecheck` ne remplacent jamais les preuves PostgreSQL, RLS,
transactions, triggers ou concurrence lorsque le risque l'exige.

Un test qui lit une migration SQL et vérifie des chaînes, des noms ou des
regex est un `STATIC_CONTRACT`. Il peut protéger la présence de RLS, grants,
revokes, fonctions, `search_path` ou clauses obligatoires, mais ne prouve pas
l'idempotence, l'atomicité, les contraintes à l'exécution, les effets de
triggers, les interactions RLS, la concurrence ou le résultat d'une RPC.

Les niveaux de preuve sont distincts et ne doivent pas être interchangeables :

- `STATIC_CONTRACT` vérifie la source, la structure ou la configuration sans
  exécuter la frontière concernée ;
- `EXECUTED_BEHAVIOR` exécute le code applicatif et observe son comportement
  dans le harness correspondant ;
- `INTEGRATION_PROOF` exécute réellement une frontière externe ou persistante
  (par exemple PostgreSQL, Supabase, Storage ou HTTP) et en observe le résultat.

Un `EXECUTED_DB_CONTRACT` est une forme spécialisée d'`INTEGRATION_PROOF`.
Ainsi, `STATIC_CONTRACT` ≠ `EXECUTED_BEHAVIOR` ≠ `INTEGRATION_PROOF`.

## Développement test-first, BDD et contrats

### Consentement dans les harness navigateur locaux

Les projets Playwright et scripts de capture locaux partagent
`e2e/browser-validation-consent.mjs`. Avant toute première navigation sur
`localhost` ou `127.0.0.1`, le contexte reçoit le contrat applicatif réel
`cleanmymap_cookie_consent` (`choice: rejected`, `timestamp: Date.now()`,
`analytics: false`, `ageBand: unknown`) ainsi que les cookies synchronisés
`cleanmymap_analytics_consent=0` et `cleanmymap_age_band=unknown`. Le helper
refuse de produire cet état pour une origine distante ou des URL avec
identifiants. Les scénarios de première visite et de consentement explicite
doivent appeler `startWithoutCookieConsent(page)` avant leur premier `goto`
afin d'effacer cookies et décision locale. Ne pas masquer la bannière par CSS
ni remplacer les tests de choix utilisateur par l'état préenregistré.

Les validations interactives locales utilisent aussi un contexte Playwright
neuf avec `createRejectedCookieConsentStorageState(baseURL)` avant
`newPage()`/navigation. Les captures automatisées réutilisent le même helper ;
les environnements distants ne reçoivent aucun état synthétique.

Pour une correction reproductible et toute évolution critique des calculs
scientifiques, de la gamification, de l'AuthZ, des quotas, des transitions
d'état, de la persistance ou des contrats API Web/mobile, partir du contrat
métier canonique et écrire les résultats attendus avant l'implémentation. Le
scénario décrit l'acteur, l'état et les entrées utiles, l'action, le résultat
observable et les effets qui doivent rester absents. La formulation BDD
« Étant donné / Quand / Alors » est une aide de lecture ; elle n'impose aucun
outil ni langage de test supplémentaire.

Appliquer RED/GREEN/REFACTOR lorsque le comportement est absent ou incorrect :

1. **RED** — ajouter le test comportemental ou de contrat qui reproduit le
   défaut et vérifier qu'il échoue pour l'assertion métier attendue. Un échec
   de setup, de réseau ou de harness ne démontre pas le défaut.
2. **GREEN** — corriger le comportement avec le changement minimal qui fait
   passer le scénario et ses régressions pertinentes.
3. **REFACTOR** — simplifier dans le même périmètre en conservant les tests
   verts et le contrat inchangé.

Ne pas fabriquer un échec RED pour un invariant déjà correctement implémenté.
Pour une évolution, figer d'abord le contrat et les scénarios d'acceptation,
puis ajouter les preuves avant la modification de comportement ; le test peut
passer dès le départ si l'invariant existe déjà. Les changements purement
visuels, éditoriaux ou documentaires ne requièrent pas un cycle TDD strict.

Le BDD et le Contract Testing restent proportionnés au risque. Couvrir les
consommateurs et producteurs concernés avec les harness existants : Vitest
pour comportement applicatif et contrats Web, Playwright pour le parcours
navigateur lorsque l'interaction réelle compte, et harness PostgreSQL/pgTAP ou
multi-sessions existants pour persistance, RLS, transactions et concurrence.
Pour une API Web/mobile, vérifier les formes de requête/réponse, erreurs,
permissions et compatibilité des consommateurs affectés ; un type partagé ou
un test mocké ne prouve pas à lui seul le contrat HTTP ou SQL exécuté.

Sélectionner selon le risque les cas nominaux, refus, limites, valeurs absentes
ou nulles, rôles et scopes, permissions, concurrence, reprise/idempotence et
compatibilité. Ne pas imposer toute la matrice à chaque changement ni ajouter
de tests artificiels. Une preuve statique peut protéger la structure, mais ne
remplace pas le test comportemental ou d'intégration requis. Jusqu'à nouvel
ordre, V8 reste informatif pour tous les lots ; le TDD et les tests
comportementaux requis restent indépendants de cette suspension.

Un `EXECUTED_DB_CONTRACT` exécute réellement le contrat dans l'environnement
de validation supporté et doit être nommé comme tel dans le compte rendu. Si
cette exécution n'est pas disponible dans le lot, rapporter
`DB_SEMANTICS_NOT_EXECUTED`; ne jamais présenter le test statique comme une
preuve équivalente.

Pour un lot touchant un invariant transactionnel ou RLS, la preuve est planifiée
**avant le premier prompt** : scénarios positifs et négatifs, permissions,
reprise, conflits et concurrence pertinents. Préférer l'environnement PostgreSQL
éphémère déjà autorisé par les workflows du dépôt lorsqu'il peut réellement
exécuter ces scénarios, en vérifiant ses déclencheurs et secrets requis.
La présence d'un workflow, sa configuration ou un `db push --dry-run` ne prouve
pas l'exécution de ces scénarios sur le SHA candidat. En cas d'indisponibilité,
conserver `DB_SEMANTICS_NOT_EXECUTED` et traiter explicitement la limite de
preuve dans la décision de clôture, sans déployer ni appliquer une migration
distante implicitement.

### Validation syntaxique SQL avant Git

Les fichiers SQL modifiés sous `apps/web/supabase/migrations/`,
`apps/web/supabase/tests/` et `e2e/` passent le contrôle déterministe :

```bash
node scripts/ci/validate-sql-syntax.mjs --staged
node scripts/ci/validate-sql-syntax.mjs --ref=<sha> --changed-file=<path.sql>
```

Le contrôle utilise `pg-query-emscripten` (port WASM de `libpg_query`) pour
parser les instructions multiples, les dollar-quotes, les CTE et les
définitions de fonctions PostgreSQL. Il rapporte le fichier, la ligne, la
colonne et l'erreur du parseur. Il inspecte en plus l'AST pour refuser un CTE
modificateur (`INSERT`, `UPDATE`, `DELETE` ou `MERGE`) imbriqué dans une
expression ou une sous-requête : PostgreSQL n'autorise ce CTE qu'au niveau de
l'instruction top-level. Les commandes méta `psql` (`\\copy`, `\\i`, etc.) ne
font pas partie du langage SQL et sont hors de ce contrôle ; les corps
PL/pgSQL dollar-quotés sont validés comme syntaxe de leur instruction
`CREATE FUNCTION`, tandis que leur sémantique et leur exécution restent une
preuve PostgreSQL.

Le pre-commit lit uniquement l'index staged et sélectionne les contrôles selon
les fichiers stagés (tout en conservant systématiquement sentinelles canoniques,
audit des secrets et `git diff --cached --check`). Le pre-push et la CI lisent
l'arbre du SHA candidat et seulement les fichiers SQL modifiés dans sa plage.
Un résultat `PASS` est donc un `STATIC_CONTRACT` de syntaxe/structure, pas un
`EXECUTED_DB_CONTRACT`. La lane PostgreSQL éphémère permet le replay complet
pour un `FULL` explicite et les preuves ciblées des changements sensibles ; un
replay complet n'est pas une condition systématique d'une migration ordinaire.

La preuve PostgreSQL des contrats SQL existants est produite par la lane
Supabase éphémère hébergée `.github/workflows/supabase-sql-proof.yml`, après
rejeu des migrations canoniques et du seed (indépendamment de `.github/workflows/e2e-supabase.yml`
et du backup/restore). Le runner
`scripts/ci/run-supabase-sql-proof.mjs` inventorie et trace séparément les
fichiers pgTAP, les scripts SQL contractuels et les scénarios multi-sessions
existants. Il exige un plan pgTAP complet ou un marqueur de fin contractuel ;
un fichier présent, une commande interrompue ou une sortie incomplète ne
produit jamais `INTEGRATION_PROOF`. Pour les preuves nécessaires à une
application sensible, la validité repose sur les empreintes exactes (SHA-256)
des migrations, tests, dépendances et contrats SQL pertinents : un commit
indépendant sur `main` n'invalide pas une preuve dont toutes les entrées
restent identiques. Les migrations ordinaires compatibles appliquées par la
CLI Supabase liée ne sont pas bloquées par le succès préalable d'un replay
intégral. Le préflight classe les migrations `ORDINARY`, `SENSITIVE` ou
`REVIEW_REQUIRED` à partir des statements SQL exécutables et des effets établis,
non d'une simple présence lexicale dans les commentaires. Le sélecteur CI
réutilise ces classes et le catalogue SQL : une migration ordinaire ne lance
pas le replay, une migration sensible sélectionne ses preuves pertinentes et
une classe indécidable conserve un plan conservateur. Un `FULL` SQL est lancé
uniquement sur demande explicite.

En cas d'échec, l'artefact public conserve le chemin de la suite, sa catégorie,
la phase `PROOF_PHASE` (ou `PERSONAL_AI_PHASE`) et le SQLSTATE observé. Pour
pgTAP, seuls les numéros des assertions `not ok` sont conservés dans
`failedAssertions` ; les libellés TAP ne sont pas publiés. Un test peut aussi fournir un
nom de contrainte `PROOF_CONSTRAINT`, un code d'erreur allowlisté
`PROOF_ERROR_CODE` ou le nom de routine `PROOF_ROUTINE` pour isoler une
violation. Le runner ne conserve que ces champs structurés et des extraits
assainis, sans les sorties SQL brutes ni la stack trace.

Pour pgTAP, le runner accepte deux formats réellement produits par la commande
`supabase test db` : le flux TAP détaillé lorsqu'il est disponible, et le
résumé `pg_prove` (`Files=1`, `Tests=N`, `Result: PASS`) pour un fichier unique.
Dans les deux cas, `N` doit correspondre au `plan(N)` du SQL source. Le rapport
conserve `verificationMode` (`tap-detailed` ou `pg-prove-summary`) et ne
fabrique jamais de lignes `ok` à partir d'un résumé. Un résultat absent,
contradictoire, incomplet, échoué ou multi-fichiers reste un échec de preuve.

Le runner bloque toute preuve SQL destructive tant que les deux marqueurs
d'autorisation explicite de l'environnement éphémère ne sont pas présents :
`CMM_SUPABASE_TEST_ENVIRONMENT=ephemeral` et
`CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION=I_UNDERSTAND_EPHEMERAL_ONLY`.
Lorsqu'une URL est fournie, elle doit être locale (`localhost` ou `127.0.0.1`).
Une URL Supabase liée ou de production, même accompagnée d'identifiants
disponibles, est refusée ; un test local de calcul ou de conversion doit rester
unitaire, mocké ou fixture et ne devient pas une écriture métier réelle.

Le rapport porte le SHA exact du checkout CI et distingue
`INTEGRATION_PROOF` (exécution PostgreSQL observée), `NOT_RUN` (preuve non
atteinte ou volontairement non déclenchée) et `DB_SEMANTICS_NOT_EXECUTED`
(protocole absent ou environnement incapable d'exécuter la sémantique DB).
Une nouvelle extension `.sql` non enregistrée fait échouer le runner plutôt
que de devenir silencieusement une preuve. Les contrats non pgTAP ne sont pas
convertis en pgTAP : chacun conserve son protocole, et les scénarios de
concurrence restent exécutés par leurs scripts multi-sessions existants.
Le même artefact consigne aussi les étapes `bootstrap`, `dbReset`, `migrations`,
`seed`, `schemaSeedValidation` et `sqlProofRunner` avec les statuts `PASS`, `FAIL`, `NOT_RUN` ou
`INCONCLUSIVE`. L'absence d'une étape réussie invalide cette attestation
éphémère pour les migrations sensibles qui en dépendent, même si les
enregistrements pgTAP ou SQL restants paraissent valides. Les sorties CLI
complètes restent dans des journaux privés bornés ; seuls une catégorie, un
SQLSTATE observé et une provenance démontrée peuvent être publiés. Un numéro
de plan/assertion TAP n'est jamais traité comme une ligne SQL. Le runbook de
convergence décrit la procédure CLI liée et les diagnostics par étape.

## Gouvernance des preuves pour les changements sensibles

Avant toute modification substantielle ou sensible, le lot doit identifier
les contrats métier et techniques effectivement touchés, distinguer les
exigences issues des sources canoniques des comportements seulement déduits
du code, puis prévoir des scénarios positifs, négatifs et de limite adaptés à
ces contrats. Un test structurel, mocké ou textuel peut protéger une
propriété de source ; il ne devient pas une preuve d'AuthZ, de RLS, de
transaction, de concurrence ou de service externe exécuté.

Le résultat doit séparer explicitement :

- l'absence de preuve (`HOOK_NOT_AVAILABLE`, `NOT_RUN`, `NOT_MEASURED` ou un `BLOCKED_*` explicite) ;
- l'échec d'une preuve (`FAIL`) ;
- le comportement effectivement validé (`PASS` avec sa provenance).

Un contrôle absent ou indisponible (`HOOK_NOT_AVAILABLE`, `NOT_RUN`,
`NOT_MEASURED`) n'est jamais assimilé à un `PASS`. En particulier, pour une
contribution documentaire ou un candidat d'intégration (`CANDIDATE`) publié par
ChatGPT en mode `DIRECT_GITHUB_PUBLICATION` via les API GitHub (`CHATGPT.md`),
l'indisponibilité technique des hooks Git locaux est déclarée
`HOOK_NOT_AVAILABLE` et compensée par les contrôles équivalents accessibles
(secrets, intégrité, changements concurrents, fast-forward et relecture du SHA
publié) ainsi que les validations CI pertinentes. Les contributions effectuées
depuis le checkout local conservent les hooks locaux obligatoires, et tout code
runtime ou migration conserve ses exigences complètes de validation.

Une preuve d'un autre SHA, une validation périmée ou une erreur qualifiée
`PREEXISTING_PARALLEL_FAILURE` reste visible et ne peut jamais produire un
`PASS` de livraison. Une collision ou une dérive du candidat invalide son
attestation sans relancer la campagne. Les exigences et tests canoniques ne doivent pas être
réécrits pour ratifier implicitement l'implémentation candidate ; une
évolution légitime du contrat doit être documentée et accompagnée de la
preuve correspondante dans son owner canonique.

Pour les macro-lots de couverture couvrant plusieurs propriétaires, la matrice
d'acceptation, la mesure comparable et la porte de clôture obligatoires sont
définies dans [`testing-quality-coverage.md`](./testing-quality-coverage.md).
Un test ciblé passé ou un commit publié ne suffit pas à déclarer le macro-lot
terminé si un objectif important de cette matrice reste sans preuve.

## Seuils et qualité des assertions

### Mesure de couverture runtime informative pendant la suspension

Les rapports V8 éventuellement produits pour les fichiers runtime instrumentables
restent informatifs jusqu'à nouvel ordre. Leur absence, invalidité ou résultat
sous les seuils ne bloque pas commit, publication, FULL ou RELEASE. Les cibles
nominales restent les objectifs qualité et la tolérance maximale de 5 points
n'est pas modifiée. Cette suspension ne dispense pas des tests comportementaux
d'invariants critiques de sécurité, d'autorisation, d'intégrité des données et
de persistance. Les seuils de risque sont définis dans
[`testing-quality-coverage.md`](./testing-quality-coverage.md). Le périmètre est
dérivé du diff Git exact base→candidat par `coverage-publication.mjs` quand une
observation ciblée est exécutée. Un résultat global moyen ne masque pas un
fichier observé sous cible dans le rapport. Les preuves PostgreSQL/RLS,
concurrence et E2E restent indépendantes de V8.

Pour choisir un lot de tests, consulter le catalogue fonctionnel généré depuis
les rapports d'audit et le graphe architectural existants :
`npm run report:quality-index -- --zones --index=<index.json> --json` ne lance
ni Vitest ni V8. Filtrer avec `--runtime`, `--domain`, `--subdomain` ou
`--zone`. Une mesure Web volontaire exige `--measure --base-ref=<SHA>` et une
zone unique ; elle vérifie l'index et le worktree exacts, puis mesure seulement
les fichiers runtime et les tests consommateurs liés. Elle atteste
`coverage-final.json` sans appeler le gate ni lever la suspension. Un chantier
d'amélioration des tests suit la boucle : zone cohérente → contrats et
déficits → scénarios métier manquants → tests comportementaux → mesure ciblée
→ comparaison avant/après → publication du lot attribué. Ne pas grouper des
fichiers sans responsabilité commune pour augmenter un taux agrégé. Les
compteurs sont agrégés depuis les numérateurs et dénominateurs ; les éléments
non couverts gardent leurs localisations Istanbul lorsque leur hash est
attesté. Voir [`testing-quality-coverage.md`](./testing-quality-coverage.md).

### Reprise autonome des rejets et des commits locaux en attente

Application opérationnelle de R05, R06, R07, R08, R09 et R12 :

1. Au démarrage, fetcher main et relever HEAD, divergence, index et fichiers
   étrangers. Si des commits locaux sont en avance, vérifier l'inventaire Git
   produit automatiquement pour chaque SHA (auteur, parents, tree et chemins).
   Le candidat de publication est le tip final,
   pas le premier commit en attente ; le périmètre inclut l'union des chemins
   de la plage selon le moteur canonique. Un ancien rapport FAIL n'est pas une
   preuve d'échec du nouveau tip.
2. Si un rejet est connu, lire d'abord le diagnostic du SHA/base exact, les
   compteurs et seuils par fichier, la provenance et les tests exécutés.
   Séparer erreur d'exécution, preuve absente, déficit mesuré et erreur du
   garde. Examiner les lignes/fonctions/branches non exercées et les
   consommateurs pertinents ; si aucun rapport exploitable n'existe, produire
   la mesure ciblée canonique. Les rapports d'un SHA antérieur orientent le
   diagnostic seulement.
3. Déclarer la reprise bornée des tests manquants des commits locaux
   concernés selon R08, sans écraser les modifications des writers actifs.
   Ajouter les cas utiles (positif, négatif, limites, erreurs, permissions,
   transitions ou concurrence selon le contrat). Corriger le runtime
   seulement si un défaut du contrat est démontré et attribué. Ne pas
   modifier les tests pour ratifier une régression.
4. Pendant les corrections, utiliser Vitest sur les suites réellement
   affectées, éventuellement avec V8 sur les sources déficitaires, pour
   obtenir un retour rapide. Ces exécutions WORKTREE sont des diagnostics,
   jamais des preuves de publication. Regrouper les ajouts cohérents ; ne
   relancer que si une correction ou un changement d'entrée peut modifier le
   résultat. Éviter toute suite globale ou installation non nécessaire.
5. Relire et commiter uniquement les chemins attribués, avec les hooks normaux.
   Recalculer le candidat et exécuter les tests comportementaux affectés dans
   l'arbre exact. Le runner ciblé
   `scripts/ci/run-targeted-web-coverage.mjs --base-ref=<SHA complet>` sélectionne
   les suites à partir du candidat ; jusqu'à nouvel ordre il n'active pas V8.
6. Corriger les échecs de tests comportementaux ou d'autres contrôles toujours
   obligatoires selon R05/R09. L'absence, l'invalidité ou le niveau d'une preuve
   V8 ne demande aucune itération ni ne bloque la publication pendant la
   suspension. Si une observation est produite, rattacher son origine au SHA
   exact et éviter de réutiliser des données périmées comme résultat mesuré.
7. Publier normalement après validation du candidat exact et des contrôles
   obligatoires ; l'attribution inconnue ou incomplète reste informative.
   Puis fetcher et vérifier 0/0. Une reprise réellement impossible applique
   R05 : obstacle externe démontré, chemins/owners concernés, solutions
   autorisées tentées et action externe nécessaire. Préserver les autres
   writers, sans amend/rebase/reset/force-push ni bypass de hook.

Le coût de cette boucle doit être observable : temps de matérialisation,
sélection, exécution Vitest/V8, génération et vérification de preuve,
nombre de tests/fichiers exécutés et temps total. Un déficit de couverture
ne se résout pas par diminution des seuils, exclusion, modification des
dénominateurs, suppression de tests ou faux PASS. Les diagnostics de
publication sont destinés aux agents : privilégier une sortie structurée
compacte dérivée des évaluateurs existants, plutôt qu'un rapport HTML ou
une lecture exhaustive des logs à chaque itération.

Un test doit protéger un invariant identifiable et non reproduire la structure
actuelle de l'implémentation. Rechercher l'élément par son ID, sa clé ou son
prédicat métier ; `items[0]` ou `items[1]` n'est acceptable que lorsque l'ordre
fait partie du contrat testé.

Pour une règle à seuil, couvrir lorsque pertinent : juste sous le seuil,
exactement au seuil, juste au-dessus, absence ou valeur nulle, et interaction
avec le niveau de seuil supérieur. Une assertion doit nommer ou vérifier la
frontière qu'elle protège ; ajouter un second test avec les mêmes entrées et
les mêmes assertions n'est pas une nouvelle preuve. Il doit couvrir une autre
frontière, un autre contrat public ou être consolidé.

## Artefacts de validation

### Pilote de régression visuelle Playwright

Le pilote ciblé se lance avec `npm run test:e2e:visual-pilot`. Il réutilise le
serveur local et Playwright déjà présents, sans appartenir aux suites E2E
obligatoires. Sa matrice couvre les 11 familles canoniques et les exceptions
retenues, sur les largeurs 390/768/1280/1440/1920, en FR/EN, dans les trois
modes d'affichage et les thèmes disponibles. Les parcours protégés vérifient
l'URL finale, l'absence d'un état de refus et un titre métier propre à la
surface ; les routes Administration et Partenaires exigent aussi le profil
administrateur effectif visible dans l'interface. Ils utilisent exclusivement
le harness Clerk Development officiel et un compte déjà autorisé, sans
élévation de rôle.

Le helper `e2e/clerk-environment.mjs` charge les variables sans les afficher.
Le Playwright config les charge avant de démarrer le serveur ; le global setup
et le teardown réutilisent le même helper. En `DYNAMIC_CANDIDATE`, les fichiers
`.env.local` ignorés ne font pas partie de l'arbre Git : si le candidat ne
contient pas `apps/web/.env.local`, le helper lit celui du checkout canonique
en mémoire après avoir vérifié que `CMM_DYNAMIC_CANDIDATE_ROOT` correspond au
répertoire courant et que le scope est bien `DYNAMIC_CANDIDATE`. Il ne copie
pas le fichier ni ses valeurs dans les artefacts. Une paire Clerk héritée est
utilisée ensemble ; un seul override hérité provoque un refus au lieu d'un
mélange avec le fichier. Les préfixes de clés vérifient le mode Development,
mais seule la réussite du harness jusqu'à une requête authentifiée traitée par
le serveur démontre que les clés publique et secrète fonctionnent ensemble.

Avant de mesurer le contraste WCAG AA, le pilote fait défiler le document et
les zones défilantes imbriquées pour activer les contenus différés. Il mesure
les textes visibles hors viewport, les KPI numériques, les contrôles de
formulaire et leurs placeholders ; les fonds dont le rendu ne peut pas être
composé avec certitude restent explicitement qualifiés comme non mesurables.
Les assertions de rôle/état, navigation clavier, focus, mouvement réduit et
débordement complètent ces mesures et les comparaisons `toHaveScreenshot`.

Le SHA des captures et rapports est dérivé de `git HEAD`, puis vérifié avant
et après chaque scénario. Le pilote rejette toute modification, staged ou
non staged, des sources Web, de son setup/configuration et de ses scripts de
lancement ; les changements de worktree sans rapport à ces chemins ne changent
pas l'identité du runtime. La variable `CMM_I3_CANDIDATE_SHA` ne peut que
provoquer un rejet si elle diverge de `HEAD`. Le serveur dédié est lancé par
Playwright dans un répertoire Next isolé et propre au SHA, avec
`reuseExistingServer: false` et un port strict. Les captures et rapports I3 restent sous
`artifacts/validation/design-system-i3/` et ne sont pas versionnés.

Les seuls snapshots de référence vivent dans `e2e/visual-snapshots/`, séparés
des captures éditoriales de `documentation/`. Le navigateur, la langue, le
fuseau, le facteur d'échelle et le mode mouvement sont fixés ; les captures
attendent les polices. Le serveur reçoit un `NEXT_DIST_DIR` isolé par run sous
`artifacts/validation/playwright-next/<runId>/.run-<id>/next`, évitant le cache
partagé et supprimant le build temporaire après la fermeture du serveur. Le
config fixe `updateSnapshots: "none"` : une
différence ne peut pas réécrire sa référence pendant une exécution normale.
Une référence nouvelle ou changée doit être produite explicitement, examinée
comme une modification d'image et liée à un changement de contrat approuvé.
Ne pas masquer des éléments pour réduire les différences ; ne capturer que les
composants déterministes nécessaires.

Le test « intentional isolated difference » injecte une bordure magenta dans
la page de test, puis vérifie que le matcher refuse la référence existante.
Cette sonde n'altère aucun fichier runtime. Conserver le pilote optionnel tant
que plusieurs exécutions sans changement n'établissent pas une stabilité et un
coût utiles ; ne pas généraliser ses baselines aux pages dynamiques ou aux
gates de publication sur la seule base de son existence.

Mesure initiale du pilote : 30 régions capturées ; deux comparaisons complètes
sans mise à jour ont réussi en environ 60 s et 53 s (13 réussites et la sonde
mobile non répétée à chaque projet). La sonde desktop a bien refusé la bordure
magenta temporaire. Ce coût local inclut le serveur de développement isolé et
ne constitue pas un budget CI ; le pilote reste opt-in en attendant des mesures
répétées sur les environnements de validation visés.

Les sorties locales et les candidates de contrôle ne sont pas des sources
documentaires :

- `artifacts/` contient les sorties générées ou régénérables ;
- `artifacts/validation/prepush-candidate/<sha>/` contient les candidates
  temporaires matérialisées pour la validation dynamique ;
- `artifacts/validation/playwright-next/<runId>/` et
  `artifacts/validation/supabase-inspection/<runId>/` contiennent les sorties
  temporaires isolées par run ;
- les audits durables sont conservés sous `documentation/`, dans le domaine
  concerné, et non dans `artifacts/`.

Ne jamais versionner une preuve dans `artifacts/` par commodité. Vérifier sa
provenance, sa reproductibilité et son emplacement documentaire avant de la
conserver.

`npm run artifacts:inventory` produit un inventaire metadata-only. La commande
`npm run artifacts:clean` est en dry-run et `npm run artifacts:clean --
--apply` supprime les candidates générées dont le marqueur complet, le dépôt,
la famille, la clé, l'owner local et ses enfants concordent, sont absents, non
suivis et inchangés au moment de la suppression. Les builds Next hérités ne
sont admissibles que si leur `tsconfig` généré ou leur structure `.next/dev`
allowlistée prouve le producteur ; le détecteur processus est revalidé sous
verrou juste avant chaque suppression et toute erreur ou incertitude préserve
la cible. Les rapports bruts Playwright et logs ordinaires expirent après 7
jours, les diagnostics compacts après 30 jours. Le reporter Playwright, la
fermeture du serveur isolé, le producteur de logs bornés et le cleaner
déclenchent cette rétention ; les références de preuve, validations actives,
chemins suivis, liens, sauvegardes et exports sont préservés. La rétention des
quality-audits reste gérée par son owner canonique. Le quota cible est ≤2 Go
hors preuves protégées et runs actifs ; au-delà de 5 Go le rapport l'alerte
sans supprimer les preuves essentielles. Le scan récursif n'est pas ajouté
aux hooks.

Les lanceurs Windows locaux sont conservés directement sous `/.bat/`, dossier
ignoré et jamais versionné. Aucun sous-dossier `root-wrappers` ni lanceur `.bat`
à la racine Git n'est autorisé ; les commandes du workspace mobile restent la
référence reproductible.

Pour un nettoyage local ponctuel, utiliser `npm run clean:temp`. La variante
`clean:temp:force` exige que les outils du dépôt soient fermés ; `npm run
dev:clean` combine le nettoyage et le redémarrage du développement.

## Guide modulaire

Les contrats communs et les niveaux de preuve restent dans ce fichier. Les procédures spécialisées sont réparties selon leur responsabilité :

- [Exécution et CI](./testing-execution.md) — installation, modes `DEVELOPMENT`/`FULL`/`DEPLOY`/`RELEASE`, sécurité CI, triage et commandes ciblées ;
- [Qualité et audits](./testing-quality.md) — couverture, croissance, complexité, dead code, mutation, duplication, cycles et Quality Audit ;
- [Surfaces et intégration](./testing-platforms.md) — regression gates, E2E, TypeScript, build, mobile, QA UI, smoke, Clerk et protocole manuel Actions.

Chaque module conserve les contrats spécialisés et doit être lu avec les règles scoped applicables.
