# Convention de nommage des fichiers

Statut : `CURRENT`

## Convention applicable

CleanMyMap conserve son historique et applique la convention aux nouveaux
fichiers suivis par Git :

| Surface | Convention actuelle |
| --- | --- |
| Fichiers applicatifs JS/TS et déclarations TypeScript | `kebab-case` sur `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`; les déclarations `.d.ts`, `.d.mts` et `.d.cts` suivent la même règle sur leur basename (`shared.d.mts`) |
| Symboles React, classes et types | `PascalCase` dans le code, indépendamment du nom de fichier |
| Fonctions et variables TS | `camelCase` dans le code |
| Tests exécutables JS/TS | `<module>.test.<extension>` (`kebab-case`) sur `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` ; les specs Playwright sous `e2e/` suivent `<module>.spec.<ts\|mts\|js\|mjs>` |
| Helpers, fixtures et mocks colocalisés | `<module>.test-helpers.<ext>`, `<module>.test-fixtures.<ext>`, `<module>.test-mocks.<ext>` (`kebab-case`, sans suffixe terminal `.test.<ext>`) ; les supports partagés résident dans le répertoire de support propre au runtime |
| Python | modules PEP 8 en `snake_case` (`_name.py` valide) et conventions `pytest` sous `tests/` (`test_*.py`, `*_test.py`, `conftest.py`) |
| Migrations Supabase | `YYYYMMDDHHMMSS_snake_case.sql` |
| Fichiers réservés Next.js | noms imposés (`page.tsx`, `route.ts`, `layout.tsx`, etc.), explicitement exemptés |
| Configuration et documentation | classées et auditées, mais non soumises à une normalisation cosmétique dans ce lot |
| Generated/vendor | exclus du contrôle de convention |

## Rôle des extensions

| Extension | Usage de référence |
| --- | --- |
| `.md` | Documentation interne canonique : gouvernance, instructions d'agents, skills, architecture, contrats métier et protocoles scientifiques. Les guides externes versionnés gardent leur format natif. |
| `.mdx` | Contenu Web éditorial ou pédagogique futur mêlant texte et composants React. Cet usage reste `PLAN`; aucun fichier `.md` existant n'est renommé pour l'adopter. |
| `.tsx` | Pages applicatives Next, composants React et interfaces nécessitant JSX/TSX. |
| `.ts` | Logique métier, calculs scientifiques, services, contrats, utilitaires et configuration typée sans JSX. |
| `.json` | Données et configurations structurées consommées selon un schéma ou un contrat explicite; pas de logique métier exécutable. |

