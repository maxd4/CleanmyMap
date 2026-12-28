# Quality Index et triage — CURRENT

> Statut documentaire : `CURRENT`.

> Owner opérationnel des projections, du triage informatif et de la comparaison offline du Quality Index.

## Synthèse en 30 secondes

Cette page explique le Quality Index et le triage. Elle ne remplace ni les
owners des contrôles ni le résultat d'une exécution : un statut `PASS` doit
être lu pour son SHA et son périmètre exact. La [matrice des raccordements](./quality-check-coverage-matrix.md)
décrit où et comment les preuves sont produites ; l'[inventaire des contrôles](./quality-audit-control-inventory.md)
décrit leurs owners, commandes et exclusions.

### Garde-fous actifs

Les contrôles suivants ont un owner et une commande de vérification dans le
registre qualité, avec une exécution déterminée par leur lane et leur scope :
`cycles`, `path-integrity`, `file-naming`,
`root-files`, `structure`, `doc-governance`, `github-actions`, `env-contract`,
`stack-doc-drift`, `pages-site-drift`, `architecture-import-boundary` et
`9c-public-facades`. Leur présence décrit les gates applicables, pas un PASS
global permanent. En particulier, `cycles` peut être `SKIPPED_BY_POLICY` ; ce
statut ne vaut pas `PASS`. Le verdict réel et les contrôles non exécutés se
vérifient dans le run CI ou DEVELOPMENT du SHA concerné.

### Dette suivie et limites

- `dead-code`, `duplication`, `complexity` et `top-heavy` gardent leurs propres
  politiques et rendent les findings historiques visibles. La taille et le
  découpage de `maintenance/python/src/report_generator.py` doivent se lire
  dans la preuve top-heavy du SHA examiné, pas comme un finding supposé courant.
- `type-safety` et `maintainability` apportent des signaux informatifs ; ils
  ne transforment pas les findings non mesurés ou historiques en succès.
- Les preuves de couverture sont liées au candidat et à leur scope. Une
  absence, une suspension ou une preuve périmée reste distincte d'un test
  réussi. Playwright et les campagnes navigateur E2E sont
  `SUSPENDED / NOT_RUN` du 13 décembre 2026 au 13 mars 2027 inclus selon la
  politique actuelle.

### Outils volontairement non ajoutés

