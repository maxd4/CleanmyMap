# Raccordements détaillés des contrôles qualité

Statut : `CURRENT`

Le contrat courant de couverture des contrôles est maintenu dans [quality-check-coverage-matrix.md](quality-check-coverage-matrix.md). Les détails d’exécution, exclusions et preuves ci-dessous complètent cette matrice.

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

### Outils qualité externes non ajoutés

| Outil évalué | Décision | Argument |
|---|---|---|
| Prettier / Biome | Non ajouté | ESLint (`--max-warnings=0`, règles `max-lines` / `max-lines-per-function`) assure déjà le contrôle de style et de longueur sur Web, Mobile et scripts. Ajouter Prettier créerait des conflits et du bruit sur les diffs ; migrer vers Biome n'apporte pas de gain net sans remplacer les plugins `typescript-eslint` et `eslint-plugin-sonarjs`. `lint:typed:oxlint` reste disponible comme benchmark ponctuel uniquement. |
| Snyk Code | Non ajouté | CodeQL, Semgrep, SonarQube Cloud, Ruff et `pip-audit` couvrent déjà l'analyse statique de sécurité et les dépendances JS/TS, Python et Actions. Ajouter Snyk Code dupliquerait les findings sans fermer de trou de couverture démontré. |
| Husky / lint-staged | Non ajouté | `.githooks/`, `npm run publish:main` et `npm run check:lot-quality` (incluant `complexity`, `top-heavy`, `quality-gaming`, `unused-vars`, `lint` ciblé, `cycles`, `dead-code-delta`, `coverage-floor-50` et `baseline-tighten`) appliquent déjà les garde-fous pré-commit et pré-publication sur le seul périmètre attribué. |

### Périmètre effectif des contrôles de structure, taille et hygiène

- `check:root-files` : vérifie tous les fichiers et dossiers à la racine du dépôt ; `.ruff_cache` est classé `local-only` (ignoré localement dans `.gitignore`, interdit s'il est suivi par Git).
- `check:file-naming` et `check:path-integrity` : couvrent `git ls-files` (tout le dépôt suivi, y compris `maintenance/python`).
- `quality:top-heavy` : `TOP_HEAVY_SCAN_ROOTS = ["apps/web/src", "apps/mobile", "scripts", "e2e", "maintenance/python"]` avec `.ts`, `.tsx`, `.mjs`, `.js`, `.ps1`, `.py` (exclut `vendor`, `third_party`, caches, `artifacts`, `documentation/`, et migrations SQL).
- `quality:structure` : `ARCHITECTURE_SCAN_ROOTS = ["apps/web/src", "apps/mobile", "scripts", "e2e"]` (`maintenance/python` reste exclu car `architecture-audit.mjs` analyse les imports via le parseur TypeScript, pas Python).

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
| `over-fragmentation` | `scripts/audits/over-fragmentation-diagnostic.mjs` | `audit:over-fragmentation` | code, architecture, complexity-top-heavy |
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
| `documentation-maintainability` | `scripts/audits/documentation-maintainability.mjs`, `scripts/audits/documentation-size-ratchet.mjs` | Catalogue ou projection; baseline Markdown et résumé exhaustif des deux niveaux hauts | documentation, debt |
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
| `check-quality-gaming` | Consultative targeted anti-gaming review; not a gate or hook |
| `check-readable-typography` | Incremental UI typography contract |
| `check-reception` | Publication reception of coverage and duplication evidence |
| `check-report-model-boundary` | Functional report model contract |
| `check-scientific-formula-version` | Scientific version contract |
| `check-semgrep-architecture` | Security scanner integration |
| `check-states-governance` | Functional design-system contract |
| `check-surface-governance` | Functional design-system contract |
| `check-ui-copy-jargon` | Consultative UI wording scan; non-blocking advisory debt |
| `check-utf8-fr-files` | Localized text encoding contract |
| `check-white-text-variants` | Functional design-system contract; text-colors is an alias |

| Commande de diagnostic ou d’orchestration | Motif |
|---|---|
| `lint:audit` | Diagnostic grouping of Web ESLint output with its own warning limit; workspace-lint owns the workspace policy |
| `lint:typed:oxlint` | Benchmark of an alternative lint engine |
| `quality:gaming` | Consultative targeted anti-gaming review; not a gate or hook |
| `query:architecture-import-graph` | Query interface for the shared import graph |
| `report:quality-index` | Report and query projection of existing quality evidence |
| `modularize:report` | Exploratory modularization report |
| `checks:development` | Development validation orchestration |
| `checks:changed` | Alias of development validation orchestration |
| `checks:full` | Full validation orchestration |
| `checks:global` | Alias of full validation orchestration |
| `checks` | Alias of full validation orchestration |
| `check:ui-copy-jargon` | Consultative UI wording scan; non-blocking advisory debt |
