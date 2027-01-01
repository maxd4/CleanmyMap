# Matrice de restitution des contrôles qualité

Statut : `CURRENT` — cartographie des raccordements du dépôt vérifiée à partir
des propriétaires, configurations et workflows Git. Cette matrice décrit les
capacités et les chemins de restitution; elle ne certifie pas qu’un outil a
été exécuté ni qu’un candidat est conforme.

Les mesures directes observées et la volumétrie du dépôt sont consignées avec
leur statut de preuve dans la [synthèse Quality Index](./quality-index.md).

La référence de code pour l’inventaire et les dispositions est
[`quality-control-inventory.mjs`](../../scripts/audits/quality-control-inventory.mjs).
La suite `quality-control-inventory.test.mjs` vérifie les entrées `check:`,
`quality:` et `audit:` du manifeste npm, les scripts `scripts/checks/check-*.mjs`,
les workflows qui invoquent directement ces checks, et la résolution de tous
les 33 producteurs du catalogue. Pour changer un raccordement, modifier son
owner puis ses consommateurs et tests; ne pas maintenir un deuxième registre.

## Chaîne consolidée

```text
sources et manifests
  → configuration propriétaire
  → commande npm, hook, workflow ou audit spécialisé
  → sortie native / preuve liée au candidat
  → qualification et statut par l’owner du contrôle
  → producteurs Quality Full, sans relancer les contrôles spécialisés
  → rapport profile-all, manifest, Quality Index et ZIP canonique
```

`npm run audit:quality -- all` exécute une fois chaque producteur applicable
du catalogue, réutilise les dépendances partagées et produit l’agrégat pour le
SHA audité. Les cinq gates historiques sont `dead-code`, `duplication`,
`top-heavy`, `complexity` et `cycles`. Les autres producteurs sont des contrôles
auxiliaires, des projections dérivées ou des consommateurs de preuves exact-SHA.
L’option `all` n’est pas une seconde exécution de chaque commande npm qui
possède une route vers le même owner.

Le rapport principal et ses manifestes résident sous
`artifacts/quality-audits/<sha>/`. Le ZIP canonique issu de la commande audit
réside sous `artifacts/audit-exports/latest/quality-all.zip`. Il contient
`audit-export/findings.json`, `findings.csv`, `producers.json`,
`specialized-controls.json`, les synthèses, le manifeste d’empreintes et les
rapports natifs enregistrés. La vérification d’archive contrôle les hashes, les
comptes JSON/CSV et l’égalité des références spécialisées entre le JSON de
synthèse et le fichier exporté.

Les contrôles spécialisés restent exécutés par leur owner. Quality Full les
référence sous `specialized-controls.json`; leur état dans cette exécution est
`NOT_RUN`, ou `SUSPENDED / NOT_RUN` lorsque la politique E2E centrale le dit.
Cette référence n’importe aucun résultat externe et ne transforme pas une
absence de preuve en réussite.

## Matrice des outils et raccordements

Les versions Node sont celles verrouillées par `package-lock.json`; les actions
GitHub sont identifiées par le SHA du workflow; les outils sans version
reproductible sont marqués comme tels.