Prettier/Biome, Snyk Code et Husky/lint-staged ne sont pas ajoutés : les owners
et raisons de non-duplication sont détaillés dans [Outils qualité externes non ajoutés](./quality-audit-control-inventory.md#outils-qualité-externes-non-ajoutés).

### Accès rapide qualité et preuves

- [Matrice de couverture des contrôles](./quality-check-coverage-matrix.md) — outils, périmètres, producteurs et limites.
- [Inventaire des contrôles](./quality-audit-control-inventory.md) — owners, commandes et exclusions.
- [Couverture et qualité des tests](./testing-quality-coverage.md) — politique de tests, couverture et réception.

## Couverture de tests (mesures natives directes)

Statut commun : `OBSERVED_NOT_ATTESTED`. Les nombres ci-dessous sont les
résultats natifs fournis pour cette note ; aucun manifeste de preuve, SHA de
candidat ni date d'exécution n'accompagne ces mesures. Ils ne certifient donc
pas le HEAD actuel. Aucune campagne n'a été relancée pour cette documentation.
`S/B/F/L` désignent statements, branches, fonctions et lignes ; `—` signifie
que l'outil n'a pas émis cette mesure.

| Scope / commande directe | Fichiers et tests | Statut observé | Durée | S | B | F | L |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Mobile V8 — `npm run test:coverage -w apps/mobile` | 60/60 fichiers ; 513/513 tests | OBSERVED_NOT_ATTESTED / PASS natif | 14,3 s | 90,36 % (3 227/3 571) | 84,86 % (2 512/2 960) | 88,18 % (911/1 033) | 94,99 % (2 716/2 859) |
| Python coverage.py (`maintenance/python/.venv`, `--branch`) | 159/159 tests ; total coverage.py 95 % | OBSERVED_NOT_ATTESTED / PASS natif | 97,2 s | — | 88,07 % (657/746 ; 89 partielles) | — | 96,99 % (4 119/4 247 ; 128 manquées) |
| Node c8 direct (`test:scripts`) | 296 fichiers (290 parallèles + 6 exclusifs) ; 2 286 tests ; 6 échecs ; 5 skips | OBSERVED_NOT_ATTESTED / FAIL natif | 1 541,7 s (25 min 42 s) | 78,54 % (81 788/104 125) | 80,55 % (33 138/41 139) | 83,78 % (4 254/5 077) | 78,54 % (81 788/104 125) |
| Web V8 — `npm run test:coverage -w apps/web` | 2 286 fichiers passés, 9 en échec, 1 ignoré ; 15 246 tests passés, 20 en échec, 1 ignoré (15 267 au total) | OBSERVED_NOT_ATTESTED / FAIL ; résumé V8 non émis | 1 260,9 s (21 min 01 s) | — | — | — | — |

Les six échecs Node observés incluent un timeout dans
`quality-audit-catalog.test.mjs`, `maintenance/python/a.py` invoqué par
`quality-audit-producers.test.mjs`, une erreur `EPERM` de verrouillage Windows
et `domainForFile is not defined` dans `quality-structure.test.mjs`. Ces
signatures sont conservées comme résultats historiques et ne sont pas
requalifiées ici.

Les neuf fichiers Web en échec sont `src/app/api/api-boundary.test.ts`,
`src/components/actions/action-drawing-map.behavior.test.tsx`,
`src/components/learn/ai-footprint-methodology-section.behavior.test.tsx`,
`src/components/maps/leaflet-config.test.ts`,
`src/components/sections/rubriques/connect-section.test.ts`,
`src/components/waste/waste-form-contract.test.ts`, `src/lib/auth/sync.test.ts`,
`src/lib/formatters/score-display-guard.test.ts` et
`src/lib/spogomi/mixed-division-smoke.contract.test.ts` (chemins relatifs à
`apps/web/`).

Les wrappers `npm run mobile:coverage`, `npm run test:coverage:python`,
`npm run test:coverage:node` et `npm run test:coverage` ont été interrompus
après plus de 300 secondes dans `COVERAGE_REUSABLE_PROOF_SCAN_SECONDS`, pendant
le parcours de 99 anciens artefacts sous `artifacts/coverage-publication/`.
Ce blocage appartient au parcours de recherche de preuves réutilisables ; il
ne remplace ni ne contredit les chiffres directs du tableau et n'est pas
présenté comme une couverture mesurée par ces wrappers.

## Volumétrie exacte du dépôt suivi

Snapshot fourni de `git ls-files` ; statut `OBSERVED_NOT_ATTESTED`, sans SHA ni
date de mesure transmis. Les catégories sont celles du relevé fourni.

| Catégorie | Fichiers | Lignes | Taille |
| --- | ---: | ---: | ---: |
| Code runtime | 4 617 | 730 524 | 30,13 Mo |
| Tests | 3 001 | 468 853 | 29,02 Mo |
| Documentation | 871 | 773 070 | 35,74 Mo |
| Autres (données, JSON, config, médias) | 210 | 554 593 | 70,71 Mo |
| **Total suivi** | **8 699** | **2 527 040** | **165,60 Mo** |

Le dépôt GitHub compressé avec son historique est estimé à environ 247 Mo ;
cette estimation ne correspond pas à la taille des fichiers suivis ci-dessus.

`audit:quality -- all` produit en plus, après les triplets des cinq gates et
des auxiliaires présents, puis le triplet agrégé, une projection non normative
dans le même SHA :
`quality-index--<runId>--index.json` et
`quality-index--<runId>--summary.md`, ainsi qu'un ZIP complet du run :
`quality-index--<runId>--bundle.zip`. Cette projection est une vue par fichier,
domaine et relation prouvée ; elle réutilise les résultats déjà calculés et la
fonction de corrélation du radar. Elle distingue `PRESENT`, `NONE`,
`NOT_MEASURED`, `NOT_APPLICABLE` et `OUT_OF_INSTRUMENTATION`, conserve les deux vues top-heavy (verdict
initial et réévaluation dérivée), et ne transforme pas une erreur de gate en
mesure nulle. Une projection ne peut pas modifier les rapports, manifestes,
baselines, justifications ou seuils. Si un run de développement est incomplet,
le runner conserve les gates et expose l'erreur de projection ; la projection
offline, elle, refuse tout run incomplet ou incohérent et exige l'identité
exacte du couple demandé, sans exiger artificiellement une reproductibilité
ou un `origin/main` égal au SHA audité.

Le résumé Markdown de cette projection commence par une synthèse de triage
bornée à dix candidats par catégorie : `Code` (runtime et data/config),
`Tests` (taille et findings structurels), `Documentation` (documents longs
séparés entre `CURRENT/PLAN` et `HISTORY/AUDIT`) et `Fonctions` (findings
`functionLength` et `complexity` effectivement mesurés). Elle n'ajoute aucun
score numérique, seuil, baseline, scanner ou gate. Chaque ligne distingue le dépassement
quantitatif, la décision architecturale humaine lorsqu'elle est déjà présente
dans l'index, et la preuve disponible ; `NOT_MEASURED`, `STALE_EVIDENCE` et
`NOT_STATED` ne sont jamais convertis en défaut ou en décision de monolithe.
Les détails restent dans l'index complet et les sections détaillées du résumé.

La projection ajoute également `triage.decision`, une aide à la décision
informative et additive, attribuée au même couple `auditedHead`/`runId`. Elle
conserve le jeu JSON complet des candidats ; le résumé Markdown peut limiter
chaque vue aux dix premiers candidats sans supprimer les données de l'index.
Deux axes restent indépendants :

- `benefitPotential` décrit uniquement le potentiel observé : impact démontré,
  réduction de dette potentielle, fichiers et findings reliés, activité hotspot,
  et mesures exactes disponibles. Pour la duplication, le groupe est la paire
  native `(scope, fingerprint)` ; `occurrencePairs`, `uniqueFiles` et
  `distinctLinesAcrossFiles` sont séparés. Les intervalles de lignes recouvrants
  sont fusionnés par fichier. Cela ne prouve ni une cause racine commune, ni des
  lignes supprimables, ni une économie future ;
- `effort`, `validationEffort` et `confidence` sont séparés du bénéfice. L’effort ne contient pas de
  durée inventée : il vaut `APPARENTLY_LIMITED`, `SIGNIFICANT`,
  `NOT_APPLICABLE` ou `NOT_ESTIMABLE`; `validationEffort` vaut `TARGETED`,
  `REINFORCED` ou `NOT_ESTIMABLE`. Une preuve périmée, absente ou non
  attribuable conserve `NOT_ESTIMABLE` et `REVIEW_REQUIRED` ;
- `prudence.level` vaut `R1`, `R2`, `R3`, `R4` ou `REVIEW_REQUIRED`. Il est
  déduit des responsabilités observées dans le fichier, sa projection
  architecturale et le finding, pas du seul nom de dossier. Un groupe traversant
  plusieurs responsabilités conserve le niveau le plus élevé justifié ; une
  partie indispensable indéterminée reste `REVIEW_REQUIRED` ;
- `proposedPriority` vaut `P0` à `P3` ou `REVIEW_REQUIRED`. `P0` exige une
  preuve structurée, attribuable et explicitement confirmée conjointement pour
  le défaut et sa criticité. Le périmètre actuel ne fournit pas ce contrat de
  preuve : aucun P0 n'est donc inféré à partir d'un champ libre, d'un nom de
  propriété, d'un `FAIL`, d'une complexité, d'un seuil, d'un fingerprint ou d'un
  niveau R4. Ces priorités ne remplacent pas les statuts originaux des moteurs.

Les vues Markdown sont `Gains rapides et maîtrisés` et `Corrections importantes
sous revue renforcée`. La première applique la règle déterministe
`P1 + R1/R2 + APPARENTLY_LIMITED + confiance HIGH + CORRECT`. La seconde
conserve les `P0/P2`, les niveaux `R3/R4`, les responsabilités indéterminées,
les décisions `REVIEW_FIRST`/`INVESTIGATE` et les preuves manquantes. Une
justification humaine `KEEP_INTENTIONAL` ou `NO_ACTION_NOISE` reste la décision
existante ; elle ne peut pas être inventée par le classement. Les décisions
`COHESIVE_SINGLE_FILE` et `DEFERRED_SPLIT` du registre de modularisation ne
déclenchent jamais une recommandation automatique de scission.

Le classement est non bloquant et reproductible offline. Il ne crée aucune
nouvelle baseline, exclusion, justification, règle de moteur ou source de
vérité. Un contrôle `cycles` `SKIPPED_BY_POLICY` produit seulement un candidat
de manque de mesure avec la recommandation `INVESTIGATE` ; il ne produit ni
cycle fictif ni preuve d’absence.

Une comparaison historique optionnelle peut être demandée lors de la projection
offline avec deux couples exacts. Une troisième paire exacte peut être fournie
pour distinguer les réapparitions :

```bash
npm run report:quality-index -- --offline --sha=<CURRENT_SHA> --run-id=<CURRENT_RUN_ID> \
  --previous-sha=<PREVIOUS_SHA> --previous-run-id=<PREVIOUS_RUN_ID> \
  --history-sha=<OLDER_SHA> --history-run-id=<OLDER_RUN_ID>
```

Elle lit les artefacts consolidés existants; aucun second journal de dette ni
scanner historique n'est créé. Les findings de dette viennent de `profile-all`
quand ce rapport est conservé. La comparaison exige des SHA/runId exacts, un
même scope, deux mesures complètes et immuables, le même inventaire de
producteurs, les mêmes configurations et versions d'outils attestées. Un
rapport consolidé absent, un producteur non mesuré, une provenance
`WORKTREE_LIVE`, un schéma, un outil, une politique ou une configuration
différents rendent la comparaison indisponible ou non comparable, avec la
raison explicite. Ces différences signalent une évolution de mesure ou de
périmètre; elles ne sont pas des corrections de dette.

Les identités utilisent les signatures natives consolidées. Les findings
appariés sont persistants; les ajouts et absences ne sont classés nouveaux ou
résolus que si les runs sont compatibles et l'historique Git permet de vérifier
les renommages. Un renommage prouvé reste la même dette sous une identité
recalculée. Une disparition après mesure absente, scope réduit, changement de
producteur ou preuve incomplète n'est jamais comptée comme résolution. Les
apparitions peuvent être dites réapparues uniquement avec trois campagnes
compatibles; sans troisième run, leur état reste `NOT_MEASURED`.

Les anciens findings sans `defectId` sont rapprochés avec la même identité
native reconstructible que celle employée pour l'appariement. Leur identifiant
historique reste conservé dans les données du finding. Une collision ou une
correspondance ambiguë reste signalée sans appariement automatique.

Les exceptions ajoutées sont issues du changement de qualification d'un finding
apparié ou nouvellement observé vers une justification explicite. Les
exceptions devenues obsolètes ne sont signalées que par les réexamens explicites
du producteur (`STALE`, `ORPHANED`, `DUPLICATE`, `TOO_BROAD` ou `INCOMPLETE`).
Une simple disparition de finding ou d'entrée ne prouve pas qu'une exception ou
une dette a été corrigée. La vue `comparison` de l'index, la vue `evolution` et
`triage.decision.historicalComparison` restent informatives : elles ne
modifient aucun verdict, gate, baseline, ratchet ou décision architecturale.

Le mode `all` conserve aussi dans le rapport agrégé une dimension documentaire
non bloquante, calculée sur les fichiers Markdown et MDX suivis par Git du SHA
audité. Elle mesure les lignes, octets, titres, profondeur, sections, liens
internes et références invalides vérifiables, puis classe les documents selon
les marqueurs de cycle de vie explicitement présents (`CURRENT`, `PLAN`,
`AUDIT`, `HISTORY`, `SNAPSHOT`, `ADR`, `GENERATED`). Un statut absent reste
`NOT_STATED` ; aucune scission ou modification du document audité n'est
automatique. Les seuils documentaires expérimentaux sont `SURVEILLANCE` à
partir de 601 lignes, `REVIEW_REQUIRED` à partir de 1 001 et
`ARCHITECTURE_REVIEW` à partir de 1 501. Un run historique sans cette
dimension est projeté en `NOT_MEASURED`. Au-delà de 1 001 lignes, une densité
de titres d'au moins un repère par 100 lignes et une section maximale ne
dépassant pas 25 % du document qualifient la structure de navigable : le
document reste sous `SURVEILLANCE`, tandis qu'un document long et peu structuré
reste `REVIEW_REQUIRED`. Les seuils de volume ne changent pas et aucune
exception ne se fonde sur une baseline.

La même analyse examine, sans gate supplémentaire, les contrats critiques dont
un owner est identifiable dans le code : RPC privilégiées, consommateurs RPC,
privilèges RPC non établis, autorisations, services partagés et calculs
scientifiques. Un appel `.rpc()` classe le code appelant comme
`RPC_CONSUMER` et ne prouve jamais le privilège de la fonction appelée. Pour
une définition SQL, `SECURITY DEFINER`/`INVOKER` décrit le mode d'exécution et
les `GRANT EXECUTE` de la migration documentent les rôles explicitement visés ;
ni l'un ni l'autre ne suffit à établir l'ACL effective après l'application de
toutes les migrations. Le rapport conserve ces preuves avec leurs chemins et
lignes, mais classe le privilège effectif `RPC_PRIVILEGE_UNESTABLISHED` tant
qu'il n'est pas établi à l'échelle de la base. Les GRANT mixtes ne deviennent
donc jamais un accès exclusivement privilégié du seul fait qu'ils incluent
`service_role`.

Les définitions `CREATE [OR REPLACE] FUNCTION` des migrations sont conservées
comme historique versionné par fichier, ligne, schéma et signature d'entrée.
Le replay des seules migrations canoniques retient la dernière définition
source par identité, respecte les surcharges, les remplacements et les
`DROP FUNCTION`, et ne compte pas chaque version comme RPC `CURRENT`. Une
dernière définition source reste un candidat de migration, pas une preuve de
présence effective en PostgreSQL : sans preuve de catalogue correspondant au
SHA audité, `databasePresence` et le statut restent `NOT_MEASURED`. Les preuves
pgTAP/CI d'un autre SHA ne démontrent pas l'état de cette base. L'historique
détaillé est conservé dans `contractInventory.sqlMigrations.occurrences`.

Les fichiers TS/TSX sous
`documentation/specs/empreinte-ia/CANDIDATS_LOT_*` et
`CANDIDATS_LOTS_*` restent archivés comme provenance de candidats non intégrés,
mais ne participent pas à la découverte runtime. La preuve d'une référence vers
un fichier de test dans le code est rapportée séparément de la preuve de tests
dans un document CURRENT. Une référence au code de test ne prouve ni son
exécution ni sa couverture ; aucune suite de tests métier n'est créée par cet
audit.

Les cycles de vie sont extraits des déclarations de statut explicites dans
l'en-tête du document (par exemple `Statut documentaire : CURRENT`,
`Statut documentaire — AUDIT historique` ou un champ frontmatter
`status: CURRENT`). La déclaration est reconnue par son libellé et son
séparateur ; une occurrence d'un statut dans une phrase, une liste ou un bloc de
code ne suffit pas. Les listes de vocabulaire de
`documentation/README.md` et des skills ne sont pas des déclarations; l'absence
de marqueur reste `NOT_STATED`, et plusieurs statuts explicites contradictoires
ne sont pas réduits à `CURRENT`.

