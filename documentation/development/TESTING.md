# Testing Guide

Guide canonique de validation du dépôt CleanMyMap.

## Validation des bornes de ressources

Pour une fonctionnalité nouvelle ou une modification significative concernée par
le [contrat de défaillance bornée](../operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources),
tester les bornes applicables et justifier les dimensions sans objet. Couvrir
selon le risque le cas nominal, les entrées invalides, la limite exacte et son
dépassement, l'annulation, l'épuisement des tentatives et les erreurs permanentes.
Vérifier le nombre d'appels et leur arrêt, la libération des ressources et le
maintien des permissions, de l'idempotence et des données en mode dégradé.
Pour les ressources partagées, exercer la concurrence pertinente dans un
environnement isolé. Utiliser des dépendances simulées pour les pannes locales
et les environnements éphémères pour les contrats réels nécessaires.

Sur Supabase Production, les tests de concurrence sont interdits, même sans
effet destructif. Les tests de saturation, de charge et les tests destructifs
sont également interdits en production. Les contrôles statiques détectent des
motifs explicites et ne prouvent pas à eux seuls le respect des budgets à
l'exécution.

## Développement courant

`DEVELOPMENT` est le mode par défaut. Choisir les contrôles selon le changement
et les risques directs; commencer par les tests ciblés et élargir seulement si
le périmètre, un échec ou une preuve manquante le justifie. Une modification
documentaire n'exige pas de test runtime. Réutiliser toute preuve dont le
candidat, les sources et la configuration n'ont pas changé.

Exemples de commandes ciblées :

```bash
npm run test -w apps/web -- <fichier-ou-motif>
npm run mobile:test -- <fichier-ou-motif>
npm run test:scripts -- <fichier-ou-motif>
```

Pour accélérer les boucles `DEVELOPMENT` sans dupliquer les contrôles :
- `npm run checks:changed:quick` et `npm run checks:staged:quick` valident rapidement la surface modifiée ou
  indexée sans lancer le build complet ni l'intégralité des suites ;