| Outil | Version | Domaine | Périmètre réel | Configuration | Commande | Contrôles locaux | Hooks | CI | Audit associé | Visibilité dans Quality Full | Rapport détaillé | Conditions et limites |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Knip | 6.45.1 | Code mort / exports | Workspaces et entrées configurés dans `scripts/knip.json` | `scripts/knip.json`, dead-code policy et justifications | `npm run quality:dead-code` | Manuel ou Quality Audit | Quick checks selon fichiers staged | Quality job / FULL | `audit:quality -- dead-code` | Producteur `dead-code`; findings consolidés | Rapport Knip natif et qualification dans `profile-all` | Les ignorements et exports intentionnels restent dans leur owner; un résultat n’autorise pas une suppression automatique |
| jscpd | 5.4.3 | Duplication | Scopes `runtime`, `tests`, `fixtures/data`, `sql-tests`; extensions et exclusions de `duplication-policy.mjs` | `scripts/checks/duplication-policy.mjs`, baselines et justifications | `npm run quality:duplication` | Manuel; mesure ciblée par runner | Publication / réception selon politique | Quality job / FULL | `audit:quality -- duplication`, `coverage-duplication` | Producteurs `duplication`, `coverage-duplication` | JSON natif, compteurs, fingerprints et occurrences dans profile/ZIP | La sélection conserve les partenaires hors scope; SQL migrations append-only exclues; les scans globaux sont coûteux |
| Node interne — qualité | Node 24.22.1 | Architecture, politique, rapports | Sources, tests et fichiers listés par chaque producteur; aucun périmètre implicite commun | `quality-audit-catalog.mjs`, `quality-control-inventory.mjs`, owners `scripts/checks/` et `scripts/reports/` | `npm run audit:quality -- all`; commandes ciblées `quality:*` | DEVELOPMENT / commandes ciblées | Pré-commit et pré-push exécutent seulement leurs checks attribués | CI DEVELOPMENT et workflow_dispatch FULL | Tous les producteurs internes décrits ci-dessous | Producteurs, mesures et findings par ID; références spécialisées à part | `profile-all--<runId>`, manifest, summary, ZIP et Quality Index du même SHA/runId | `PASS` ne signifie pas dette historique nulle; `PARTIAL`, `NOT_MEASURED` et échec d’exécution restent distincts |
| Git diff / scope interne | Node 24.22.1 + Git fourni par l’hôte | Intégrité de sélection | Arbre Git, scope de fichiers, provenance et compatibilité des preuves | `repository-view.mjs`, `quality-scope.mjs`, `detect-scope.mjs`, contrats validation | Inclus dans `audit:quality`, `checks:development`, `checks:full` | Oui | Sentinelles, secrets et diff staged selon hook | Job `scope`, validation et audits | Tous | `inventory`, `scope-integrity`, provenance des producteurs | Manifeste, sélection et contrats analyzed/requested scope | Une extension lue par un outil n’est pas déclarée source analysée; les exclusions sont attachées à leur producteur |
| ESLint | 9.39.5 | Lint Web/Mobile, complexité et maintenabilité | Web, Mobile et scripts selon la config du producteur; vendor/exclusions propres à chaque config | `apps/web/eslint.config.mjs`, `apps/mobile/eslint.config.mjs`, configs de scripts | `npm run lint`, `npm run mobile:lint`, `quality:complexity`, `quality:maintainability`, `quality:type-safety` | Oui, selon scope | Quick lint si scope applicable | Web/Mobile jobs et Quality FULL | Complexity, maintainability, type-safety, workspace-lint | Producteurs concernés; pas de fusion des règles ou findings entre owners | Rapport natif et findings qualifiés | `typescript-eslint` 8.73.0 et `eslint-plugin-sonarjs` 4.2.3; SonarJS est une sélection de règles, pas le scanner SonarQube |
| TypeScript `tsc` | 6.0.3 | Vérification de types | Projets Web et Mobile déclarés par chacun de leurs tsconfig | `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json` | `npm run typecheck`, `npm run mobile:typecheck` | Oui | Selon quick checks attribués | CI Web/Mobile et FULL | Aucun producteur `tsc`; le lint typé est distinct | Référence `TypeScript` sous `specialized-controls`, `NOT_RUN` par Quality Full | Sortie du job typecheck | Un typecheck réussi n’est ni ESLint, ni une preuve de test runtime |
| Vitest | 4.1.12 | Tests unitaires / intégration Web et Mobile | Suites sélectionnées par configurations, workspaces et args | `apps/web/vitest.config.mts`, `apps/mobile/vitest.config.ts`, config Spogomi | `npm test`, `npm run mobile:test` | Suites ciblées / DEVELOPMENT | Tests quick uniquement selon policy | Jobs de tests Web/Mobile et FULL | Couverture / testabilité consomment des preuves; Quality Full ne rejoue pas Vitest | Référence `Vitest`, `NOT_RUN` dans le run Quality Full | Sorties de test et rapports V8 attachés au candidat | Campagnes E2E distinctes; couverture n’est disponible que si report et provenance sont valides |
| c8 | 12.0.0 | Couverture des scripts Node | Scripts et tests sélectionnés par `run-node-coverage.mjs` | `scripts/ci/run-node-coverage.mjs`, `coverage-policy.mjs` | `npm run test:coverage:node` | Ciblé quand demandé par réception | Non | CI selon scope; FULL / préparation Sonar | Producteur `coverage` consomme la preuve, ne relance pas c8 | Producteur `coverage` et statut de mesure; pas de référence spécialisée distincte | LCOV/JSON et preuve candidate | Sources hors instrumentation ou report absent = `NOT_MEASURED`; enforcement V8 actuellement suspendu |
| pytest + coverage.py | pytest 9.2.0; coverage 7.18.0 | Tests / couverture Python | `maintenance/python/tests` et sources que le runner instrumente | `maintenance/python/pytest.ini`, requirements verrouillés, `run-python-coverage.mjs` | `npm run test:coverage:python`; tests Python via runner | Ciblé / FULL | Selon sélection de scripts | CI Python | Producteur `coverage` lit preuve exacte-SHA | Référence `pytest`, `NOT_RUN` par Quality Full | `maintenance/python/coverage.xml`, preuves CI | Les dépendances de maintenance sont isolées; l’audit de dépendances n’est pas un test Python |
| Ruff | 0.17.8 | Lint Python | `maintenance/python/` selon `ruff.toml` et commande CI | `maintenance/python/ruff.toml`, `requirements-ruff.txt` hashé | Job `quality-static` | Runner local disponible via environnement Python | Non | CI, SARIF global | Hors Quality Full; référence spécialisée | `NOT_RUN` par Quality Full | `artifacts/ci/quality-static/ruff-global.sarif` | La CI valide l’intégrité du SARIF avant upload; Ruff n’est pas pytest |
| Playwright | 1.65.2 | E2E Web, scénarios navigateur | Projets sélectionnés dans configs Playwright; scénarios Web et contrats E2E concernés | `playwright.config.ts`, fichiers `e2e/*.config.ts` | `npm run test:e2e` et commandes ciblées | E2E uniquement si policy autorise | Aucun lancement par hook | Jobs E2E / dispatch selon policy | Scénarios UI; ne scanne pas statiquement le SQL | Référence `Playwright`; `SUSPENDED / NOT_RUN` pendant la fenêtre en vigueur | Diagnostics `artifacts/ci/playwright-diagnostics/<sha>/<execution-id>.json`, rapports et pièces attachées | Les campagnes E2E sont suspendues du 2026-12-13 au 2027-03-13 inclus sauf autorisation explicite du propriétaire |
| axe-core / axe-playwright | 4.14.1 | Accessibilité sémantique des composants et scans E2E séparés | Le pilote Vitest scanne navigation, formulaire et état cartographique déterministe, après rendu/interaction; 9 règles sélectionnées (6 WCAG 2 A, 3 structurelles sans tag WCAG) | `apps/web/src/components/accessibility-axe-pilot.test.tsx`; `e2e/accessibility-axe.ts` reste l’owner des parcours Playwright | `npm run test -w apps/web -- src/components/accessibility-axe-pilot.test.tsx` pour le pilote; les scans Playwright restent séparés | Ciblé localement, pas de scan global | Non | Vitest Web; E2E suspendus selon politique | Aucun scan global dans Quality Full | Règles WCAG 2 A nom/ARIA/libellé seulement; aucune règle AA démontrée par JSDOM | Violations axe rattachées au rendu de composant; aucun upload | JSDOM ne mesure pas le contraste (canvas non implémenté) ni le rendu visuel; conserver clavier, focus et revue humaine, ne pas annoncer une conformité WCAG complète |
| Maestro | CLI hôte, non épinglée dans le dépôt | E2E mobile sur appareils | Flux `.maestro/suites` et plateforme/device sélectionnés | `apps/mobile/scripts/maestro-*`, `apps/mobile/.maestro/` | `npm run mobile:maestro:e2e -- --platform=… --suite=…` | Preflight possible; exécution device suspendue par policy | Non | Aucune preuve d’appareil dans CI ordinaire | Contrats de flows séparés | Référence `Maestro`; `SUSPENDED / NOT_RUN` pendant la fenêtre E2E | Sortie Maestro pour device et suite | Nécessite CLI, simulateur/appareil, build non-production et configuration de test; pas de simulation présentée comme runtime |
| Stryker | 10.1.1 | Mutation Web | Mutateurs/fichiers ciblés dans `apps/web/stryker.config.mjs` | `apps/web/stryker.config.mjs`, policy de mutation | `npm run quality:mutation` | Campagne bornée explicite | Non | FULL/CI seulement si sélectionné | Producteur `mutation` lit rapport exact-SHA | Référence `Stryker`; `NOT_RUN` par Quality Full | `artifacts/quality-hardening/mutation/stryker-report.json` | Rapport absent, périmé ou d’un autre SHA = non mesuré |
| k6 | Version CLI détectée à l’exécution, non épinglée | Disponibilité / performance locale bornée | Origine HTTP `localhost` uniquement; script uptime | `scripts/performance/run-k6-uptime.mjs`, `k6-uptime.js` | `npm run audit:vercel -- k6-uptime` avec confirmation locale explicite | Audit optionnel; pas dans DEVELOPMENT standard | Non | Pas de charge en production; audit dédié seulement | Audit Vercel spécialisé | Référence `k6`; `NOT_RUN` par Quality Full | ZIP `vercel-k6-uptime.zip` sous `artifacts/audit-exports/latest/` | Refuse les URLs distantes/path-specific; statut non PASS si binaire ou serveur local absent |
| Semgrep | 1.180.0 | Règles d’architecture / sécurité | Règles et chemins first-party configurés; fixtures exécutées séparément | `scripts/security/semgrep/cleanmymap.yml`, `check-semgrep-architecture.mjs` | `npm run check:semgrep` | Ciblé selon policy | Garde-fou si tooling ou fichiers applicables | CI Web/Mobile conditionnelle + fixtures | Contrôle sécurité avec owner propre | Référence Semgrep; pas de double exécution Quality Full | Security evidence et SARIF GitHub | Installation épinglée dans workflow; finding, erreur outil et skip sont distincts |
| CodeQL | Moteur GitHub-managed; actions épinglées au SHA du workflow | Analyse statique JS/TS, Python, Actions et job vendor distinct | `.github/workflows/codeql.yml` et langages/paths du workflow | Workflow CodeQL | GitHub Actions | Non | Analyse planifiée/push/PR selon workflow | Security scan externe | Référence CodeQL; aucun résultat inventé localement | GitHub Code Scanning / SARIF et check du run exact | Le SHA d’action épingle l’action, pas une version indépendante du moteur GitHub |
| SonarQube Cloud | Scanner fourni par action épinglée; service externe | Sources déclarées dans `sonar-project.properties`, rapports de couverture validés | `.github/workflows/sonarqube-manual.yml`, `sonar-project.properties`, `prepare-sonarqube-coverage.mjs` | Workflow manuel SonarQube | Aucun lancement par hook | Workflow manuel protégé | Analyse externe et manifest | Référence `SonarQube`; pas exécuté par Quality Full | `artifacts/sonarqube-manifest.json`, properties et project report | Requiert reports complets, intègres et exact-SHA; PASS du workflow n’est pas déduit du manifest seul |
| GitNexus | CLI/index externe, version résolue par owner | Graphe d’imports/index et diagnostic cycles | `scripts/audits/audit-gitnexus.mjs` et policy cycles | `npm run audit:gitnexus`; `npm run audit:gitnexus:cycles` | Audit explicite | Non | Le producer `cycles` applique la politique courante; l’audit CLI est séparé | Référence audit spécialisé; cycles internes ont leur producteur | Rapport ZIP audit propre | Index local/externe à rafraîchir; `SKIPPED_BY_POLICY` n’est pas `PASS` |
| GitHub Dependency Review | Action GitHub épinglée au SHA du workflow | Changements de dépendances sur PR, vulnérabilités au seuil configuré | `.github/workflows/ci.yml` | Job `dependency-review` | Non | Non | Pull requests seulement | Audit dépendances externe | Référence au check PR; pas de lancement par Quality Full | Résultat du check GitHub | N’existe pas comme résultat push local; ne remplace ni `npm audit` ni `pip-audit` |
| npm / pip-audit | npm du runtime Node; pip-audit 2.10.1 | Lockfiles npm et exigences Python verrouillées | `audit-dependencies.mjs`, requirements hashés, workflow dependency-audit | `npm run security:dependencies`; job CI | Audit manuel possible | Non | CI planifiée ou quand dépendances changent | Sécurité dépendances | Référence spécialisée, pas findings Quality métier | Security evidence JSON / rapport du job | Scan réseau d’avis; indisponibilité, vulnérabilités et absence de résultat ont des statuts distincts |
| Zizmor | 1.30.1; action épinglée au SHA du workflow | Workflows GitHub Actions | `.github/workflows/zizmor.yml` | Workflow `zizmor` | Non | Non | Push/PR touchant les workflows et dispatch | Sécurité Actions spécialisée | Référence `zizmor`; non exécuté dans le producteur Quality Full | Rapport du job GitHub | `continue-on-error` est déclaré par le workflow; le statut informatif ne remplace pas le gate interne `check:github-actions` |
| OWASP ZAP baseline | Action épinglée au SHA du workflow | Cible DAST explicitement configurée | `.github/workflows/dast-zap-baseline.yml` | Workflow DAST ZAP | Aucun lancement implicite | Non | Workflow dédié | Audit DAST spécialisé | Référence `zap`, `NOT_RUN` par Quality Full | Artifact `zap-baseline-report` | Dépend d’une cible de test autorisée et de la disponibilité réseau; pas un scan local du code |
| TLA+ / TLC | TLC 1.8.0, JAR vérifié par SHA-256 | Trois modèles bornés nommés dans le script | `scripts/checks/check-formal-models.mjs`, `scripts/checks/formal/` | `npm run quality:formal` | Explicite/borné | Non | Exécution dédiée; pas d’inférence Quality Full | Audit formel séparé | Référence TLC; `NOT_RUN` par Quality Full | Sortie du check | Résultat borné aux modèles et invariants du script |
| PostgreSQL / pgTAP | Image/CLI selon workflow protégé; hôte isolé requis | Fixtures pgTAP, SQL proof et plans SQL distincts | `apps/web/supabase/tests/*.pgtap.sql`, workflows `supabase-*`, scripts SQL proof | Workflows de preuve PostgreSQL protégés | Seulement environment autorisé; Supabase local interdit | Préflight/CI selon le contrat SQL | SQL/Persistence/Security specialized; absent de `audit:quality -- all` | Référence SQL spécialisée | Manifestes de preuve et artifacts workflow | Tests statiques SQL ne prouvent pas RLS, grants, concurrence ou persistance exécutés |
| Node `node:test` | Node 24.22.1 | Suites scripts/tests Node explicitement sélectionnées | `package.json`, `scripts/ci/run-script-tests.mjs` | `npm run test:scripts` | Tests ciblés | Selon les chemins du hook | CI et FULL | Tests d’intégration de raccordements | Quality Full consomme les preuves correspondantes, ne remplace pas la suite | TAP/JUnit/console de commande | Commande complète et sélection prouvées par runner; campagne de tests n’est pas audit de production |