Le parseur des liens Markdown respecte les parenthèses équilibrées d'une
destination, notamment les groupes de routes Next.js. Le rapport distingue les
fichiers présents ou absents, les destinations vers un dossier, les routes
applicatives reconnues et les références non vérifiables. Les liens invalides
des documents `CURRENT` restent des findings attribués au document et à sa
ligne. Les références manquantes de documents explicitement historiques
(`AUDIT`, `HISTORY`, `SNAPSHOT`, `ADR`, `GENERATED`) et des documents vendor ou
tiers restent visibles comme références non vérifiables avec leur provenance ;
elles ne demandent ni modification d'une preuve historique ni édition d'une
source tierce. La préservation historique s'applique uniquement si tous les
statuts de cycle de vie établis pour le document sont historiques. Un document
qui combine `CURRENT` ou `PLAN` avec un statut historique conserve ses liens
cassés comme findings contrôlables. Un document vendor ou tiers reste préservé
indépendamment de ses statuts. Un document candidat n'est pas exempté : ses
références vers le checkout canonique doivent résoudre et restent des findings
tant que leur cible est absente.

`DOCUMENTED` exige une attribution exacte au chemin du fichier source ou à un
symbole non ambigu, une preuve runtime `CURRENT` lorsque le contrat dépend de
l'état PostgreSQL, un document explicitement `CURRENT`, puis des preuves
localisables pour chaque dimension requise dans la section qui porte cette
attribution. Les correspondances de basename et les mots-clés d'autres
documents ne sont pas agrégés. `REVIEW_REQUIRED` conserve les références et
raisons en cas de contradiction, cycle non courant, lien invalide ou dimension
manquante; `NOT_MEASURED` conserve la raison lorsque l'attribution, le cycle ou
le privilège n'est pas établi. La synthèse ordonne les revues `REVIEW_REQUIRED`
par AuthZ/RLS et RPC, contrats scientifiques, puis autres owners ; cet ordre
n'altère ni les statuts ni les compteurs. Le Quality Index projette ces états et leurs
références de façon additive, sans ajouter de gate ni modifier les cinq verdicts
historiques.

