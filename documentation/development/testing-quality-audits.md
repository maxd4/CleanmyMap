# Audits et preuves CI

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — provenance et preuves d'audit.

## Export canonique des audits

### Dette active et qualification des findings

L’objectif permanent est de corriger les défauts actifs, historiques et
nouveaux. Une baseline et son ratchet protègent la non-régression. Un verdict
`PASS` peut coexister avec une dette active. Les seuils, baselines et politiques
de blocage restent ceux des contrôles natifs.

Chaque finding consolidé conserve son identifiant et sa provenance. La
qualification ajoute `baselineStatus`, `policyImpact`, `disposition`,
`ratchetViolation` et `justificationRef`. Une information indisponible reste
`UNKNOWN`, `UNCLASSIFIED` ou `null` selon le champ. Un finding non qualifié
reste actif. Les findings justifiés, faux positifs démontrés et signaux
explicitement informatifs restent consultables dans les rapports.

Les comparaisons natives établissent l’appartenance à une baseline. Les
justifications utilisent les registres existants et une identité précise.
Les entrées sans preuve suffisante restent à examiner. Les exceptions
orphelines, trop larges, dupliquées ou incomplètes sont signalées dans
`exceptionReviews`. Réexaminer une exception lorsque son occurrence ou son
contrat change. Une exclusion générale destinée à réduire les compteurs est
interdite.

Les findings du producteur structurel identifient le dossier dans `folder` et
gardent son chemin dans `locations` pour les sélections ciblées. Un finding qui
porte seulement sur un dossier expose `file: null` et
`informationStatus.file: NOT_APPLICABLE`; les exports JSON et CSV conservent le
dossier sans l’inclure dans `priorityFiles`. Les findings structurels qui
portent explicitement sur un fichier gardent leur attribution de fichier.

Les rapports natifs exposent `qualityQualifications` et `qualityDebt`.
La consolidation et les exports distinguent `debt`, `debtProgress`,
`exceptionReviews`, la politique et la complétude. `rawOccurrences` compte les
provenances et `raw` les identités consolidées. Les compteurs de dette portent
sur les findings observés, avec la complétude de leur mesure. La progression
globale reste indisponible sans instantané précédent compatible. Les
comparaisons natives disponibles sont conservées comme indications partielles
et une disparition de détection ne prouve pas à elle seule une correction.
Les qualifications figurent aussi dans le CSV et sont vérifiées avec les
compteurs JSON à l’ouverture du ZIP.

La consultation `report:quality-index -- --query` peut trier les findings avec
`--sort-by=priority|severity|policy-impact|baseline-status|disposition|origin|status|category|file`
et les regrouper avec `--group-by=priority|severity|policy-impact|baseline-status|disposition|origin|status|category|runtime`.
Le tri `priority` reprend uniquement `proposedPriority` du triage décisionnel
existant; sans candidat correspondant, la valeur est `NOT_ASSESSED`. Cette
priorité de correction reste une proposition distincte de `severity`/`level`
mesuré par le producteur. Une gravité non fournie vaut `NOT_MEASURED` et n’est
pas déduite du statut, de la catégorie ou de la priorité. `policyImpact`,
`baselineStatus`, `disposition` et `ratchetViolation` reprennent seulement les
qualifications présentes; les absences restent `UNKNOWN`, `UNCLASSIFIED` ou
`null`.

Le groupement compte toutes les findings correspondant aux filtres avant
pagination; la table détaillée peut rester paginée. Le tri détermine l’ordre
des lignes, sans supprimer une finding selon sa priorité ou sa qualification.
`baselineStatus` et `origin` donnent une classe nouvelle/historique lorsqu’elle
est établie; ils ne mesurent pas une durée ni une date de première détection.
La priorité proposée ne change aucun verdict, seuil, ratchet ou qualification
du producteur et n’est pas un score de risque ou d’effort.

### Contenu des archives qualité

Les ZIP qualité contiennent `manifest.json`, `README.md` et les preuves
natives disponibles à leurs chemins relatifs. Sous `audit-export/`,
`summary.md` présente les verdicts, limites, exclusions et répartitions.
`summary.json` fournit les compteurs correspondants, `findings.json` et
`findings.csv` les occurrences consolidées, et `producers.json` les statuts
des producteurs. Le manifeste indique le nombre de findings et leur
disponibilité. Les empreintes et les compteurs sont vérifiés à l’ouverture.

Une archive partielle conserve les erreurs et les preuves disponibles.
Lorsque `findingsAvailable` vaut `false`, le compteur vaut `null`.
Les catégories inconnues restent `UNKNOWN`. Les fichiers
prioritaires sont triés par nombre de findings, sans score de criticité.
Le CSV neutralise les cellules susceptibles d’être interprétées comme des
formules. Les journaux et contenus passent par la politique de rédaction
existante. Les limites de taille et omissions restent inscrites au manifeste.

La règle de déclenchement figure dans [AGENTS.md](../../AGENTS.md) R03.
Les commandes npm `audit:*` utilisent un lanceur commun. Dans une session Codex,
il exporte automatiquement le résultat vers
`artifacts/audit-exports/latest/<identité>.zip`. Hors session Codex,
`CMM_AUDIT_EXPORT=1` permet de demander explicitement un export.
Les commandes de découverte et les autotests restent sans export.

L’identité distingue la famille, l’opération ou le profil et les sélecteurs
significatifs. Les options de présentation `--json` et de verdict `--strict`
partagent la même identité. Par exemple, `quality-code-web.zip`,
`quality-code-mobile.zip` et `vercel-quota.zip` sont indépendants. Les autres
sélecteurs sont représentés par une empreinte stable dans le nom.

Le manifeste contient le SHA et l’état du checkout, la commande, les arguments,
la durée, le statut, le périmètre et les empreintes des fichiers inclus.
Les rapports disponibles, journaux, références et baselines sélectionnés
conservent leurs chemins relatifs. Les limites, omissions et métadonnées non
vérifiées sont signalées. Les contenus sensibles reconnus sont expurgés.
Les rapports natifs non structurés peuvent rester partiels.

Le rapport qualité final est enregistré explicitement par le producteur du
rapport. Le lanceur accepte les findings et producteurs à la racine d’un profil
ou dans `qualityOrchestration` pour un rapport global. Les rapports secondaires
ne remplacent jamais une consolidation absente ou invalide.

Les lectures sont bornées à 32 Mio par fichier et 96 Mio par export. Un rapport
indispensable absent, invalide ou trop volumineux rend l’export `PARTIAL`.
Le manifeste conserve la complétude source dans `sourceCompleteness` et
documente les limites, notamment `QUALITY_REPORT_SIZE_LIMIT`. Les omissions
de fichiers rendent également l’export partiel. Une liste vide avec
`findingsAvailable=false` indique une projection indisponible. Les compteurs,
les verdicts, les producteurs et les identifiants CSV/JSON sont vérifiés avant
le remplacement atomique de l’archive précédente.

Le lanceur vérifie le ZIP temporaire et son manifeste avant remplacement
atomique. Un résultat en échec remplace également le précédent lorsque
l’export est valide. Les preuves de réception et de CI restent dans leurs
emplacements d’origine. Les ZIP sont locaux et ne sont jamais versionnés.
En cas d’erreur d’export, la commande retourne un échec et conserve
l’archive précédente. Le message `AUDIT_EXPORT` fournit le chemin absolu,
la taille et le SHA-256 à reporter dans le bilan.

Les exports qualité ciblés identifient le profil et les sélecteurs demandés
normalisés. L’ordre, les doublons, les dossiers imbriqués et les options de
présentation ou de mesure ne modifient pas cette identité. Le corpus global
utilisé par un producteur reste distinct de la sélection demandée. Après
vérification du nouveau ZIP et de son exécution, les archives équivalentes
vérifiables sont remplacées, y compris les anciens noms. Les archives globales,
les autres sélections et les archives illisibles sont conservées. Un verdict de
politique `FAIL` peut être exporté et remplacer son équivalent si l’exécution
et l’export sont valides. `AUDIT_EXPORT_REPLACED` indique les archives retirées.

### QUALITY-03 — réception des audits

Pour les audits demandés dans ce chantier, utiliser les commandes npm
canoniques afin d’obtenir les archives décrites ci-dessus. Les ZIP facilitent
la transmission des preuves disponibles. La réception continue de dépendre
des contrats et validations strictes propres à chaque mesure.

## Points d’entrée des audits

Les familles exposent les moteurs existants avec une opération explicite. Les
options de l’opération suivent son nom, par exemple `--ref=<SHA>` pour les
audits fondés sur Git. Le lanceur borne chaque opération à dix minutes et
signale un dépassement par un code de sortie non nul.

## Découverte et contrat des résultats

```bash
npm run audit:quality -- --list --json
npm run audit:quality -- --help
npm run audit:vercel -- api-routes --json --strict
npm run audit:product -- surface --ref=HEAD --json --strict
```

La découverte expose les commandes, les profils, les producteurs, leurs
dépendances, leurs périmètres et leurs coûts relatifs. Les sélecteurs qualité
s’appliquent aux producteurs selon leur contrat. Une famille native refuse les
sélecteurs qu’elle ne sait pas appliquer. `--help` ne lance aucun moteur.
`--measure` demande une nouvelle mesure de duplication dans un plan qualité qui
l’inclut. Les autres preuves conservent leurs règles de fraîcheur et de portée.
Une sélection de duplication garde la projection de findings limitée aux
occurrences touchant les fichiers sélectionnés. La qualification `NEW` ou
`HISTORICAL` vient des empreintes et baselines natives validées avant cette
projection; les métriques et corpus agrégés restent hors de la sélection. Une
preuve canonique réutilisée doit repasser la validation de ses rapports,
baselines et justifications. Une mesure native valide les justifications des
corpus mesurés pour la sélection; une preuve réutilisée restitue les mêmes
qualifications après validation canonique. Le statut ciblé applique les
violations de fingerprint aux paires sélectionnées, conserve leurs partenaires
hors sélection et reste `PARTIAL` avec `globalAttestation: false`. Une preuve ou
justification invalide reste indisponible et n’est pas appliquée.