## Producteurs Quality Full et contrôles internes

Le catalogue courant comporte 33 identifiants. `inventory` est un input partagé;
les 32 producteurs publics/derivés sont exécutés ou qualifiés selon leur scope
et leurs dépendances :

`import-graph`, `architecture-boundary`, `public-facades`, `root-hygiene`,
`stack-doc-drift`, `scope-integrity`, `file-naming`, `path-integrity`, `cycles`,
`structure`, `modularity`, `top-heavy`, `dead-code`, `duplication`, `complexity`,
`maintainability`, `type-safety`, `workspace-lint`, `hotspots`, `coverage`,
`module-test-metrics`, `identical-tests`, `mutation`, `testability`,
`coverage-duplication`, `ui-density`, `documentation-maintainability`,
`documentation-governance`, `reference-drift`, `route-drift`, `quality-integrity`
et `debt-prioritization`.

Le registre `QUALITY_CONTROL_ROUTES` relie les producteurs aux owners natifs.
`QUALITY_CONTROL_EXCLUSIONS`, `QUALITY_COMMAND_DISPOSITIONS` et
`QUALITY_AUDIT_DISPOSITIONS` expliquent les commandes internes et audits qui
restent sous un owner fonctionnel, sécurité, intégrité, performance ou preuve
spécialisée. La suite d’inventaire échoue si une commande npm `check:`,
`quality:` ou `audit:` ou un script natif `scripts/checks/check-*.mjs` n’a ni
route ni disposition.