La revue ponctuelle, strictement read-only, est disponible avec
`npm run audit:repository -- documentation --dry-run`; elle n'écrit aucun artefact et ne
modifie pas les cinq gates historiques.

En mode `all`, l'index enrichit également chaque fichier et domaine avec le
graphe TypeScript canonique de `generate-architecture-import-graph.mjs`, lu sur
le SHA Git exact du run, et l'évaluation des frontières de
`check-architecture-import-boundary.mjs` avec la baseline correspondante. Les
relations conservent les chemins, formes, lignes, spécifieurs, domaines et
couches ; les fan-in/fan-out distinguent runtime, type-only et tests. Les
imports inter-domaines, traversées de couches, accès aux façades et imports
internes non résolus restent attribués aux fichiers concernés. La centralité
est informative : seuls les nouveaux ou réintroduits findings des règles de
frontière explicitement interdites sont bloquants dans cette projection. Une
erreur de construction du graphe ne modifie pas les cinq verdicts ni le ZIP ;
elle produit un état architectural `NOT_MEASURED` avec son diagnostic.

L'index sépare `auditCategories` (familles de contrôles),
`functionalDomains` (classifications issues d'une source canonique compatible
avec le SHA audité) et `candidateGroups` (relations prouvées par duplication ou
cycles). Les anciens rapports sans classification fonctionnelle portent
`functionalDomains.state: NOT_MEASURED` ; aucune appartenance métier n'est
déduite d'une proximité de chemin. Les vues top-heavy `INITIAL` et `DERIVED`
restent distinctes, et chaque finding dérivé est attribué au fichier avec sa
provenance et ses plafonds.