- `npm run discover:related-tests` (sur un graphe d'imports vérifié) et la sélection `DEVELOPMENT` de
  `npm run test:scripts` ne retiennent que les tests liés par imports ou ressources littérales
  (`readFileSync`/JSON), avec repli automatique sur la suite complète si le graphe est incomplet ;
- en cas d'échec SQL éphémère, `run-supabase-sql-proof.mjs` émet un résumé borné et expurgé de tous les échecs
  (`SUPABASE_SQL_FAILURE[...]`) et `validation-investigation-state.mjs` impose une hypothèse causale distincte
  après deux échecs de même signature.

Tout lot conforme est commité et poussé immédiatement sur `main`. Les hooks
bloquent les invariants critiques et les risques directement introduits; les
tests complémentaires et audits non critiques sont exécutés en CI ou consignés
dans leurs registres. Les fichiers dirty étrangers seuls ne bloquent pas un
push indépendant. Publication Git et réception de release sont indépendantes.
`FULL` est réservé à une demande explicite d'audit global.
Lorsqu'un déploiement Production est demandé, suivre
`documentation/operations/runbook-deploiement.md` et réutiliser les preuves CI
du SHA publié; aucun pipeline DEPLOY local ne le conditionne.

### Suspension temporaire des campagnes E2E

La suspension et ses exceptions sont définies par [AGENTS.md](../../AGENTS.md) R03 et
`scripts/ci/e2e-campaign-policy.mjs` . Elle couvre dispatchs, scénarios ciblés et relances. L'autorisation
propriétaire explicite utilise `CMM_E2E_OWNER_AUTHORIZATION` en local. Ne jamais la créer ni contourner la
suspension.

Conserver les échecs observés et le statut `SUSPENDED / NOT_RUN` des campagnes non exécutées. Les preuves
PostgreSQL/RLS, concurrence, sécurité et SPOGOMI indépendantes de Playwright restent applicables. Pour la
réception runtime par fichier et la suspension V8, suivre
[testing-quality-coverage.md](./testing-quality-coverage.md#corrections-runtime-apres-revue-de-commits) .

Les parcours Playwright d'accessibilité utilisent `@axe-core/playwright` avec
les règles axe étiquetées WCAG 2.2 AA et les niveaux A/AA antérieurs. Les
scans s'exécutent après le rendu et les interactions du scénario (navigation,
formulaire et divulgation, dialogue, carte et panneaux, administration
authentifiée). Les violations axe échouent le scénario avec un marqueur reconnu
par le registre navigateur existant; les résultats `incomplete` sont attachés
pour revue humaine. Ces contrôles restent des tests E2E et sont donc
`SUSPENDED / NOT_RUN` pendant la fenêtre en vigueur, sans autorisation explicite
du propriétaire. Axe ne couvre pas tous les critères et ne démontre jamais à
lui seul une conformité WCAG globale.

Les statuts et la réutilisation des preuves suivent [AGENTS.md](../../AGENTS.md) R03 et
[validation-execution-guardrails.md](./validation-execution-guardrails.md) . Un échec pertinent exige un
diagnostic avant relance. Les preuves complémentaires indisponibles ne bloquent pas à elles seules la
publication.

### Publisher Git et intégrité des candidats

Toute modification du publisher, des hooks ou de l'attestation Git doit être
validée avec des dépôts Git temporaires minimaux, sans copier le dépôt complet
CleanMyMap. Les tests couvrent les intentions absentes ou altérées, les parents
et arbres obsolètes, les changements staged/unstaged étrangers, et les chemins
de fichiers binaires, créations, suppressions et renommages (source et
destination). Une correspondance de blob historique est un signal à examiner,
pas une preuve automatique de régression. Vérifier également qu'un candidat
non conforme est refusé avant toute mise à jour distante.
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

### Fidélité des tests unitaires et de composants

Exercer le vrai point d'entrée de production : invoquer une CLI avec son
`argv` réel ou appeler directement un handler HTTP dans son harness. Avec des
mocks, vérifier les effets réellement transmis (payload, paramètres RPC,
en-têtes, corps, destination de téléchargement ou `href`) et les refus sans
effet. Ne pas remplacer un script par une copie partielle écrite à la main
dans une fixture. Si un test est ignoré sous Windows à cause d'une dépendance
POSIX, qualifier explicitement ce skip et conserver une validation équivalente
portable quand elle existe.

Pendant la suspension E2E, les tests de composants restent exécutables et
doivent conserver des assertions d'accessibilité pertinentes : rôle et nom
accessible, états ARIA, clavier, focus et annonces live selon le comportement
testé. Lorsqu'une mutation de code peut démontrer la force d'une assertion,
utiliser le test de mutation ciblé existant et noter son résultat séparément
du passage nominal.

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

### Parcours protégés et mesures de routes Web

Les tests unitaires, de composants et d'API peuvent prouver les contrats locaux
d'AuthZ, de brouillon, de géolocalisation, de fichier ou de partage qu'ils
exécutent. Ils ne prouvent pas à eux seuls une session Clerk Development, un
rôle réellement provisionné, une permission navigateur accordée/refusée, ni
une mutation persistée. Toute preuve de session réelle doit utiliser le
harness Clerk Development officiel et un compte déjà autorisé ; toute preuve
de mutation PostgreSQL doit rester dans la lane Supabase éphémère. Le statut
`NOT_RUN` ou `SUSPENDED` de ces preuves ne peut pas être remplacé par le résultat
d'un test unitaire ou par une sélection de projet navigateur.

Le runner local `scripts/performance/measure-browser-routes.mjs` mesure les
routes `/`, `/actions/map`, `/actions/new` et `/reports`, les trois modes
d'affichage, et les moteurs explicitement sélectionnés. Il exige un candidat
`DYNAMIC_CANDIDATE` attesté, un build `next-start-candidate-build` dont les
assets servis correspondent au build, un viewport desktop fixe de 1440 × 900
et au moins cinq répétitions (cinq à vingt). Conserver le SHA, les versions de
moteurs, l'hôte/OS, les routes, les modes, les répétitions, le profil serveur,
le dataset et le type de cache avec les résultats ; comparer seulement des
groupes aux entrées compatibles. Le contexte neuf et le rechargement du même
contexte ne signifient pas que les caches serveur, système ou réseau sont
vides.

Le fixture cartographique synthétique de 200 actions mesure le rendu UI ; son
interception désactive le cache HTTP et ne prouve ni le contrat de données
réel, ni une comparaison froid/chaud. INP n'est pas mesuré sans interaction
représentative ; les tâches longues ne sont pas un substitut à INP. Le heap
JavaScript Chromium exclut la mémoire navigateur/GPU/native et n'est pas
comparable aux moteurs qui n'exposent pas cette API. Ne pas déduire une
compatibilité Safari/iOS réelle de WebKit, un coût CPU comparable, une économie
d'énergie ou une optimisation sans mesures compatibles avant/après.

Les mesures de routes anonymes ne prouvent pas les parcours authentifiés.
Clerk, les permissions navigateur et les mutations persistées sont des
dimensions séparées ; les validations suspendues par la politique E2E restent
`SUSPENDED / NOT_RUN` et ne sont ni réactivées ni remplacées par une mesure de
performance.

### Budgets et sorties temporaires

Une campagne Playwright lourde acquiert d'abord son verrou de campagne, puis
exécute le nettoyage canonique et contrôle les volumes avant de matérialiser le
candidat. Si les artefacts inactifs dépassent 10 Gio ou si l'espace libre est
sous 15 Gio, la campagne reste bloquée. La cible est 3 Gio inactifs au plus ;
chaque run est limité à 10 Gio et reçoit un arrêt contrôlé sous 3 Gio libres.
Les commandes de découverte playwright test --list ne nettoient pas et ne
créent pas de materialization.

Le runner dynamique place les résultats et le rapport HTML Playwright dans la
racine temporaire du run ; le contrôle de taille couvre cette racine entière,
y compris les builds Next.js et les dépendances isolées. Les dossiers
temporaires sont retirés en fin normale, après erreur ou après interruption
contrôlée. Pour tester ces garanties sans produire de build, lancer les suites
ciblées :

    node --test scripts/ci/candidate-lifecycle.test.mjs scripts/ci/run-dynamic-candidate-check.test.mjs
    node --test scripts/dev/artifacts-lifecycle.test.mjs scripts/dev/artifact-retention.test.mjs

La rétention des archives de publication conserve les preuves référencées, le
SHA courant et les trois SHA récents de chaque famille. Une archive de
couverture ou duplication plus ancienne n'est supprimable qu'après 30 jours et
si son manifeste est reconnu ; les structures ambiguës restent protégées.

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
ChatGPT en mode `DIRECT_GITHUB_PUBLICATION` via les API GitHub (`AI_WORKFLOW.md`),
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

Les macro-lots de couverture sont des chantiers d'audit séparés. Leurs mesures
et objectifs restent dans [`testing-quality-coverage.md`](./testing-quality-coverage.md)
et ne conditionnent pas la publication des fonctionnalités concernées.

## Seuils et qualité des assertions

### Intégrité des preuves, tests et mesures

Pendant les développements et corrections d'audits qualité, sont interdits :

- les tests sans assertion comportementale pertinente ;
- les mocks qui neutralisent précisément le comportement à vérifier ;
- les snapshots actualisés sans analyse des différences ;
- la suppression de scénarios négatifs, limites, erreurs ou concurrence pour
  simplifier les tests ;
- les exclusions d'instrumentation destinées à masquer une couverture
  insuffisante ;
- la transformation d'une preuve absente, périmée ou partielle en succès.

Toute amélioration de métrique exige une preuve correspondante issue d'une
comparaison avant/après sur périmètres et configurations compatibles, dans le
respect de la suspension actuelle de l'enforcement V8 et des mécanismes
canoniques de justification.

### Mesure de couverture runtime informative pendant la suspension

Les cibles par fichier, la tolérance, les preuves et la suspension sont définies dans
[testing-quality-coverage.md](./testing-quality-coverage.md) . Les invariants PostgreSQL/RLS et concurrence
exigent leurs propres preuves.

Pour sélectionner une zone Web, consulter le catalogue avec
`npm run report:quality-index -- --zones --index=<index.json> --json` et les filtres `--runtime` , `--domain`
, `--subdomain` ou `--zone` . La mesure volontaire exige `--measure --base-ref=<SHA>` et une zone unique.
Comparer les compteurs avant/après sur des périmètres compatibles, sans modifier les seuils ou exclusions.

### Échecs et relances

Examiner le premier signal du diagnostic compact, puis consulter uniquement
l'artefact brut nécessaire pour comprendre le scénario. Corriger la cause
attribuable au changement; une correction indépendante reste hors périmètre.
Réutiliser les preuves dont les entrées pertinentes sont identiques et ne pas
relancer une campagne inchangée.

Le reporter compare automatiquement avec le diagnostic historique attesté le
plus récent dont la sélection des scénarios, les projets navigateur, le scope
et les conditions d'exécution correspondent exactement. Une signature n'est
résolue que si son scénario a une preuve comportementale de réussite finale;
les retries récupérés, scénarios sautés ou absents restent identifiés par cas.
Un ancien diagnostic compact tronqué sans preuve comportementale complète est
non comparable. Le CLI peut recevoir une preuve historique explicite située
sous `artifacts/ci/playwright-diagnostics` avec `--baseline=<fichier.json>`.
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

### Mesure HTTP locale avec k6

Le contrôle `npm run audit:vercel -- k6-uptime` complète ces mesures navigateur par une observation
HTTP bornée de `GET /api/uptime`. Il envoie 20 requêtes avec un seul VU, une
durée maximale de 30 secondes et un timeout de requête de 5 secondes. Le
scénario fixe `gracefulStop` à `0s`, donc n'ajoute pas la période d'arrêt
gracieux par défaut après `maxDuration`. Il désactive aussi le suivi des
redirections (`redirects: 0`) : une réponse 3xx échoue au contrôle HTTP 200
sans provoquer de requête vers une autre origine. La vérification loopback
réelle reste `NOT_RUN` si k6 n'est pas installé localement.
Le
runner n'accepte qu'une origine HTTP `localhost`, `127.0.0.1` ou `[::1]`, sans
chemin, identifiants ni paramètres ; l'opt-in `CMM_K6_LOCAL_RUN=1` est
obligatoire. Il lance uniquement `k6 run` sur le script versionné, sans shell,
et ne démarre pas de serveur.

Prérequis : [k6 installé localement](https://grafana.com/docs/k6/latest/set-up/install-k6/)
et application de développement déjà lancée sur le port choisi. Depuis PowerShell :

```powershell
$env:CMM_K6_BASE_URL = 'http://localhost:3000'
$env:CMM_K6_LOCAL_RUN = '1'
npm run audit:vercel -- k6-uptime
```

Le résumé k6 rapporte la médiane, p50, p95, p99, débit, requêtes et erreurs.
Les seuls seuils bloquants sont les contrats observés de la route : réponse
HTTP 200, forme de réponse et cache `s-maxage=120` /
`stale-while-revalidate=300`, sans erreur ni violation. L'endpoint est exclu
du rate limiting dans `apps/web/src/lib/rate-limit/middleware.ts` ; ce probe
ne teste donc pas une saturation ni un 429. Aucun budget de latence p50/p95/p99
n'étant défini pour cette route, ces percentiles restent descriptifs et ne
constituent pas un SLO ou une baseline de performance.

L'opération est déclarée dans `audit:vercel` afin que ses sorties suivent le
dispatcher et l'export canonique des audits. Elle reste volontaire et locale ;
aucun job CI ne lance k6.

Les routes cartographiques, statistiques, actions et rapports ne sont pas
chargées par k6 dans ce périmètre : elles peuvent atteindre Supabase, dépendre
d'identités ou consommer des quotas. Une extension demande un environnement de
test autorisé, des données isolées et un seuil documenté à partir d'un contrat
ou d'une référence comparable. Ce probe local n'est pas branché à la CI et ne
constitue pas une mesure de charge de production.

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

`npm run artifacts:inventory` produit un inventaire metadata-only avec un
parcours déterministe borné (profondeur 96, trois millions d'entrées) qui agrège
les compteurs et calcule les empreintes au fil de la lecture, sans conserver un
objet par fichier. Les références sont indexées une fois pour éviter de les
reparcourir pour chaque fichier. La commande
`npm run artifacts:clean` est en dry-run et `npm run artifacts:clean --
--apply` supprime les candidates générées dont le marqueur complet, le dépôt,
la famille, la clé, l'owner local et ses enfants concordent, sont absents, non
suivis et inchangés au moment de la suppression, après au moins 24 h. Pour
éviter de rebalayer les autres artefacts lors d'une opération ciblée, le cleaner
accepte `--candidate-family=prepush-candidate` ou
`--candidate-family=playwright-next`; ce mode ne classe que les candidates de
la famille demandée. Les builds Next hérités ne
sont admissibles que si leur `tsconfig` généré ou leur structure `.next/dev`
allowlistée prouve le producteur ; le détecteur processus est revalidé sous
verrou juste avant chaque suppression et exclut son propre PID. Toute erreur ou
incertitude préserve la cible. Les rapports bruts Playwright et logs ordinaires
expirent après 7 jours, les diagnostics compacts après 30 jours. Le reporter Playwright, la
fermeture du serveur isolé, le producteur de logs bornés et le cleaner
déclenchent cette rétention ; les références de preuve, validations actives,
chemins suivis, sauvegardes et exports sont préservés. Les nouveaux runners
enregistrent pour chaque lien sa destination relative et sa cible absolue dans
le marqueur ; un lien n'est détaché que si son parent est un répertoire réel et
si la cible observée concorde. À la création d'une candidate, un balayage sous
le verrou commun peut supprimer les candidates locales âgées d'au moins 24 h,
seulement si le propriétaire local et ses enfants sont absents, le chemin n'est
pas suivi ni référencé, le parcours est sans erreur et tous les liens ont une
provenance concordante. Les marqueurs historiques sans provenance de liens
restent conservés. La rétention des
quality-audits reste gérée par son owner canonique. Le quota cible est ≤3 Gio
hors preuves protégées et runs actifs. Les 10 Gio d'artefacts inactifs forment
un seuil bloquant : avant Playwright, FULL/DEPLOY, coverage et audits qualité,
le lanceur passe par le cleaner canonique puis vérifie de nouveau le volume et
l'espace libre. Il bloque si le volume inactif reste supérieur à 10 Gio ou si
moins de 15 Gio sont libres. Au-dessus de la cible de 3 Gio, il émet un
avertissement et conserve les preuves. Les runs dynamiques sont surveillés à
10 Gio maximum et sont interrompus proprement si l'espace libre tombe sous
3 Gio. Le délai de 24 h des candidats abandonnés est uniforme, sans exception
pour une simple absence de processus. Les rapports Playwright et logs ciblés
expirent après 7 jours, diagnostics compacts après 30 jours ; la rétention des
audits qualité reste à son owner, qui conserve les 3 SHA récents ainsi que la
preuve complète la plus récente et les preuves actives. Les backups, exports,
preuves référencées, owners inconnus et travaux concurrents restent préservés.
Chaque campagne Playwright a un dossier d'exécution dédié, surveillé à 10 Gio
et arrêté proprement sous 3 Gio libres. Les producteurs de logs limitent chaque
fichier à 32 Mio au plus (les appels actifs allouent au plus 8 Mio).
`artifacts:inventory` liste chaque famille avec les octets logiques et uniques.
Les erreurs d'inventaire ou les références ambiguës interdisent toute
suppression. Le scan récursif n'est pas ajouté aux hooks.

Incident HISTORY (2026-12-06) : un nettoyage a supprimé prématurément neuf
candidates Playwright (4,424,524,029 octets), dont huit créées depuis moins de
24 h, avant que le délai minimal soit appliqué uniformément. Les candidates
n'avaient pas de référence connue au moment du nettoyage ; la vérification
actuelle ne trouve aucune référence résiduelle et confirme que les neuf chemins
n'existent plus. Cette suppression était prématurée : une absence de processus
et de référence ne prouve pas qu'un run récent est abandonné. Les nettoyeurs
doivent donc appliquer le délai minimal de 24 h et revalider l'état sous le
verrou juste avant suppression.

Les lanceurs Windows locaux sont conservés directement sous `/.bat/`, dossier
ignoré et jamais versionné. Aucun sous-dossier `root-wrappers` ni lanceur `.bat`
à la racine Git n'est autorisé ; les commandes du workspace mobile restent la
référence reproductible.

Pour un nettoyage local ponctuel, utiliser `npm run clean:temp`. La variante
`clean:temp:force` exige que les outils du dépôt soient fermés ; `npm run
dev:clean` combine le nettoyage et le redémarrage du développement.

## Guide modulaire

Les contrats communs et les niveaux de preuve restent dans ce fichier. Les procédures spécialisées sont réparties selon leur responsabilité :

- [Exécution et CI](./testing-execution.md) — installation, modes `DEVELOPMENT`/`FULL`, sécurité CI, triage et commandes ciblées ;
- [Qualité et audits](./testing-quality.md) — couverture, croissance, complexité, dead code, mutation, duplication, cycles et Quality Audit ;
- [Surfaces et intégration](./testing-platforms.md) — regression gates, E2E, TypeScript, build, mobile, QA UI, smoke, Clerk et protocole manuel Actions.

Chaque module conserve les contrats spécialisés et doit être lu avec les règles scoped applicables.

## Politique v2 de `artifacts/`

Les dix familles canoniques et leurs budgets sont déclarés dans
`ARTIFACT_FAMILY_POLICIES` (`candidate-lifecycle.mjs`). L'admission doit
réserver la taille maximale sous le verrou lifecycle partagé avant la
matérialisation, borner la sortie avec `check()` et libérer la réservation
dans `finally`. Les plafonds incluent les preuves protégées; une famille
saturée bloque les nouvelles écritures si la rétention sûre n'a pas libéré
l'espace. Les nouveaux runs utilisent `artifacts/<famille>/<type>/<runId>/`;
les racines historiques non classées ne sont pas des destinations de repli.

Les tests légers du contrat couvrent la saturation (y compris les octets
protégés), les réservations concurrentes interprocessus et le nombre de slots
occupés par les runs réservés, les refus de destinations identiques ou sous
jonction, le caractère non mutatif de l'inventaire des réservations, la limite
active de 10 Gio pour `validation/` face au plafond inactif de 1 Gio, les
chemins hors allowlist et le comptage des familles historiques. Le test du
rapport de croissance exécute aussi l'écriture réservée des deux fichiers.
Ces tests n'établissent ni le
respect effectif du quota par chaque producteur non encore raccordé, ni la
réduction du volume local. Garder distincts les volumes logiques, les octets
uniques et l'espace physique libre. Les contrôles globaux restent : cible
inactive 3 Gio, blocage à 10 Gio, 15 Gio libres avant campagne lourde, 10 Gio
maximum par run temporaire et arrêt sous 3 Gio libres.
`assemble-impact-report.mjs` écrit sous `reports/product/current/` avec une
réservation de 16 Mio; son test de saturation vérifie le refus sans création.

L'inventaire des réservations est strictement en lecture seule : une entrée au
propriétaire absent reste comptée et visible jusqu'à sa récupération sous le
verrou d'admission. La rotation n'est permise que par l'owner canonique qui
peut démontrer l'expiration, l'inactivité, l'absence de référence et de chemin
suivi; une limite atteinte sans candidat sûr provoque un refus de génération.