Les contrôles internes hors catalogue comprennent notamment les sentinelles
Git, secrets, contrats d’environnement et de dépendances, intégrité des chemins,
noms de fichiers, gouvernance des agents et de documentation, sécurité des
workflows, frontières d’imports, conventions UI, drift de routes, migrations
SQL, sécurité des actions et préflights publication. Leur owner reste leur
script/policy d’origine; Quality Full ne les ré-exécute pas tous comme une
seconde validation globale.

## Statuts, sélection et réutilisation des preuves

- `executionStatus` décrit l’exécution du producteur (`PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`).
- `policyStatus` décrit le verdict de politique; un finding métier ne devient pas une panne technique.
- `measurementStatus` distingue notamment `MEASURED`, `PARTIAL`, `STALE`, `NOT_MEASURED`, `EXCLUDED_JUSTIFIED`, `SKIPPED_BY_POLICY` et `MEASUREMENT_FAILED`.
- `SUSPENDED / NOT_RUN` représente une suspension; il ne vaut jamais succès.
- L’absence, corruption ou incompatibilité SHA/run/config d’une preuve reste indisponible ou en échec; pas de fallback vers un autre candidat.
- Sélecteurs `--scope`, `--files`, `--dir`, `--changed`, `--base-ref` changent les analyses permises. Le contrat enregistre scope demandé et analysé, provenance, exclusions et limites.
- Les archives et artefacts sont rattachés au SHA et au run ID. Un rapport d’un autre candidat ou d’une autre configuration ne prouve pas l’état courant.
- Les résultats et findings restent détenus par le producteur. Une projection Quality Full ne compte pas les références spécialisées comme findings et ne répète pas les scans.