Pour projeter un run existant sans relancer de scanner :

```bash
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId> --bundle
```

Pour consulter en lecture seule un Quality Index volumineux par streaming (sans charger le JSON intégral en
mémoire ni transmettre l'index complet dans un contexte agent), `quality-index--<runId>--summary.md` débute
par une **synthèse exécutive** (< 5 000 tokens estimés) suivie du CLI `--query` :

```bash
npm run report:quality-index -- --query --index=<quality-index.json> --audit=complexity --origin=new --page=1 --limit=25
npm run report:quality-index -- --query --index=<quality-index.json> --runtime=web --domain=route --function=plan --with-relations --json
npm run report:quality-index -- --query --index=<quality-index.json> --view=groups|coverage|testability|maintainability|evolution --page=1 --limit=25
```

Les filtres combinables couvrent `--audit` , `--category` , `--runtime` , `--domain` , `--file` , `--dir` ,
`--function` , `--severity` , `--status` , `--origin=new|historical` , `--group` , `--with-relations` ,
`--view` , `--page` , `--limit` et `--json` . Toute page tronquée indique explicitement `PAGINATED_TRUNCATED`
et les compteurs globaux.

Le mode `--offline` lit exclusivement les cinq rapports de gate, les rapports
auxiliaires présents (`maintainability`, `type-safety`, `hotspots`,
`testability`, `structure`), leurs manifestes et le rapport agrégé du couple exact
`SHA/runId`. Il conserve la provenance `COMMITTED_SNAPSHOT`, `WORKTREE_LIVE`
ou `MIXED` du run ; il accepte une archive ancienne ou nouvelle tant que
l’identité exacte du couple `SHA/runId`, les rapports, les manifestes et les
résumés sont cohérents.
Il ne relit pas le HEAD courant, ne recalcule aucune métrique et ne ratifie
aucune baseline. Il refuse uniquement les mélanges d'identité, de SHA, de
runId, de verdicts ou les rapports incomplets. Le `--bundle` écrit un ZIP dans le même dossier avec
les trente-six fichiers originaux d'un run complet et les deux projections, chemins plats
préservés, sans écraser un fichier existant. Pour `all` , les projections
`quality-index--<runId>--{index.json,summary.md,bundle.zip}` sont reconnues uniquement avec un manifeste `all`
valide du même SHA/runId. Une projection orpheline ou un rapport sans manifeste protège le SHA entier avec
diagnostic. Aucun ZIP système hors du dossier SHA. Les noms inconnus, liens, références ambiguës, owners
actifs ou suppressions incertaines restent préservés (`LOCK_ACTIVE`, `ACTIVE_MARKER_AMBIGUOUS_PRESERVED` ,
`DELETE_FAILED` ). Les projections valides suivent la rétention des trois SHA récents et du dernier `all`
complet, même FAIL.

Le résultat du runner expose séparément `projectionStatus` et l'erreur exacte ;
la CLI affiche `QUALITY_AUDIT_PROJECTION_STATUS` et
`QUALITY_AUDIT_PROJECTION_ERROR` lorsque l'index ou le ZIP ne sont pas produits.

L’audit architectural ponctuel est distinct du radar top-heavy :

```bash
npm run audit:repository -- architecture
```

Il ne faut pas confondre cette vue avec `audit:repository -- modularity` ou
`audit:repository -- heavy-files` : ces deux rapports réutilisent le périmètre typé de
`quality:top-heavy` (`apps/web/src` et `apps/mobile`) et conservent des
sections distinctes pour runtime/data-config, tests et generated. `audit:repository -- architecture`
garde son inventaire élargi des sources `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs` et
`.cjs`, notamment sous `scripts`.

Il lit l’arbre Git du SHA audité et écrit un artefact local régénérable sous
`artifacts/architecture/<SHA>/architecture.json`. Son inventaire first-party
mesure les sources `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs` et `.cjs` de `apps/web`,
`apps/mobile` et `scripts`, avec une classification séparée des tests et des
fichiers générés. Les chemins `vendor` et tiers sont exclus de l’inventaire ;
les imports locaux vers ces chemins sont comptés séparément. Le graphe reste
une analyse statique des imports relatifs et alias : il ne prouve ni les
imports dynamiques, ni les consommateurs externes, ni les dépendances
indirectes.

L’artefact contient aussi `folderMeasures`, une vue déterministe par dossier de
l’inventaire first-party : `files.direct` et `files.recursive`, les répartitions
`kinds.direct`/`kinds.recursive` (`runtime`, `tests`, `other`), la profondeur
relative au root scanné (`depth`) et des ratios descriptifs de concentration
(`concentration`). Aucun ratio ne constitue un seuil ou une gate. La liste
`folderMeasures.foldersRequiringReview` réutilise uniquement les signaux déjà
normatifs du contrôle : un fichier au-dessus de la politique REVIEW existante
ou une décision humaine `DEFERRED_SPLIT`. Les ancêtres concernés sont conservés
pour rendre la zone de revue navigable. Les chemins `assets`, `migrations`,
`vendor` et `third-party` sont écartés de cet inventaire structurel ; les
fichiers générés restent classifiés mais la politique existante exclut les
fichiers régénérables des alertes de modularisation. Le test exécutable du
contrat est `node --test scripts/reports/architecture-audit.test.mjs`.

L'analyse structurelle directement exploitable est disponible en lecture seule :

```bash
npm run quality:structure -- --dry-run
```

Sans `--dry-run`, elle écrit uniquement son rapport régénérable sous
`artifacts/quality-structure/<SHA>/structure.json` pour `all`, et sous
`artifacts/quality-structure/<SHA>/web/structure.json` ou
`artifacts/quality-structure/<SHA>/mobile/structure.json` pour les scopes
isolés. Ces chemins distincts empêchent l'écrasement d'un rapport Web/mobile.
`audit:quality -- all`
conserve aussi le résultat dans le triplet du run et ajoute sa projection au
champ `architecture.structure` du Quality Index ; aucune source, baseline,
justification ou matrice historique n'est modifiée. Le rapport structurel
conserve les fichiers directs et récursifs éligibles, les métriques de relations
directes séparées des métriques récursives complètes, les relations entrantes
séparées des dépendances sortantes, le scope et l'identité
`auditedHead`/`runId`. La diversité des préfixes de noms reste descriptive ;
une revue exige des indices indépendants et concordants, avec un graphe mesuré
pour retenir une dispersion sortante vers des cibles distinctes ou une faible
cohésion. Les imports entrants de réutilisation normale ne suffisent pas.

Lorsqu'un index est régénéré avec `--offline`, le rapport structurel archivé du
même SHA/runId et du même scope que le run agrégé est reprojeté dans
`architecture.structure` sans nouveau scan.
L'état du graphe architectural reste `NOT_MEASURED` si sa source n'est pas
disponible ; un rapport structurel d'un autre SHA, runId ou scope est refusé.

La couverture Web n’est déclarée disponible par cet audit que si
`apps/web/coverage/coverage-evidence.json` passe le validateur canonique, si
son `gitHead`, sa configuration, son empreinte de candidat et son résumé
convergent vers le SHA audité, et si le worktree permet cette vérification. Un
résumé présent sur disque ne constitue pas seul une preuve fraîche. Les
rapports mobile, Node et Python sont contrôlés séparément par leur preuve de
publication canonique, rattachée au même SHA et au même périmètre ; une preuve
absente, périmée ou produite depuis un worktree non propre reste
`EVIDENCE_UNVERIFIED` et ne signifie ni couverture nulle ni mesure exécutée.
Les références historiques non rejouées sont `UNVERIFIABLE_HISTORICAL_REFERENCE`.