`--json` expose le contrat commun de la famille et conserve la sortie native dans
`native`. Pour les profils qualité, le contrat figure dans
`orchestration.contract` et dans le rapport persisté. Les manifestes des audits
qualité historiques portent également un champ `contract`. Le contrat indique
la commande exécutée, le SHA et l’arbre Git de HEAD, l’état du checkout, les
périmètres demandé et analysé, la durée, l’exécution, la conformité, la
complétude, la provenance, les findings, les exclusions et les limites. Un
checkout modifié ne constitue pas une attestation du seul arbre HEAD. Pour un
appel programmatique sans contexte de commande, `command` reste nul.

Les listes Vercel, la surface produit, les routes, les quiz, la documentation et
les sources plastiques disposent d’une adaptation structurée. Les sources plastiques absentes rendent la mesure
partielle, même lorsque le moteur natif termine avec le code `0`.
Les autres moteurs natifs conservent leurs formats et sont marqués `UNVERIFIED`
tant que leur sortie ne fournit pas de contrat de mesure vérifié. Le mode
`--strict` refuse ces résultats, même si le processus natif a réussi. Le code
de sortie normal reflète l’exécution native. Pour la surface produit, le mode
strict applique aussi les erreurs d’invariant. Une liste Vercel est une mesure
informative sans politique de conformité. Les sélecteurs globaux ne sont pas
transmis à un moteur qui les ignorerait.

Les dépendances d’un plan qualité sont exécutées une seule fois et leurs
résultats sont transmis aux consommateurs. Les preuves existantes ne sont
réutilisées que selon les vérifications propres au producteur. Une preuve
absente, périmée ou partielle laisse la réception incomplète. Les sorties
spécialisées restent disponibles auprès de leurs moteurs propriétaires.

| Famille | Opérations principales |
| --- | --- |
| `npm run audit:quality -- <profil-ou-producteur>` | Profils et producteurs du catalogue, dont `documentation`, `architecture`, `top-heavy` et `dead-code` |
| `npm run audit:repository -- <opération>` | `architecture`, `import-graph`, `modularity`, `documentation`, `route-drift`, `dead-code`, `heavy-files`, `tree`, `tree-self-test` |
| `npm run audit:vercel -- <opération>` | `api-routes`, `dynamic-pages`, `force-dynamic`, `revalidate-zero`, `no-store`, `cookies`, `headers`, `auth`, `heavy-imports`, `polling`, `external-fetches`, `quota`, `ci` |
| `npm run audit:supabase -- <opération>` | `quota`, `migration-trees` |
| `npm run audit:security -- clerk-supabase` | Audit des projections Clerk/Supabase |
| `npm run audit:product -- surface` | Inventaire et audit de surface produit |
| `npm run audit:science -- <opération>` | `quiz-quality`, `quiz-sources`, `plastic-origins` |
| `npm run audit:gitnexus` | Index GitNexus, avec `audit:gitnexus:cycles` pour les cycles selon la politique applicable |

Le profil qualité applique les contrats de ses producteurs. Le rapport
architectural, le graphe d’imports et le radar de modularité gardent leurs
sorties propres. Le radar `heavy-files` reste informatif et partage la mesure
de taille avec le contrôle `quality:top-heavy`. `audit:repository -- route-drift`
produit la revue des routes, tandis que `check:pages-site-drift` applique le
contrôle strict. Le diagnostic `dead-code` expose Knip directement et
`quality:dead-code` applique le ratchet canonique.

Les rapports locaux peuvent être générés par les audits. Les écritures dans les
sources suivies utilisent des commandes explicites, notamment
`data:plastic-origins:export`, `report:modularity:write` et
`report:product-surface:write`. La mise à jour du baseline Vercel utilise
`quality:vercel-quota:write-baseline`. Les contrôles d’invariants gardent leur
entrée `check:*`, dont `check:vercel-quota`.
L’audit `audit:vercel -- quota` affiche les écarts sans appliquer le verdict
bloquant du contrôle de quota.

## Audits qualité et artefacts locaux

Le runner borné `scripts/audits/run-quality-audit.mjs` orchestre les engines
existants sans recopier leurs algorithmes :

```bash
npm run audit:quality -- dead-code
npm run audit:quality -- duplication
npm run audit:quality -- top-heavy
npm run audit:quality -- complexity
npm run audit:quality -- cycles
npm run audit:quality -- maintainability
npm run audit:quality -- type-safety
npm run audit:quality -- hotspots
npm run audit:quality -- testability
npm run quality:structure -- --dry-run
npm run audit:quality -- structure
npm run audit:quality -- coverage
npm run audit:quality -- ui-density --scope=web
npm run audit:quality -- ui-density --scope=mobile
npm run audit:quality -- ui-density --scope=all
npm run audit:quality -- all
npm run audit:quality -- all --scope=web
npm run audit:quality -- all --scope=mobile
```

## Profils et producteurs (CURRENT)

### Matrice d’applicabilité des fichiers

`scope-integrity` expose par fichier les inclusions configurées, les exclusions
et les mesures disponibles. `CONFIGURATION_ONLY` et `NOT_MEASURED` ne prouvent
aucune exécution. Le scope `sql` sélectionne les fichiers SQL, y compris les
migrations. Les contrôles de preuve SQL concernent les tests répertoriés par
`inventorySqlProofs`, et les migrations gardent leurs contrôles de préflight et
d’historique. Une preuve d’inventaire SQL ne remplace pas un replay attesté.

| Catégorie | Avant | Après et contrôles applicables |
|---|---|---|
| Web `src` et instrumentation racine | Les fichiers d’instrumentation racine échappaient au lint et au type-safety | Type-safety et lint incluent les deux fichiers d’instrumentation. Complexité, maintenabilité, graphe et couverture conservent leurs corpus natifs. Type-safety et lint exposent leur configuration. |
| Mobile | Même absence de projection explicite | Type-safety, lint, contrôles de code et couverture Mobile selon leurs politiques. |
| Node, scripts et code partagé | Certains contrats sous Supabase sont classés PostgreSQL | Les scripts Node conservent leurs contrôles de code, tests et couverture configurés. Le typage ESLint des applications reste limité à Web et Mobile. La classification des contrats TypeScript sous Supabase reste à corriger. |
| Python | Couverture et contrôles dédiés | Politiques Python de couverture, tests et duplication. Les règles TypeScript ne s’appliquent pas. |
| SQL | Scope d’intégrité SQL inaccessible et confusion possible avec les tests JS | `--scope=sql` expose les migrations et tests. Les tests inscrits utilisent les preuves pgTAP, contrat ou concurrence de leur owner. Les migrations historiques suivent les protections de publication. |
| Tests et fixtures | Sélections propres aux runners | Vitest Web inclut les contrats de migration sous `supabase/migration-contracts` et leur sélection de validation suit le registre des migrations. Les tests Mobile, Node, Python et E2E gardent leurs runners respectifs. Les fixtures suivent les règles de corpus et ne sont pas assimilées à du runtime. |
| Documentation | Contrôles documentaires dédiés | Gouvernance, maintenabilité et références documentaires selon leur périmètre. Les métriques de code typé ne s’appliquent pas. |
| Configurations, données statiques, ressources | Contrôles de propriétaire et règles de nommage applicables | Gouvernance de configuration et contrôles natifs des consommateurs. Les données et ressources sans analyseur applicable restent hors métriques de code. Les sélections de duplication suivent leurs corpus déclarés. |
| Générés et déclarations | Exclusions propres aux producteurs | La couverture exclut les générés et déclarations selon sa politique. Les autres contrôles gardent leurs règles propres. Les statuts configurés de lint et type-safety nécessitent une mesure pour confirmer l’inclusion effective. |

Un nouveau fichier exécutable sans runtime reconnu produit
`UNCLASSIFIED_SOURCE_RUNTIME`, même si le nommage l’accepte. Un nouveau runtime
ou une racine partagée nécessite un owner explicite avant de prétendre à une
couverture. Les contrôles de graphe et de duplication conservent leurs corpus
transversaux. Les exclusions légitimes et les preuves indisponibles restent
visibles dans le rapport de scope.

Les corpus de duplication restent définis par la politique native et le
classificateur canonique partagé. Les modules TypeScript exécutables dans les
répertoires `data` consommés à l’exécution sont affectés au corpus `runtime`,
indépendamment du nom du dossier. Les modules statiques et fixtures reconnus
restent dans `fixtures/data`; les tests, y compris les contrats TypeScript de
`supabase/migration-contracts`, restent dans `tests`. Les racines runtime
incluent les points d’entrée Web `instrumentation.ts` et
`instrumentation-client.ts`, ainsi que les outils exécutables de `scripts/data`.
Les outils exécutables `apps/mobile/scripts` sont du runtime Node; les sélecteurs
de complexité, maintenabilité et Knip incluent les sources CJS, MJS, JS, JSX, TS
et TSX applicables. Les modules runtime ne sont pas aussi classés `fixtures/data`.
La correction des règles de corpus conserve les empreintes de clones et la
baseline de métriques historique; les paramètres de détection et seuils ne
changent pas. `scope-integrity` signale toujours les catégories incompatibles
et omissions réelles.

`npm run audit:quality -- <profil>` sélectionne les diagnostics généraux dans
[`quality-audit-catalog.mjs`](../../scripts/audits/quality-audit-catalog.mjs).
Ce catalogue définit les producteurs, dépendances, périmètres, coûts, politiques
et sources de preuve. `all` sélectionne automatiquement tous les producteurs
généraux publics. Les commandes unitaires et `coverage-duplication` restent
disponibles. Les audits métier, appels distants et mutations de données restent
hors de ce catalogue.

| Profil | Diagnostics |
|---|---|
| `all` | Union des diagnostics généraux et projections conjointes |
| `architecture` | Classification, nommage, chemins, graphe, frontières, cycles, structure, modularité, top-heavy |
| `code` | Nommage, dead code, duplication, complexité, maintenabilité, typage, cycles, top-heavy |
| `testing` | Couverture, duplication, tests identiques, métriques des modules, mutation, testabilité et rapport conjoint |
| `debt` | Hotspots, modularité, testabilité, documentation et priorisation |
| `integrity` | Périmètres, chemins, nommage, gouvernance, références et routes |
| `documentation` | Maintenabilité, gouvernance, références et routes |
| `ui` | Densité des interfaces, complexité et maintenabilité |
| `changed` | Diagnostics applicables aux changements Git |