## Ajout ou évolution d’un raccordement

1. Modifier le script/configuration natif et identifier sa commande, sa vraie sélection, exclusions, report et code de sortie.
2. Mettre à jour `quality-control-inventory.mjs` : route vers un producteur, disposition explicite, ou référence spécialisée si l’owner d’exécution est externe.
3. Ajouter un test discriminant : succès, finding, panne, sortie absente/malformée, scope et provenance pertinents.
4. Si Quality Full consomme le résultat, tester le trajet complet jusque `profile-all`, ZIP et références sans double comptage.
5. Actualiser cette matrice seulement à partir de la chaîne réellement implémentée et vérifier les liens de source.

## Limites effectivement établies

- Quality Full n’est pas le lanceur universel de tests, scanners, E2E, DAST, preuves PostgreSQL, mutation ou charge; il réutilise leurs producteurs/rapports attribuables et référence les contrôles externes.
- Le coverage producer ne transforme pas l’absence d’un rapport en zéro; `COVERAGE_ENFORCEMENT_SUSPENDED` neutralise le gate V8 défini par sa politique sans rendre une mesure inexistante disponible.
- jscpd a plusieurs scopes et exclusions propriétaires; l’agrégat n’étend pas l’analyse aux fichiers non sélectionnés.
- Les outils hébergés (CodeQL, SonarQube Cloud, Dependency Review, ZAP et Zizmor) dépendent de leurs workflows et services; le code local n’atteste pas leur résultat.
- Les appareils mobiles, le réseau d’avis de vulnérabilités, le serveur localhost k6 et l’instance SQL isolée sont des prérequis de leurs propriétaires, pas des succès substituables.
- L’inventaire ne prouve pas tous les fichiers applicatifs couverts par chaque analyse. Les rapports du run et leurs listes `analyzedScope`, sources, exclusions et compteurs restent la preuve du périmètre effectif.