Les nouveaux fichiers `.mdx` suivent le basename `kebab-case` des autres
fichiers documentaires. Le rôle Web, les contraintes d'exécution et le statut
futur de MDX sont définis par les [frontières frontend/backend](../architecture/frontend-backend-boundaries.md#contenu-web-éditorial-plan).

L’extension décrit le contrat de runtime ou de déclaration : `.mjs` reste ESM,
`.cjs` reste CommonJS, `.mts` et `.cts` conservent leurs variantes TypeScript,
et les extensions `.d.*` désignent des déclarations. `.js`, `.jsx`, `.ts` et
`.tsx` restent soumis aux configurations de leur package et de leur
compilateur. Le contrôle de nommage valide les basenames et suffixes ; la
cohérence de syntaxe et de runtime relève du typecheck et des outils configurés
pour chaque package.

Un marqueur terminal `.test.*` ou `.spec.*` classe d’abord le fichier
TypeScript comme test exécutable, avant l’examen des répertoires `fixtures` ou
`support`. Un helper tel que `route.test.helpers.ts` n’a pas ce marqueur
terminal et reste donc un support de test ; un segment de chemin `fixtures` ou
`support` ne peut pas reclasser une spec exécutable.

Un token minuscule unique (`route.ts`, `config.ts`) est accepté comme forme
mono-segment de `kebab-case`. Les segments composés séparés par un point ne
sont acceptés que lorsqu’ils sont tous en `kebab-case`.

## Mesure de départ

L’inventaire au SHA de base `f6fbe0fbe85afd72404b777a128e519c35eaddfb`
contient 8 311 chemins suivis. Il a révélé 31 violations actives, toutes
historiquement couvertes par la baseline. Les renommages et corrections de
références donnent ensuite zéro violation sur l’inventaire projeté.

| Catégorie | Distribution mesurée après correction |
| --- | --- |
| JS/TS applicatifs | 3 177 `kebab-case` |
| Tests exécutables JS/TS | 2 600 suffixes `.test.*` et 23 specs Playwright |
| Tests SQL | 104, classés hors des suffixes exécutables JS/TS |
| Supports de tests JS/TS | 100 `kebab-case` |
| Python | 59 modules `snake_case`, dont 22 tests pytest conformes |
| Migrations SQL | 645 timestampées Supabase conformes |
| Next reserved | 379 noms imposés conservés |
| Configuration | 110 |
| Documentation | 850 |
| Generated/vendor | 122, exclus |
| Autres fichiers suivis | 139 |

Un segment de chemin nommé `test` seul, comme dans
`apps/web/src/app/api/email/test/route.ts`, ne suffit pas à classer une source
applicative comme test.

## Ratchet et baseline

Le contrôle `scripts/checks/check-file-naming.mjs` ne lit que `git ls-files`.
Il compare les chemins avec des séparateurs `/` sans réduire la casse, ce qui
conserve le même résultat sous Windows et Linux.

Le contrôle complémentaire `scripts/checks/check-path-integrity.mjs` réutilise
exactement ce même inventaire Git. Il signale comme `FAIL` uniquement les
problèmes objectifs pouvant changer le chemin selon la plateforme : collision
insensible à la casse, collision après normalisation Unicode NFC, ou collision
combinant ces deux comparaisons (un seul finding combiné par chemin), nom
réservé Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1` à `COM9`, `LPT1` à `LPT9`,
ainsi que `COM¹` à `COM³` et `LPT¹` à `LPT³`), caractère interdit, séparateur
`\\` ambigu ou suffixe de segment terminé par un point ou un espace. Les
exceptions historiques sont déclarées dans cette baseline par
chemin et par règle ; elles ne désactivent pas le contrôle pour les nouveaux
chemins. `--dry-run` effectue l'analyse complète sans écrire d'artefact ni
modifier le dépôt.

La baseline versionnée est
[`scripts/checks/file-naming-baseline.json`](../../scripts/checks/file-naming-baseline.json).
Elle ne contient plus d’exception de nommage; les motifs historiques ont été
corrigés à leur source. Les helpers, fixtures et scénarios TypeScript conformes
sont validés comme supports en `kebab-case`.

Le contrôle échoue lorsqu’un chemin suivi introduit une violation absente de
la baseline. Il échoue aussi lorsqu’une entrée de baseline devient obsolète,
ou lorsqu’une exception retirée est réintroduite sans être requalifiée. Tous
les fichiers non conformes identifiés ont été renommés et leurs références
maintenues ont été actualisées.

Le producteur natif et la consolidation exposent séparément `activeDebtViolations`
(toutes les violations observées, y compris les chemins sous baseline),
`policyViolations` (violations non couvertes par la baseline) et
`baselineAccepted`. Un statut `PASS` décrit uniquement le ratchet de politique;
il ne signifie pas que la dette active totale est nulle. L’appartenance à la
baseline n’est pas une justification de maintien et ne remplace pas la
correction ou une exception technique démontrée.

`check:file-naming --json` expose aussi `reviewCandidates`. Ces candidats sont
toujours `blocking: false` : ils documentent un basename générique (`utils`,
`helpers`, `manager`, `misc`), une réutilisation entre domaines ou un mélange
de conventions dans un même répertoire. Ils fournissent un motif et les
chemins concernés pour une revue humaine ; une heuristique seule ne justifie
ni `FAIL`, ni renommage, ni ajout d’exception.

Le mode `check:file-naming --rank-candidates` ajoute, pour chaque candidat,
le nombre de fichiers suivis qui le référencent par import statique, import
dynamique ou mention directe de chemin. Il trie les candidats par nombre de
consommateurs croissant ; `--rank-candidates --json` expose ce nombre dans
`consumerCount`. Ce classement est une aide à la priorisation, pas une preuve
qu’un renommage est sans risque : vérifier aussi les usages dynamiques,
contrats externes et fichiers générés concernés.

Traiter les noms au fil de l’eau quand le module est déjà modifié, ou par
petits lots de candidats à faible blast radius (0 à 2 fichiers importateurs).
Mettre à jour et valider toutes les références d’un candidat retenu. Garder
les candidats à impact plus élevé pour une revue et un lot dédiés.

Les deux contrôles sont exécutés par `checks:development`, avec une estimation de
deux secondes pour le nommage et une seconde pour l’intégrité des chemins.
Les fixtures déterministes couvrent les fichiers réservés Next, un fichier
applicatif kebab, un test canonique, `action-step-location.tsx`, Python, une
migration timestampée et un fichier generated/vendor.