```bash
npm run audit:quality -- architecture --scope=web
npm run audit:quality -- testing --files=apps/web/src/example.ts --json
npm run audit:quality -- changed --base-ref=origin/main
npm run audit:quality -- coverage-duplication --scope=mobile
npm run audit:quality -- all --dir=apps/web/src/lib/actions
npm run audit:quality -- code --dir=apps/web/src/lib/actions --dir=apps/mobile/src
npm run audit:quality -- testing --dir=scripts --files=apps/web/src/example.test.ts
```

Les sélecteurs acceptent `--scope=all|web|mobile|node|python|sql`,
`--files=...`, `--dir=...`, `--base-ref=...`, `--changed`, `--measure`, `--strict` et
`--json`. `--base-ref` sélectionne le diff depuis cette référence.
`--changed` utilise HEAD par défaut. Les fichiers explicites et le diff sont intersectés. Une sélection vide
ne déclenche aucun scan. Les contrôles dont la politique porte sur le dépôt
entier conservent leur périmètre et leur résultat de politique. La projection
des findings tient compte des fichiers sélectionnés. Les fichiers modifiés
sont lus dans le checkout pour le nommage et les tests identiques. Les autres
producteurs indiquent leur provenance propre.

`--dir` est répétable et sélectionne récursivement les fichiers suivis et les
fichiers locaux non ignorés du checkout. Les dossiers et `--files` sont réunis
avant application du runtime et du diff Git. Les chevauchements sont dédupliqués.
Les chemins relatifs acceptent les séparateurs Windows et Linux. Les chemins
absolus, traversées et liens symboliques sont refusés. Un dossier inexistant
ou un chemin non répertoire provoque une erreur. Les dossiers vides, hors
runtime ou sans changement sont signalés dans `selection.directorySelections`.
Une sélection vide ne lance aucun producteur global. Les exclusions par
producteur figurent dans `selectionContract.applicable`.

Les manifestes et exports conservent les dossiers demandés et les fichiers
sélectionnés. Les producteurs globaux conservent leur corpus et leur politique
native. Les findings de frontières et de structure sont restitués lorsqu’ils
concernent un fichier sélectionné, un voisin ou un dossier parent pertinent.
Le statut local d’une politique globale reste non évalué. `--dir` sur le Quality
Index consulte les résultats existants et ne lance aucune analyse.

Chaque producteur expose `analysisScope`. `SELECTED_FILES` indique les fichiers
applicables transmis au moteur et, lorsque le moteur fournit cet inventaire,
`measuredFiles`. `SCOPE` désigne une exécution sur le périmètre du producteur.
`GLOBAL` indique le périmètre réellement utilisé pour la politique ou les
entrées du producteur. Avec une sélection, ses findings peuvent être projetés
sur les fichiers sélectionnés, tandis que son verdict reste global. Le graphe
dépendances Web et Mobile est construit sur le snapshot Git complet des deux
surfaces pour conserver les imports et cycles qui traversent la sélection.
Les producteurs dépendant de ce graphe conservent ce contexte. `readProvenance`
précise la source de lecture et les exclusions portent un motif explicite.
Pour une sélection locale, les fichiers absents du graphe ou différents du
snapshot Git sont signalés dans `unmeasuredFiles`. Une mesure concernée reste
`PARTIAL` lorsque le moteur ne les a pas analysés dans leur version locale.
`selection.excluded` distingue les chemins absents, inchangés et hors runtime.

Le rapport expose aussi `selectionContract` par producteur. `requested` conserve
les options reçues, `applicable` décrit leur intersection avec les sources du
producteur, `analyzed` indique le mode et les fichiers effectivement mesurés
lorsque le moteur les fournit. `referenceCorpus` nomme le contexte nécessaire
et `findings` indique la projection de restitution. Une liste de fichiers
`null` signifie que le moteur ne fournit pas cet inventaire. Les findings sans
chemin restent visibles à l’échelle globale. Les politiques globales gardent
leur verdict natif, même si la projection locale ne contient aucun finding.

| Famille | Analyse et corpus | Restitution |
|---|---|---|
| Moteurs par fichier | Sources applicables sélectionnées, avec le contexte natif du moteur, notamment les projets TypeScript | Fichiers sélectionnés ou runtime demandé |
| Graphe, frontières, cycles et structure | Graphe Git complet Web et Mobile, y compris les voisins hors sélection | Projection des chemins concernés, politique native conservée |
| Dead code et duplication | Graphe Knip ou corpus de clones requis par le moteur global | Projection des occurrences sur les chemins demandés |
| Couverture et rapport conjoint | Rapports de couverture attestés et résultats de duplication disponibles | Périmètre des rapports et projection des findings, sans lancer de campagne globale implicite |
| Tests identiques | Tests sélectionnés comparés aux pairs historiques pertinents | Findings des tests sélectionnés |
| Nommage et intégrité des chemins | Registre d’exceptions contrôlé sur le corpus du dépôt correspondant à la provenance du producteur | Findings sélectionnés, réexamens du registre à portée globale |
| Gouvernance documentaire, références et hygiène racine | Corpus du dépôt | Findings globaux en sélection de runtime, projection en sélection explicite de fichiers |

`--base-ref` compare la référence au checkout, y compris les modifications
indexées, non indexées et les fichiers non suivis non ignorés. Les suppressions
et anciennes destinations de renommage sont indiquées dans `selection.excluded`
avec leur motif, et les nouvelles destinations sont sélectionnées si applicables.
Un chemin explicite absent ou un conflit Git rend la sélection incomplète.
`--measure` autorise la mesure de duplication lorsqu’elle fait partie du plan.
Les métadonnées de sélection ne transforment pas les lectures du checkout en
preuves du seul SHA Git.

Une exception de nommage est déclarée `ORPHANED` uniquement après recherche
de sa violation dans le corpus du dépôt. Une sélection ciblée conserve les
réexamens globaux du registre, y compris les doublons et exceptions incomplètes.
Le contrôle d’intégrité des chemins conserve son analyse globale et son verdict
de politique. Les findings restitués restent soumis à la sélection.

Top-heavy et complexité mesurent les fichiers `.ts` et `.tsx` sous
`apps/web/src` et `apps/mobile`. Le runtime Node est applicable uniquement aux
fichiers situés sous ces racines et classés Node. Le typage accepte aussi
`.mts` et `.cts` dans ces racines. La maintenabilité accepte les sources
canoniques `.ts`, `.tsx` et `.mjs` des deux applications et de `scripts/`.
La densité UI accepte les sources JSX/TSX applicatives hors tests, stories,
fixtures et répertoires générés. Pour ces moteurs, `--files` et `--changed`
lisent les sources sélectionnées du checkout. Les politiques de complexité
conservent leurs règles de comparaison aux changements et à la baseline.
Python et SQL restent hors de ces moteurs. Les preuves de couverture disposent
de scopes Web, Mobile, Node et Python, et peuvent être absentes ou périmées.

Par défaut, couverture, duplication attestée, métriques de modules et mutation
réutilisent les preuves disponibles. `--measure` autorise les producteurs ciblés
de couverture et la mesure de duplication pour les profils concernés. La
campagne de mutation garde son entrée spécialisée `quality:mutation` et son
périmètre borné. Les suspensions V8 et E2E restent applicables. Une preuve absente,
incompatible ou périmée reste `NOT_MEASURED`, `PARTIAL` ou `STALE`. Une exclusion
porte sa justification. `--strict` retourne un code non nul si la complétude
n'est pas acquise.

Une dépendance manquante, périmée ou partielle limite la mesure de ses
consommateurs. Une exclusion sans raison reste `NOT_MEASURED`. Les erreurs
d'exécution et les échecs de politique restent distincts. Hors `--strict`, un
résultat incomplet sans échec de politique ou d'exécution peut sortir avec le
code zéro. Le rapport conserve alors `PARTIAL` et `NOT_MEASURED` pour le verdict
de politique lorsqu'aucun échec de politique n'a été constaté. En mode strict,
ce même résultat sort avec un code non nul. Les manifestes distinguent aussi
`PARTIAL` et `NOT_MEASURED` d'une mesure valide.

Les métriques de modules exigent le SHA source et des compteurs de domaines
exploitables. La mutation exige une provenance de candidat exacte et un rapport
de mutants exploitable. Des résultats de mutants incomplets restent `PARTIAL`.
Les signaux UI, avertissements de couverture et anomalies des producteurs sont
conservés dans la consolidation avec leur provenance.

Le moteur résout les dépendances avant les consommateurs et exécute chaque
producteur une fois par run. Le rapport distingue complétude, résultat des
politiques et succès d'exécution. Il conserve les sources des findings
regroupés et les durées des producteurs. Les artefacts sont liés au SHA et au
run sous `artifacts/quality-audits/<SHA>/`. L'agrégat `all` et son index
`quality-file-index` exposent la consolidation. Une analyse du checkout reste
une observation `WORKTREE_LIVE` lorsqu'elle ne peut être attribuée au SHA.
La réception de lot conserve son entrée `check:reception`. Les suspensions et
baselines existantes restent inchangées.

Le catalogue distingue les dépendances requises des entrées `afterIfPlanned`.
La couverture consomme le résultat de duplication lorsqu’il fait déjà partie
du plan. Une demande de couverture seule ne lance pas la duplication. Un échec
technique de duplication laisse la couverture indépendante disponible et rend
la preuve de duplication indisponible. Le consommateur qui exige les deux
résultats conserve son échec de dépendance.

Les producteurs partagent l’inventaire et la sélection pendant un seul run.
L’intégrité des chemins conserve son analyse globale et projette les violations
sur la sélection. Le nommage réutilise ses violations pour la revue des
exceptions uniquement si les corpus sélectionné et de référence coïncident.
Ces données en mémoire ne sont pas conservées entre deux runs. Les résultats
persistés de Knip et du graphe suivent les contrôles d’identité décrits ci-dessous.
Type-safety conserve ses lots et ses limites propres. Les projections de
duplication conservent leurs preuves et leurs statuts indépendants.

Les producteurs exposent aussi les compteurs RSS du parent et son maximum
depuis le démarrage du processus. Pour Knip, le processus enfant est mesuré
par échantillonnage de son arbre de processus. Le pic observé peut manquer
un pic bref et reste absent si le système ne fournit pas la mesure.

Le cache local sous `artifacts/quality-analysis-cache/` conserve le graphe
Git et le rapport brut Knip. Les métadonnées `cache` indiquent le résultat
de la recherche, la durée et la provenance. La clé inclut la référence Git,
les octets pertinents du checkout, les scripts, les configurations et les
dépendances installées. Une identité indisponible ou un cache corrompu
déclenche un calcul. Le rapport Knip reste `WORKTREE_LIVE`. Le cache ne
constitue aucune attestation du seul SHA Git. La vérification des octets
des dépendances peut coûter du temps et désactive la réutilisation lorsque
ses limites d’inventaire sont atteintes. Définir `CMM_QUALITY_CACHE=0`
pour recalculer les analyses sans réutilisation.

## Exécution et artefacts actuels (CURRENT)

### Provenance, sélection et cache

Pour diagnostiquer la mémoire d'une exécution complète, définir
`CMM_QUALITY_AUDIT_MEMORY=1`. Le runner échantillonne le RSS, le heap et la
mémoire externe pendant chaque moteur, sérialisation de rapport, agrégat et
projection d'index, puis journalise les pics observés et les deltas.
Si Node s'arrête pendant une phase, son dernier marqueur
`QUALITY_AUDIT_PHASE_START` localise l'étape active. Ces compteurs ne changent
pas la limite mémoire configurée.

Le sélecteur `--scope=web|mobile|all` est commun aux audits applicatifs.
Web et Mobile restent des rapports attribuables séparément ; `all` conserve le
verdict monorepo historique. Les engines qui lisent une baseline monorepo ou
un graphe transversal conservent cette portée dans `transverse`/`roots` et ne
fabriquent pas de baseline applicative par simple filtrage. Les catégories
scripts, E2E, documentation, vendored et infrastructure commune sont donc
signalées comme transversales dans les projections, sans être comptées deux
fois dans Web ou Mobile.

Les audits capturent immédiatement `auditedHead` et peuvent démarrer dans un
checkout dirty, avec des fichiers untracked, des commits locaux non publiés,
`HEAD != origin/main` ou un autre writer actif. Aucun de ces états ne bloque
le runner ni la lecture offline d’un finding historique. `manifest.json`
conserve le couple `auditedHead`/`runId`, le statut de chaque engine, la
provenance de lecture et la classe du résultat : `COMMITTED_SNAPSHOT` pour un
arbre Git immuable explicitement ciblé, `WORKTREE_LIVE` pour le checkout
courant, `FAILURE` pour un échec et `SKIPPED_BY_POLICY` pour un contrôle non
exécuté. La classe `MEASURED` décrit un résultat produit par le moteur ; elle
ne constitue pas une preuve de publication ni une attestation de propreté du
checkout.

Les artefacts locaux régénérables sont écrits sous

Sous `artifacts/quality-audits/<auditedHead>/`, les sorties plates sont liées au même `runId`.

| Artefact | Contenu |
| --- | --- |
| `<audit>--<runId>--manifest.json` | Provenance, statut, identité du run |
| `<audit>--<runId>--report.json` | Résultat brut de la gate |
| `<audit>--<runId>--summary.md` | Projection lisible |
| `quality-index--<runId>--{index.json,summary.md,bundle.zip}` | Projection du run all, liée à son manifeste valide |

Le verrou borné commun coordonne marqueurs, inventaire, migration et rétention. Seul un owner du même hôte
démontré absent est récupérable. Conserver les trois SHA récents et le dernier all complet, même FAIL ; les
propriétaires ambigus, liens, collisions, archives ou projections orphelines protègent le SHA entier avec
diagnostic. Aucun ZIP système hors dossier SHA. Le radar exige les cinq manifestes et rapports du même
SHA/runId, sinon NOT_MEASURED. Une sortie locale ne prouve pas PUSH_CANDIDATE/FULL ; aucun audit ne modifie
les baselines, seuils ou justifications. `attentionRequired: false` ne prouve pas l’absence de dette
historique.

### Maintenabilité, typage et hotspots

Les audits auxiliaires restent non bloquants et ne modifient pas les verdicts
des cinq gates historiques. `maintainability` distingue la complexité
cognitive, les défauts locaux et leurs relations avec la complexité
cyclomatique et la longueur de fonction. `type-safety` sépare strictement les
findings `TYPE_SAFETY` et `ASYNC_SAFETY`, sans double comptage dans l'index.
Les analyses typées Web et Mobile utilisent des workers bornés qui conservent
les programmes du parseur entre quatre lots au maximum. Le budget RSS est fixé
au début de l'audit à 90 % de la mémoire libre, plafonné à 4 Gio, avec un
minimum de 256 Mio. Le tas V8 est limité à 85 % de ce budget. La taille des
lots est plafonnée à 256 fichiers et réduite selon ce budget. Un worker qui
atteint le budget RSS est recyclé après son lot courant. Une erreur explicite
de mémoire déclenche une réduction de la taille des lots, jusqu'à un fichier.
Un programme TypeScript peut dépasser le budget RSS pendant son initialisation.
Les rapports exposent les durées, les pics RSS par processus, les reprises et
les initialisations de programmes observées. La durée du premier parsing d'un
programme inclut son initialisation. Les règles et la couverture typées restent
identiques.
La couverture maintenabilité inclut les fichiers `.ts`/`.tsx` des racines Web et
mobile ainsi que les `.mjs` sous `scripts/`. Les scripts sont mesurés à titre
informatif par le même moteur ESLint/SonarJS, sans extension du ratchet
historique `quality:complexity` ni modification d'une baseline. Le rapport
conserve `sourceRoots`, l'engine et sa version, les identités de fonctions, les
lignes et les diagnostics. `maintainabilityStatuses` distingue explicitement
`PRESENT` de `NOT_MEASURED` pour un type hors périmètre ou un parseur invalide ;
un fichier non couvert n'est donc jamais interprété comme un PASS.
Le rapport `maintainability` contient aussi `controlFlowProfiles`, une mesure
descriptive AST par fonction. Elle réutilise exactement l'identité v2, les
lignes de début/fin et le fichier des métriques de complexité ; son champ
`relation` rapproche donc, lorsque la preuve existe, la complexité cyclomatique
et la longueur de fonction sans les recalculer. Le profil compte précisément :

- un `if` par `IfStatement` (un `else if` est donc un second `if` ; `else` seul
  ne compte pas) ;
- un `switch` par `SwitchStatement`, puis un point par `CaseClause` ou
  `DefaultClause` ;
- un point pour chaque boucle `ForStatement`, `ForInStatement`,
  `ForOfStatement`, `WhileStatement` ou `DoStatement` ;
- un point par `ConditionalExpression` (ternaire) et par `CatchClause` ;
- un point pour chacun des opérateurs courts `&&`, `||` et `??` représentés par
  un `BinaryExpression`.

La profondeur augmente lorsqu'un de ces nœuds est rencontré dans le sous-arbre
d'un autre point de décision. `nestedDecisionCount` compte les décisions de
profondeur supérieure à un. La distribution est calculée pour chaque instruction
directe du bloc de fonction (ou pour le corps expression d'une arrow function) ;
les fonctions imbriquées sont profilées séparément et ne gonflent pas le profil
du parent. `busiestSubtree` est le sous-arbre qui contient le plus de décisions,
départagé par sa position source. Les lignes, les locations, les catégories et
les ordres sont déterministes. Un type de fichier non supporté ou une erreur de
parse reste `NOT_MEASURED`. Cette mesure ne reproduit pas CodeScene, n'ajoute
aucun seuil, score, coût futur ou gate, et ne crée pas de candidat décisionnel
sans un finding existant.
Une exception `fire-and-forget` exige à la fois une justification locale et
une expression AST commençant par `void`; le commentaire seul ne neutralise
pas une promesse flottante. Les suppressions ESLint justifiées sont reconnues
uniquement après extraction de leur justification explicite. `hotspots` mesure
l'activité Git du SHA audité
sur une fenêtre de 180 jours, les changements substantiels à partir de 20
lignes et l'activité élevée à partir de 5 commits ; ces seuils sont
descriptifs, sans ratchet ni score global opaque. Il corrèle activité, dette
structurelle, métriques de taille/complexité et couplage architectural quand la
preuve existe, tandis que la récurrence multi-run reste `NOT_MEASURED` sans
série attribuable. Le rapport sépare `trackedFilesExamined` (fichiers suivis
examinés), `filesReported` (lignes détaillées effectivement publiées),
`highActivityFiles`, `hotspotCandidates` et `structuralDebtFiles`. Une métrique
`functionLength` ne devient un signal de dette que si elle dépasse la cible
applicable de la politique de complexité ou si un finding `functionLength`
existe déjà. Sans rapports structurels exploitables, l'activité reste mesurée
mais la dette est `NOT_MEASURED`; `NONE` est réservé à une absence prouvée par
un ensemble complet de rapports exploitables. `testability` réutilise uniquement les métriques de modules,
couvertures et rapports de mutation attribuables au SHA exact ; l'absence,
l'obsolescence ou la non-attribution d'une preuve reste `NOT_MEASURED` et aucun
runner de test n'est relancé par l'audit.

### Structure et résolution des imports

`structure` réutilise `folderMeasures`, les chemins sources directs/récursifs
et les arêtes locales de `architecture-audit.mjs` pour décrire profondeur,
concentration, préfixes fonctionnels et relations d'import. Les signaux `15`/
`25` fichiers directs, `>75 %` de concentration sur au moins `8` fichiers
récursifs et la diversité fonctionnelle restent descriptifs ; la revue exige
plusieurs familles concordantes et n'est jamais une recommandation de
réorganisation fondée sur le seul nombre de fichiers. Les conventions Next.js
et Expo, assets, migrations, vendor et fichiers générés sont hors décision.
Le rapport reste `PASS` non bloquant et expose ses chemins et métriques.

Le même `collectImportGraph` extrait les imports via l'AST TypeScript et
détaille chaque import local non résolu avec
son fichier, sa ligne, son spécificateur et son scope (`web`, `mobile` ou
`scripts`). Chaque cas est classé `BROKEN_REFERENCE`,
`EXPECTED_EXTERNAL_OR_ASSET`, `RESOLVER_LIMITATION` ou `NOT_MEASURED`, avec une
raison et un chemin candidat lorsque ces éléments sont établis. L'alias `@/`
est résolu selon le `tsconfig` Web, et les fixtures utilisent leur `tsconfig`
imbriqué. Mobile réutilise le `tsconfig` Expo ; un alias absent ou un candidat
de suffixe `.ios`, `.android` ou `.native` reste une limite de résolution tant
que le contexte Metro ne tranche pas. Les scripts suivent le `tsconfig` le plus
proche lorsqu'il existe ; sans config, un import ESM Node doit nommer son
extension. Les imports de ressources existantes hors graphe de code sont
`EXPECTED_EXTERNAL_OR_ASSET`. Les sorties générées ou de build ne sont pas
déclarées cassées sans preuve. Les sources sous `fixtures/` et les fichiers dont
l'AST porte des diagnostics restent `NOT_MEASURED` pour la résolution runtime.
Le résumé CLI expose les compteurs et des exemples ; le
détail reste dans `imports.unresolvedImportAudit`. Cette dimension est
descriptive : elle ne corrige aucun import, n'ajoute aucune exclusion ni gate et
ne change pas les champs existants du graphe ou leurs projections Quality Index.

### Couverture et duplication

`coverage` est une projection auxiliaire rapide et non bloquante : elle
réutilise les rapports existants Web, mobile, Node et Python après validation
en lecture seule, sans relancer Vitest, c8, pytest, Stryker ou les cinq
scanners. Elle conserve séparément `statements`, `branches`, `functions` et
`lines`, distingue `MEASURED`, `NOT_MEASURED`, `STALE_EVIDENCE`,
`EVIDENCE_UNVERIFIED` et `MEASUREMENT_FAILED`, et classe les branches LCOV
`BRDA` non couvertes par scope, fichier, ligne, bloc et branche. Cobertura est
agrégé à partir des conditions de branche réellement présentes ; aucune nature
de condition n'est inférée. Une alerte informative est émise strictement sous
80 % pour une métrique vérifiée et strictement au-dessus de 3 % pour la
duplication. Les valeurs exactes 80 % et 3 % restent propres ; aucun de ces
seuils ne modifie les verdicts, baselines, ratchets ou règles de publication
des cinq gates. Les rapports absents ou non attribuables produisent un
diagnostic de disponibilité, jamais une couverture à 0 %. Le rapport de
duplication est réutilisé quand il existe déjà dans le même run ; `jscpd` n'est
pas relancé.

### Densité des interfaces

`ui-density` est un auxiliaire descriptif fondé sur l'AST TypeScript des JSX/TSX
du SHA audité. Il produit le triplet habituel JSON/manifest/Markdown et peut
être lancé sur `web`, `mobile` ou `all`. Le rapport détaille les textes statiques
par composant et zone, les paragraphes et aides de champs longs, les répétitions,
les termes internes, les blocs de texte avant un candidat d'action principale et
la densité secondaire relative aux titres, données et actions. Les signaux sont
classés `P1_REVIEW`, `P2_REVIEW` ou `P3_REVIEW` selon les heuristiques suivantes :

| Signal de revue | Heuristique indicative |
| --- | --- |
| Paragraphe long | Dès 240 caractères ; priorité P1 à partir de 460 |
| Aide de champ longue | `helperText`/`hint` dès 140 caractères ; priorité P1 à partir de 220 |
| Plusieurs blocs avant une action | Au moins deux blocs statiques de 40 caractères avant le premier bouton ou composant explicitement marqué `primary`/`important` ; c'est un candidat heuristique |
| Description répétée | Description, sous-titre ou aide identique d'au moins 48 caractères, répétée dans le composant |
| Réserve générique répétée | Phrase générique reconnue présente plusieurs fois dans le composant |
| Terme interne visible | Au moins une occurrence statique ; priorité P1 à partir de trois occurrences |
| Densité secondaire relative | Au moins 300 caractères secondaires et ratio d'au moins 3:1 sur titres, données et actions statiques |
| Volume statique | Au moins 1 200 caractères statiques non protégés dans un composant |

Ces seuils heuristiques n'ajoutent ni baseline ni ratchet ni verdict qualité.
Les surfaces sont classées séparément en transactionnelles, pédagogiques,
méthodologiques, légales ou générales. Les signaux de longueur et de densité ne
sont pas émis automatiquement pour les surfaces légales, pédagogiques et
méthodologiques. Les paragraphes et aides avec des termes de sécurité,
d'accessibilité, d'erreur ou d'obligation restent dans les métriques, mais sont
exclus des signaux de longueur et de volume.

Les classes statiques `sr-only` excluent leur texte du total visible et des
signaux ; ce volume est rapporté séparément comme texte réservé aux lecteurs
d'écran. Les classes responsive telles que `sr-only sm:not-sr-only` restent
comptées, car leur contenu est visible à certains seuils. Les routes françaises
de confidentialité sont classées comme surfaces légales. Un échec du scan
global est compté comme un échec de mesure, distinct du nombre de fichiers
présents ou non mesurés ; il conserve son statut non bloquant et appelle une
revue explicite dans le Quality Index.

Les vues Mobile encapsulées dans `SectionContent visible={...}` sont signalées
comme emplacements conditionnels non mesurés. Leur texte n'est pas additionné
au volume visible simultanément du composant parent ; le détecteur ne déduit
pas quelle section est active à l'exécution.

Les extraits JSX décodent les références de caractères usuelles et chaque signal
porte une ligne de navigation dans son fichier, avec la ligne du composant en
repli lorsqu'une heuristique ne pointe pas un bloc précis.

La qualification est faite sur le parcours et l’état réellement concernés; le
rang heuristique ne vaut pas constat de défaut. Conserver une explication avant
une action lorsque le texte établit une permission, une condition de réussite,
une limite de mesure, un état d’erreur, une obligation de consentement ou une
reprise sûre. Une densité secondaire reste justifiée lorsque ces éléments sont
nécessaires pour saisir, vérifier ou interpréter les données d’un formulaire,
d’un calcul scientifique, d’un outil d’administration ou d’un document
imprimable. Réduire les répétitions et le jargon d’implémentation dans ces
surfaces sans déplacer une obligation, une incertitude ou une aide nécessaire
dans un disclosure fermé.

Qualifications vérifiées lors du lot QUALITY-17 :

- `apps/mobile/features/account/account.tsx` regroupe dans un même composant
  plusieurs sections contrôlées par `SectionContent visible={...}`. Une seule
  section est affichée selon le choix courant; le volume agrégé de l’AST ne
  représente donc pas le texte visible simultanément. Les tests
  `apps/mobile/tests/account-screen-runtime.test.tsx` vérifient le parcours de
  navigation. Ce signal reste une limite de mesure documentée, pas une raison
  générale d’ignorer les volumes Mobile.
- Les sorties imprimables `apps/web/src/app/(app)/prints/brigade-verte/page.tsx`
  et `apps/web/src/app/(app)/prints/report/page.tsx`, ainsi que les mesures de
  `apps/web/src/components/admin/quiz-pedagogical-metrics-panel.tsx`, présentent
  plusieurs résultats, unités et limites dont la lecture complète est utile à
  la vérification ou à l’apprentissage. La densité doit être relue avec le
  support de destination en tête; aucune donnée ou réserve méthodologique ne
  doit être supprimée pour diminuer le compteur.
- Les avis de
  `apps/web/src/app/signaler-contenu-illicite/page.tsx` et
  `apps/web/src/components/profil/engagement/engagement-attestation-pdf-section.tsx`
  gardent leurs précisions légales et de signature. Leur longueur ne justifie
  pas de retirer une réserve ou une responsabilité.
- Les mentions `JSON` dans les exports, la localisation administrateur
  structurée, les produits OpenAI et la route `GET /api/actions/map` dans
  l’espace de données ouvertes décrivent un format, un produit ou un contrat
  que la personne choisit ou utilise. Elles sont justifiées dans ces contextes
  précis. Les routes de supervision destinées aux opérateurs ordinaires ont été
  retirées des libellés visibles.
- Les textes avant saisie ou action qui précisent la confidentialité,
  l’absence de géocodage externe, les unités de masse, les seuils du quiz, les
  droits liés au rôle, la non-activation du hors-ligne, le consentement aux
  cookies ou l’état d’une demande sont des préconditions de décision. Leur
  emplacement avant l’action est conservé; les introductions répétitives
  adjacentes ont été raccourcies lorsque cela ne changeait pas le contrat.

Le parseur compte le texte JSX statique et certaines propriétés textuelles
explicites. Les libellés réservés aux technologies d'assistance ne sont pas
comptés comme du texte visible. Les traductions, expressions, valeurs dynamiques et branches
conditionnelles sont signalées comme non mesurées ; elles ne sont jamais
converties en une valeur de rendu supposée. La route n'est renseignée que pour
un fichier Next `page.tsx`/`page.jsx` traçable ; autrement elle vaut `null`.
Les fichiers de test, fixtures, stories et sources générées sont exclus. Les
erreurs de parse restent `NOT_MEASURED` dans un rapport non bloquant. Les métriques
sont des proxys du source, pas une preuve de densité visuelle, et ne modifient
aucun des cinq verdicts historiques. Le mode `all` inclut le rapport dans
l'agrégat et le Quality Index avec son état descriptif, sans convertir ses
signaux en findings de gate.

### Quality Index et triage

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

## Évidence compacte des gates de qualité

Le job CI `web-quality` écrit une projection JSON compacte après chaque gate,
dans `artifacts/ci/quality-evidence/<gate>/`. Cette projection est produite à partir du
résultat déjà calculé par le processus `quality:dead-code`,
`quality:complexity`, `quality:duplication` ou `quality:cycles` ; elle ne relance
ni Knip, ni ESLint, ni jscpd, ni GitNexus. Chaque fichier porte le
`candidateSha`, l'identité de baseline disponible, le statut `PASS`,
`PASS_WITH_GRACE`, `FAIL` ou `SKIPPED_BY_POLICY`, les métriques et les compteurs
de findings. Une
preuve manquante, invalide ou rattachée à un autre SHA est `NOT_RUN` dans le
Job Summary et ne devient jamais implicitement `PASS`.

La complexité globale écrit `complexity/evidence.json` avec `scope: all` ; une
exécution ciblée écrit une identité distincte telle que
`complexity-web/evidence.json`. Le gate global refuse tout scope ciblé, y compris
un ancien rapport qui ne portait le scope Web que dans `details`. Les rapports
historiques globaux sans scope explicite restent compatibles. Le résumé applique
les mêmes validations que le gate, notamment la complétude des cycles,
l’ascendance de baseline et l’identité du candidat ; une preuve invalide est
présentée `NOT_RUN`, tandis que les résultats authentiques `FAIL` et `BLOCKED`
restent visibles.

Le dernier step de `web-quality` publie un tableau lisible dans le Job Summary
et conserve uniquement ces JSON compacts pendant trois jours. Les rapports
bruts temporaires de jscpd restent supprimés par leur owner et ne sont pas
publiés systématiquement. Les gates restent indépendants : la production de
l'évidence et du résumé ne neutralise jamais leur code de sortie bloquant.

## Protocole des campagnes de correction d'audits

- Avant le lot, vérifier SHA, provenance et findings actifs, résolus, justifiés, informatifs, périmés ou non
  mesurés. Regrouper les causes communes, owners, dépendances et tests.
- Pendant le lot, corriger par responsabilité cohérente, valider progressivement selon
  [AGENTS.md](../../AGENTS.md) R01–R05, préserver les travaux concurrents et éviter les remplacements massifs
  sans vérification locale.
- Après le lot, comparer les compteurs et audits concernés, vérifier références et régressions. Une projection
  exhaustive ne prouve pas l'exhaustivité des sources. Conserver les preuves compatibles et qualifier les
  blocages.

Un `PASS` ou `attentionRequired=false` ne signifie pas automatiquement absence de
dette historique ; inversement, un signal informatif ne justifie pas
automatiquement une modification.

## Preuves de scope-integrity

Le runner `all` produit le rapport `scope-integrity` avec les résultats du même
run. L'index offline le charge lorsque son manifeste est présent et vérifie
son SHA et son identifiant de run. Les anciens runs sans ce rapport restent
lisibles. Le diagnostic reste auxiliaire et ne modifie pas les gates.

La sélection configurée, l'inclusion observée et l'attestation sont distinctes.
La couverture utilise les preuves de publication validées pour le SHA exact,
avec lecture LCOV ou Cobertura pour Python. Une preuve absente, invalide ou
périmée reste indisponible. Les métriques de fonctions, les membres de cycles
et les mesures de dossiers ne constituent pas un inventaire exhaustif des
fichiers. L'inventaire SQL indique la sélection des preuves, sans attester leur
exécution.

Le bootstrap CI lit le commutateur canonique dans
`scripts/checks/coverage-enforcement-state.mjs`, module autonome importable avant
l'installation des dépendances. La politique de couverture le réexporte.

## Consolidation et reprise des preuves

Chaque finding consolidé conserve `finding`, sa forme native, ainsi que
`provenance` pour chaque occurrence source. `id` est une empreinte stable
des éléments d’identité disponibles, dont la règle et les localisations.
`locations`, `file`, `cause`, `rule`, `severity`, `line`, `measuredValue`,
`threshold` et `historicalReference` permettent le filtrage. Les champs
inconnus restent nuls. `classification` reste inconnue sans preuve explicite
ou règle de producteur reconnue. Les informations natives restent accessibles
pour distinguer les violations et décisions historiques.

Les rapports natifs exposent également `qualityFindings`, avec les mêmes
identités et qualifications que la consolidation. `message`, `folder` et
`symbol` complètent la lecture lorsque le producteur fournit ces éléments.
Les findings documentaires conservent les métriques du document et le seuil
du niveau concerné. Pour la structure, les mesures et seuils propres à chaque
signal restent dans `finding.signals` et les motifs dans `finding.review`.

`informationStatus` distingue une valeur disponible (`AVAILABLE`), un champ
absent (`ABSENT`), une valeur explicitement inconnue (`UNKNOWN`) et un champ
sans objet (`NOT_APPLICABLE`). Une mesure globale peut ainsi ne pas avoir de
fichier. Les projections JSON et CSV conservent les données natives et leur
provenance. Le vérificateur ZIP contrôle leur concordance pour les exports de
version 2 et suivantes de la synthèse, tout en acceptant les archives antérieures.

### Identités et comptage

L'identifiant `id` conserve la représentation historique lorsqu'elle est
unique. `defectId` utilise une signature native qualifiée par son producteur
lorsqu'elle existe. `identityBasis` indique le recours à l'ancienne identité
de représentation en l'absence de signature exploitable. Les identifiants
natifs et références de baseline restent inchangés. Les anciennes représentations
regroupées sont accessibles dans `legacyIds`.

Les signatures de frontière, de code mort, de complexité et de cycles suivent
leurs owners natifs. Pour la maintenabilité locale, la règle et la position
complète distinguent les occurrences. Pour la duplication, le fingerprint,
le corpus et les deux occurrences identifient la paire. Deux violations
indépendantes dans un même fichier restent distinctes. Une collision d'anciens
identifiants est signalée et les deux findings sont conservés.

Les lignes de `debt-prioritization` référencent leur producteur d'origine.
La consolidation conserve la provenance de chaque représentation et fusionne
les impacts de politique. `identitySummary` sépare occurrences brutes,
projections, findings consolidés et collisions. Les compteurs de dette portent
sur les findings consolidés. Les exports de synthèse version 3 exposent ces
identités et restent lisibles avec les archives de versions 1 et 2.

La comparaison historique peut utiliser les renommages issus de deux commits
Git immuables via `readQualityIdentityRenames` et `compareQualityIdentities`.
Une copie ou une correspondance ambiguë ne constitue pas une continuité
prouvée. Les familles sans signature reconstructible restent sans rapprochement
automatique après renommage.

Les rapports distinguent l’exécution du moteur, la conformité de la politique,
la complétude et le code de sortie du processus. Un échec de politique peut
accompagner une exécution réussie. Les archives sans contrat d’exécution
vérifiable indiquent `UNVERIFIED`. Le profil `ui` mesure la complexité et la
maintenabilité des sources UI applicables. Les graphes nécessaires aux autres
profils conservent leur périmètre global. Une exclusion justifiée conserve
son motif et ne remplace aucune preuve obligatoire manquante.

La consolidation conserve les findings natifs et leurs localisations
(`file`, `path`, `fileB`, `from`, `to`, occurrences et listes de chemins).
Les compteurs `structure.files` restent des mesures. Une liste malformée
produit un diagnostic et une réception partielle.

En cas d’échec de producteur ou de consolidation, un checkpoint local conserve
les résultats sous `artifacts/quality-audits/<SHA>/`. La consolidation de reprise
vérifie le SHA, le profil et les sélecteurs du checkpoint. Les preuves restent
soumises aux règles de rétention des artefacts qualité.

## Réception QUALITY-03 du 20 décembre 2026

Le candidat audité est `bb93bfc70794e31739889ce2b55a826f6a218ae0`. Le profil
`changed` utilise `9362f072598a73a1a862d6fda9c6fd55bc646cc9`, état antérieur
aux changements de gouvernance des exports QUALITY-06. Les résultats décrivent
ce candidat, indépendamment du SHA de publication documentaire.

| Profil | Exécution | Complétude | Politique |
| --- | --- | --- | --- |
| code | PASS | PARTIAL | FAIL |
| architecture | FAIL | UNVERIFIED | inconnue |
| debt | FAIL | UNVERIFIED | inconnue |
| testing | PASS | PARTIAL | NOT_MEASURED |
| integrity | PASS | COMPLETE | FAIL |
| documentation | PASS | COMPLETE | PASS |
| ui | PASS | COMPLETE | FAIL |
| changed | PASS | PARTIAL | NOT_MEASURED |
| all | FAIL | UNVERIFIED | inconnue |

L’exécution indique le résultat de l’orchestration, distinct du code de sortie
et de la conformité. `code`, `integrity` et `ui` retournent un code non nul
pour leur politique. `testing` et `changed` retournent 0 avec des mesures
partielles. `all`, `architecture` et `debt` échouent avant la persistance du
rapport consolidé. Le diagnostic ciblé du producteur structure trouve 22
entrées dont le champ `files` est un objet. Le consolidateur tente de le
parcourir comme une liste et signale
`(finding.files ?? finding.paths ?? []) is not iterable`.

Les preuves de duplication attestées pour ce SHA sont absentes des profils
qui les réutilisent. `all` a demandé `--measure` pour la duplication.
La couverture est indisponible et les métriques de modules de tests sont
périmées. Aucune campagne globale supplémentaire de couverture ou mutation
n’a été lancée. Les rapports de testabilité dérivés de ces preuves restent
incomplets. Les exclusions de `changed` sont détaillées dans son rapport.

Le rapport code contient 3 799 findings, integrity 222, documentation 52,
ui 1 357, testing 4 et changed 30. Ces nombres incluent des signaux
informatifs et des recouvrements entre profils. Les priorités à examiner
comprennent les échecs de complexité et de taille, les frontières
d’architecture et les diagnostics de typage. Par exemple,
`apps/mobile/features/account/account.tsx:37` dépasse la cible de complexité
indiquée par le producteur. Les rapports conservent les détails et les sources.

L’évolution par domaine reste à établir avec un index antérieur compatible.
La consolidation défaillante empêche de produire une comparaison canonique
nouveaux/résolus/persistants/régressions pour l’ensemble du candidat. Le radar
généré sans les rapports des cinq gates marque les corrélations
`NOT_MEASURED` et ne remplace pas le dernier snapshot documenté disposant de
ces preuves. Le verdict de réception reste `PARTIEL`.

### Repère fourni avant le chantier Quality

Le propriétaire a fourni les compteurs suivants comme état de départ du
chantier Quality. Le SHA, le runId et l’archive source ne sont pas attachés à
cet extrait; il s’agit donc d’un repère documentaire, pas d’une mesure fraîche
rejouée ici. Les familles de producteur peuvent se recouvrir : « Priorisation
de dette » reprend les 608 findings de maintenabilité et ne s’ajoute pas à leur
total.

| Producteur | Findings | Part indiquée |
|---|---:|---:|
| Duplication | 2 573 | 37,2 % |
| Type-safety | 2 321 | 33,6 % |
| Complexité | 831 | 12,0 % |
| Maintenabilité | 608 | 8,8 % |
| Priorisation de dette | 608 | 8,8 % |
| Architecture | 133 | 1,9 % |
| Dead code | 128 | 1,9 % |
| Densité UI | 107 | 1,5 % |

| Famille | Findings exportés | Nature indiquée |
|---|---:|---|
| Tests identiques | 4 | Constats détectés |
| Maintenabilité documentaire | 6 | Constats détectés |
| Structure | 22 | Signaux structurels non bloquants |
| Intégrité des périmètres | 29 | Anomalies détectées |
| Références documentaires | 46 | Références signalées |
| Fichiers volumineux | 100 | Nouveaux dépassements et violations de ratchet |
| Densité UI | 107 | Constats détectés |
| Code mort | 128 | Total actuel indiqué, dont 119 nouveaux |
| Frontières architecturales | 133 | Violations détectées; historique à vérifier |
| Maintenabilité | 608 | Constats exportés |
| Complexité | 831 | Dont 804 `POLICY_VIOLATION` |
| Sûreté du typage | 2 321 | Diagnostics exportés |
| Duplication | 2 573 | Clones détectés, pas uniquement nouveaux |

Les neuf exports locaux se trouvent dans `artifacts/audit-exports/latest/`.
Leurs manifestes indiquent les limites, et les journaux des trois échecs
préservent le diagnostic. Les rapports persistés du candidat se trouvent dans
`artifacts/quality-audits/bb93bfc70794e31739889ce2b55a826f6a218ae0/`.
Ces artefacts locaux restent soumis aux règles de rétention et de provenance.

## Matrice des raccordements qualité

Le catalogue de profils est défini dans `scripts/audits/quality-audit-catalog.mjs`. La correspondance avec les propriétaires natifs et les commandes est maintenue dans `scripts/audits/quality-control-inventory.mjs`. Les tests vérifient les deux registres, les contrôles natifs, les commandes npm et les références CI. Les profils sélectionnent les producteurs, puis leurs dépendances sont exécutées une seule fois.

La projection `identical-tests` réutilise la détection native des corps de tests
JavaScript, TypeScript et Python. Elle conserve les doublons historiques observés
avec `--base-ref` et les distingue des nouveaux. Sans référence, leur ancienneté
reste `UNKNOWN`. Le gate de réception conserve sa politique sur les nouveaux
doublons. Les recherches ciblées comparent les tests sélectionnés aux pairs de
leur corpus de référence.

Une sélection de duplication conserve les corpus natifs nécessaires aux clones
inter-espaces. Les corpus sans fichier applicable sont évités. La projection
restitue les paires touchant la sélection et porte `PARTIAL` avec
`globalAttestation: false`. Une preuve canonique compatible peut être réutilisée.
JSCPD parcourt encore intégralement chaque corpus retenu en l’absence de preuve
compatible. Aucun index incrémental non vérifié n’est utilisé.

Les commandes d’audit disposant de leur propre contrat sont répertoriées dans
`QUALITY_AUDIT_DISPOSITIONS`. Les audits GitNexus, Vercel et sécurité produisent
des preuves externes. Les contrats Supabase, SQL, produit, science et les
autocontrôles restent sous leurs propriétaires fonctionnels. Les découvertes API,
opérations et l’inventaire d’arborescence restent des diagnostics. Les opérations
de `audit:repository` sont raccordées séparément dans le registre du répartiteur.
Le test de complétude exige une disposition pour chaque commande `audit:*`,
`quality:*` et `check:*` du dépôt.

### Vérification formelle ciblée avec TLA+ / TLC

`npm run quality:formal` exécute séquentiellement les modèles bornés de
`scripts/checks/formal/` avec TLC 1.8.0, le seed `1` et un worker. Java 11 ou supérieur est
requis. À la première exécution, le runner télécharge le JAR officiel dans le
cache local utilisateur et vérifie son SHA-256 épinglé avant exécution; le JAR,
les graphes d’états et les métadonnées TLC ne sont pas ajoutés au dépôt. Chaque
modèle est limité à 90 secondes, et les métadonnées temporaires sont supprimées
après l’exécution. Une sélection ciblée est possible avec
`npm run quality:formal -- --model=AttendanceTeamBatch`.

| Modèle | Contrat CURRENT et propriétaire | Abstraction vérifiée | TLC 1.8.0 : états générés / distincts, profondeur |
|---|---|---|---|
| `GamificationReconciliation` | `apply_gamification_reconciliation`, migration `apps/web/supabase/migrations/20261013000013_gamification_reconciliation_atomicity.sql`; test à deux sessions `e2e/gamification-reconciliation-concurrency.mjs` | Deux écrivains utilisent le même instantané de profil absent. Le verrou sérialise la décision; au plus un écrit profil, événement de ledger et reçu ensemble; le second reçoit le conflit de profil apparu après lecture sans effet d’écriture. | 9 / 9, profondeur 5 |
| `AttendanceTeamBatch` | `mutate_action_attendance_team_batch`, migration `apps/web/supabase/migrations/20261202000008_action_attendance_batch_team_assignment.sql`; tests pgTAP `apps/web/supabase/tests/action-attendance-team-composition.pgtap.sql` et concurrence `e2e/action-attendance-teams-concurrency.mjs` | Deux batches concurrents ont des révisions attendues qui se chevauchent sur une équipe. Le gagnant applique le roster et les révisions atomiquement; le perdant devient périmé sans écriture partielle; rejouer une requête réussie conserve son résultat et son audit unique. | 19 / 15, profondeur 6 |
| `SpogomiSelectionCapacity` | `spogomi_decide_team_application`, migration `apps/web/supabase/migrations/20261225000001_business_conflicts_http_409.sql`; test pgTAP `apps/web/supabase/tests/spogomi-team-selection-capacity.pgtap.sql` | À 34 sélections sur une capacité de 35, deux décisions concurrentes sont sérialisées au verrou d’édition; une seule prend la dernière place, l’autre est rejetée sans révision ni décision persistée. | 9 / 9, profondeur 5 |

Les trois modèles vérifient les invariants de type, exclusion du verrou,
atomicité, bornes de capacité, unicité des effets et absence d’écriture lors
d’un conflit, ainsi qu’une propriété de terminaison sous équité faible et
l’hypothèse que chaque transaction finit sans crash. Les bornes sont deux
écrivains, deux équipes/deux entrées pour les affectations et une seule place
restante pour Spogomi. Les identifiants, montants, acteurs, RLS, erreurs
PostgreSQL complètes, transactions physiques, durabilité, annulations, pannes
et le comportement de la JVM/PostgreSQL sont abstraits. Le modèle XP ne prouve
pas le calcul des montants; il ne couvre que le conflit d’instantané absent et
l’atomicité des artefacts. La preuve TLA+ ne remplace ni pgTAP ni les tests à
deux sessions, et ne constitue pas une preuve du code TypeScript ou PostgreSQL.

La synchronisation externe a été examinée mais n’est pas incluse dans cette
première sélection : ses leases, révocations, tombstones, expirations et ordre
de verrous exigeraient un modèle temporel plus large pour rester fidèle aux
contrats. La commande est à lancer à la demande; elle ne crée pas de workflow
CI ou de campagne E2E parallèle. Le tableau de réception qualité classe
`formal-models` parmi les contrats autonomes plutôt que comme producteur de
l’audit qualité générique.

### Évaluation de Schemathesis pour les routes HTTP

L’inventaire du dépôt a trouvé 281 fichiers `route.ts` sous
`apps/web/src/app/api`, 141 fichiers de route utilisant Zod et 221 fichiers de
tests de route. Aucune spécification OpenAPI ni chaîne de génération OpenAPI
depuis les schémas de route n’est présente. Schemathesis exécute ses tests
génératifs à partir d’une spécification OpenAPI fournie localement ou servie par
l’API ([interface CLI officielle](https://schemathesis.readthedocs.io/en/stable/reference/cli/)).

Les schémas Zod sont souvent locaux aux handlers et la définition ne couvre pas
à elle seule tous les statuts, formats de réponse, erreurs, variantes
conditionnelles et gardes d’autorisation. Le registre
`apps/web/src/lib/auth/api-authorization-contract.ts` décrit des décisions
AuthZ pour son périmètre, pas le contrat de données HTTP. Une spécification
maintenue à part ferait donc doublon; générer fidèlement toutes les opérations
nécessiterait d’abord un owner de contrat capable d’extraire ces détails des
sources actuelles. Aucun serveur de test HTTP, identité réservée et fixture
isolée n’est défini pour cette campagne; le Supabase local reste interdit et
les campagnes E2E suspendues ne peuvent pas servir de voie de contournement.

Schemathesis n’est pas ajouté à ce stade. Une réévaluation proportionnée pourra
reprendre lorsqu’un générateur produit les chemins, paramètres, corps, réponses
et exigences de sécurité depuis les contrats propriétaires, et qu’une cible
HTTP éphémère avec données et identités isolées est disponible. Les tests de
route, AuthN/AuthZ et RLS gardent leur rôle de preuve jusqu’à cette convergence.

| Producteur | Propriétaire natif | Commandes directes | Profils |
|---|---|---|---|
| `inventory` | `scripts/checks/repository-view.mjs` | Catalogue ou projection | Interne |
| `import-graph` | `scripts/reports/generate-architecture-import-graph.mjs` | Catalogue ou projection | Interne |
| `architecture-boundary` | `scripts/checks/check-architecture-import-boundary.mjs` | `check:architecture-import-boundary` | architecture, integrity |
| `public-facades` | `scripts/checks/check-9c-public-facades.mjs` | `check:9c-public-facades` | architecture, integrity |
| `root-hygiene` | `scripts/checks/check-root-file-hygiene.mjs` | `check:root-files` | integrity |
| `stack-doc-drift` | `scripts/checks/check-stack-doc-drift.mjs` | `check:stack-doc-drift` | documentation, integrity |
| `scope-integrity` | `scripts/audits/scope-integrity-diagnostic.mjs` | Catalogue ou projection | architecture, integrity |
| `file-naming` | `scripts/checks/check-file-naming.mjs` | `check:file-naming` | architecture, code, integrity |
| `path-integrity` | `scripts/checks/check-path-integrity.mjs` | `check:path-integrity` | architecture, integrity |
| `cycles` | `scripts/checks/check-cycles.mjs` | `quality:cycles` | architecture, code |
| `structure` | `scripts/reports/quality-structure.mjs` | `quality:structure` | architecture |
| `modularity` | `scripts/reports/generate-modularity-radar.mjs` | `report:modularity:write` | architecture, debt |
| `top-heavy` | `scripts/checks/check-top-heavy-files.mjs` | `quality:top-heavy` | architecture, code |
| `dead-code` | `scripts/checks/dead-code-policy.mjs` | `quality:dead-code` | code |
| `duplication` | `scripts/checks/check-duplication.mjs` | `quality:duplication` | code, testing |
| `complexity` | `scripts/checks/check-complexity-policy.mjs` | `quality:complexity` | code, ui |
| `maintainability` | `scripts/checks/check-maintainability.mjs` | `quality:maintainability` | code, ui |
| `type-safety` | `scripts/checks/check-type-safety.mjs` | `quality:type-safety` | code |
| `workspace-lint` | `scripts/checks/check-workspace-lint.mjs` | `lint`, `mobile:lint` | code |
| `hotspots` | `scripts/reports/quality-audit-signals.mjs` | Catalogue ou projection | debt |
| `coverage` | `scripts/checks/check-coverage-insights.mjs` | `quality:coverage`, `quality:mobile-coverage` | testing |
| `module-test-metrics` | `scripts/reports/generate-module-test-metrics.mjs` | `quality:module-test-metrics` | testing |
| `identical-tests` | `scripts/checks/reception-gate.mjs` | Catalogue ou projection | testing |
| `mutation` | `scripts/checks/check-mutation.mjs` | `quality:mutation` | testing |
| `testability` | `scripts/reports/quality-audit-signals.mjs` | Catalogue ou projection | testing, debt |
| `coverage-duplication` | `scripts/audits/coverage-duplication-diagnostic.mjs` | Catalogue ou projection | testing |
| `ui-density` | `scripts/audits/ui-density.mjs` | Catalogue ou projection | ui |
| `documentation-maintainability` | `scripts/audits/documentation-maintainability.mjs` | Catalogue ou projection | documentation, debt |
| `documentation-governance` | `scripts/checks/check-documentation-governance.mjs` | `check:doc-governance` | documentation, integrity |
| `reference-drift` | `scripts/audits/documentation-maintainability.mjs` | Catalogue ou projection | documentation, integrity |
| `route-drift` | `scripts/checks/check-pages-site-route-drift.mjs` | `check:pages-site-drift` | documentation, integrity |
| `quality-integrity` | `scripts/audits/quality-audit-producers.mjs` | Catalogue ou projection | integrity |
| `debt-prioritization` | `scripts/audits/quality-audit-producers.mjs` | Catalogue ou projection | debt |

### CI et preuves

Les appels directs `node scripts/checks/check-*.mjs` des workflows sont vérifiés
par `classifyQualityOwner`. Le registre associe chaque contrôle à son producteur
ou à une exclusion motivée. Les politiques de réception et de couverture
consomment leurs preuves propres. Une projection ciblée de duplication ne peut
pas établir une réception globale couverture/duplication.

Dans `ci.yml`, les commandes `quality:top-heavy`, `quality:dead-code`, `quality:complexity`, `quality:duplication` et `quality:cycles` correspondent aux producteurs homonymes. La commande `quality:coverage` consomme les preuves de couverture publiées. Le workflow manuel Sonar utilise `quality:mobile-coverage` pour produire puis contrôler la couverture Mobile. Les rapports de couverture et de mutation ne deviennent des mesures du candidat qu’avec les preuves requises. Une preuve absente ou périmée reste indisponible.

Le lint de chaque espace conserve sa configuration ESLint et son seuil de zéro avertissement. Une sélection ciblée signale les fichiers ignorés comme non mesurés. Les analyses typées restent assurées par `type-safety`. Les dépassements historiques de taille et de complexité restent visibles avec leur classification, sans modifier les verdicts des règles natives. Les signaux de points sensibles et les preuves de testabilité manquantes sont informatifs. La réception couverture/duplication conserve son verdict par fichier.

### Commandes de dépôt et exclusions

Le répartiteur `audit:repository` conserve ses opérations natives. Le moteur qualité utilise les producteurs suivants pour les opérations applicables.

| Opération | Raccordement ou exclusion |
|---|---|
| `architecture` | `import-graph`, `architecture-boundary`, `structure` |
| `import-graph` | `import-graph` |
| `modularity` | `modularity` |
| `documentation` | `documentation-maintainability` |
| `route-drift` | `route-drift` |
| `dead-code` | `dead-code`. Raw Knip output is governed by the dead-code policy in the quality engine |
| `heavy-files` | Exploratory file report; top-heavy owns the size policy |
| `tree` | Repository layout inventory; scope-integrity owns quality scope |
| `tree-self-test` | Validation of the repository inventory tool |

Les contrôles suivants gardent leur contrat propre. Les validations métier et de design vérifient des comportements spécialisés. Les preuves externes, outils de diagnostic et commandes de publication restent pilotés par leurs propriétaires.

| Contrôle natif | Motif |
|---|---|
| `check-actions-data-contract-boundary` | Functional domain data contract |
| `check-actions-governance` | Functional design-system contract |
| `check-agent-governance` | Included in documentation-governance |
| `check-agent-skills` | Repository agent tooling contract, invoked by doc-governance |
| `check-candidate-lifecycle` | Publication and artifact lifecycle protection |
| `check-canonical-workspaces` | Workspace configuration contract |
| `check-clerk-js-version` | Authentication dependency compatibility |
| `check-coverage` | Coverage threshold enforcement consumes coverage evidence |
| `check-data-display-governance` | Functional design-system contract |
| `check-devcontainer` | Development environment configuration |
| `check-disclosure-governance` | Functional design-system contract |
| `check-doc-visuals` | Documentation asset rendering contract |
| `check-env-contract` | Environment configuration contract |
| `check-forms-governance` | Functional design-system contract |
| `check-github-actions-security` | Security policy enforced by its owning workflow |
| `check-gitnexus-hygiene` | External index tooling hygiene |
| `check-icons-governance` | Functional design-system contract |
| `check-indicators-governance` | Functional design-system contract |
| `check-layout-governance` | Functional design-system contract |
| `check-learning-import-boundary` | Functional learning domain contract |
| `check-lockfile-policy` | Dependency integrity contract |
| `check-motion-governance` | Functional design-system contract |
| `check-node-version-contract` | Runtime compatibility contract |
| `check-overlays-governance` | Functional design-system contract |
| `check-page-header-governance` | Functional design-system contract |
| `check-public-e2e-artifact` | External E2E evidence integrity |
| `check-readable-typography` | Incremental UI typography contract |
| `check-reception` | Publication reception of coverage and duplication evidence |
| `check-report-model-boundary` | Functional report model contract |
| `check-scientific-formula-version` | Scientific version contract |
| `check-semgrep-architecture` | Security scanner integration |
| `check-states-governance` | Functional design-system contract |
| `check-surface-governance` | Functional design-system contract |
| `check-utf8-fr-files` | Localized text encoding contract |
| `check-white-text-variants` | Functional design-system contract; text-colors is an alias |

| Commande de diagnostic ou d’orchestration | Motif |
|---|---|
| `lint:audit` | Diagnostic grouping of Web ESLint output with its own warning limit; workspace-lint owns the workspace policy |
| `lint:typed:oxlint` | Benchmark of an alternative lint engine |
| `query:architecture-import-graph` | Query interface for the shared import graph |
| `report:quality-index` | Report and query projection of existing quality evidence |
| `modularize:report` | Exploratory modularization report |
| `checks:development` | Development validation orchestration |
| `checks:changed` | Alias of development validation orchestration |
| `checks:full` | Full validation orchestration |
| `checks:global` | Alias of full validation orchestration |
| `checks` | Alias of full validation orchestration |
## Propagation des verdicts et preuves CI

Le catalogue conserve séparément l’exécution du producteur, la mesure, la
politique et la complétude. Une lecture impossible, un rapport invalide ou un
producteur en échec produit une exécution `FAIL` et une mesure
`NOT_MEASURED`. Une violation démontrée conserve le verdict de politique
`FAIL`, même si une autre mesure manque. Une mesure `PARTIAL` ou `STALE`
ne permet pas de conclure à un passage complet. Une exclusion justifiée
est `NOT_APPLICABLE` et conserve sa raison. Les producteurs informatifs
peuvent fournir des findings sans politique bloquante.

Un ratchet `PASS` ou `PASS_WITH_GRACE` peut conserver des findings
historiques actifs. Les findings restent présents dans le rapport et les
exports. Un inventaire vide mesuré donne zéro, tandis qu’une projection
indisponible donne un compteur `null` et une complétude partielle.

La CLI retourne un code non nul pour un échec technique ou une violation
bloquante. Le mode `--strict` retourne aussi un code non nul lorsque la
complétude ou la mesure de politique manque. Les exports qualité corrigent
un code enfant nul incompatible avec ces verdicts et signalent cette
incohérence dans leurs limites. Une exécution informative partielle conserve
son statut explicite.

La synthèse CI vérifie le SHA candidat, l’identité du contrôle et de son
périmètre, les mesures requises et l’ascendance de la baseline. Les preuves
absentes ou invalides apparaissent `NOT_RUN` dans la synthèse et font échouer
le contrôle CI. Une exception de politique autorisée reste affichée comme
`SKIPPED_BY_POLICY`. Le pas de duplication peut poursuivre le workflow pour
produire les autres preuves, mais la synthèse finale applique le verdict.
