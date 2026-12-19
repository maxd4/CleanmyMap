# Comparaison des outils de lint et de formatage

> Statut **CANDIDAT**. ESLint reste le contrôle bloquant de Web et Mobile.
> Aucune migration ni modification des configurations de production n’est proposée par ce résultat.

## Méthode

Le script `scripts/benchmarks/lint-tool-comparison.mjs` collecte les fichiers JS, JSX, TS, TSX, MJS et CJS de `apps/web/src` et `apps/mobile`. Il exclut les dépendances, les répertoires générés et `eslint.config.mjs`. Les fichiers sont transmis explicitement aux quatre outils, en blocs de longueur bornée. Le gate Mobile réel reste vérifié séparément par sa commande habituelle.

ESLint utilise la configuration du workspace sans cache. Oxlint utilise ses règles par défaut, les extensions React, Next et import, ainsi que l’analyse typée et les quatre règles TypeScript de promesses et de boucle. Biome utilise son jeu recommandé isolé. Oxfmt fonctionne uniquement avec `--check`. Les jeux de règles diffèrent volontairement et les écarts de diagnostics ne constituent pas une mesure de bugs avérés.

Chaque outil est mesuré trois fois, sauf si le premier passage dépasse 30 secondes. Le tableau donne la médiane ou le passage unique, et le maximum RSS observé sur les passages. Sous Windows, le relevé additionne les pics de working set des processus observés dans l’arbre. Des processus très courts peuvent échapper au relevé. Le suivi ajoute une charge et les chiffres dépendent de la machine. Les blocs entraînent des démarrages répétés, notamment pour l’analyse typée. Le temps de démarrage du collecteur est exclu des durées.

## Résultats observés

Versions expérimentales isolées, Node 24.14.0, Windows. Les nombres de fichiers indiquent les fichiers déclarés traités par les outils. Les sources du checkout local pouvaient contenir des changements concurrents.

| Périmètre | Outil | Temps | RSS max observé | Fichiers | Erreurs | Avertissements |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Web | ESLint | 242,941 s, 1 passage | 1 072,8 MiB | 5 311 | 0 | 0 |
| Web | Oxlint typé | 64,485 s, 1 passage | 1 910,5 MiB | 5 311 | 0 | 980 |
| Web | Biome | 5,579 s | 49,8 MiB | 5 311 | 538 | 3 704 |
| Mobile | ESLint | 24,702 s | 1 354,8 MiB | 130 | 0 | 0 |
| Mobile | Oxlint typé | 2,062 s | 545,6 MiB | 130 | 38 | 48 |
| Mobile | Biome | 0,278 s | 47,8 MiB | 130 | 5 | 51 |

Oxfmt signale 4 570 fichiers Web à reformater en 3,807 s et 129 fichiers Mobile en 0,187 s. Les pics observés sont respectivement de 50,2 et 47,7 MiB. Le formatage par défaut est mesuré sur les fichiers existants. Un contrôle séparé sur deux fichiers TSX temporaires charge la feuille Web Tailwind v4 et accepte `flex p-4 text-sm` tout en signalant l’ordre inversé. Le tri est désactivé par défaut.

Les diagnostics ESLint étaient nuls sur ces passages. Les diagnostics candidats sont donc tous sans correspondance avec ESLint. Sur Web, Oxlint signale notamment 402 `no-base-to-string`, 117 `unbound-method` et 108 `no-thenable`. Sur Mobile, 38 `no-floating-promises` et 32 `no-meaningless-void-operator` dominent. Biome signale notamment 2 399 assertions non-nulles et 712 occurrences de `useLiteralKeys` sur Web. Ces chiffres reflètent aussi les différences de configuration.

Une revue ponctuelle des `no-thenable` Web montre des chaînes de requêtes simulées exposant intentionnellement `then` dans les fixtures Supabase. Les traiter comme des erreurs à corriger produirait du bruit pour ce contrat de test. L’échappement superflu relevé dans l’expression régulière de `chat-route.ts` mérite une revue locale. Les autres diagnostics candidats restent à examiner individuellement. Aucun taux de faux positifs n’a été établi.

## Décisions

- **Oxlint — EXPÉRIMENTER_PLUS**. Le gain de temps est intéressant. Les règles typées, les restrictions d’import propres aux couches Web et les règles SonarJS demandent une comparaison sur des cas réels. Le profil testé n’applique pas les options métier de restriction d’import. Le coût mémoire du passage Web typé est élevé.
- **Biome — NE_PAS_ADOPTER** comme gate de remplacement. Le profil recommandé génère une dette importante et la couverture des règles React Compiler, Next et SonarJS reste insuffisamment établie.
- **Oxfmt — EXPÉRIMENTER_PLUS**. Le contrôle TSX avec la feuille Tailwind v4 fonctionne sur la sonde. Le volume de différences de formatage justifie une revue séparée avant toute adoption.

## Triage Oxlint typé

Le contrôle a été répété en lecture seule avec Oxlint 1.98.0 et
oxlint-tsgolint 7.1.2000, sur les mêmes extensions et par blocs que le
benchmark. Mobile utilise les règles par défaut, les extensions React, Next et
import et les règles typées de promesses et de boucle. Les nombres ci-dessous
comptent les diagnostics par règle, y compris les diagnostics qui se recouvrent.
Le checkout peut évoluer pendant la mesure.

| Mobile, règle | Avant | Après | Classement et justification |
| --- | ---: | ---: | --- |
| `typescript/no-floating-promises` | 38 | 38 | FAUX_POSITIF_DOCUMENTÉ · appels d’enregistrement de tests `node:test` dans des fichiers `.test.mjs` ; le runner gère leur exécution. |
| `typescript/no-misused-spread` | 2 | 0 | VRAI_BUG_CORRIGÉ · `HeadersInit` accepte aussi des objets `Headers` et des listes de paires ; fusion via `Headers` en conservant les valeurs par défaut et les surcharges. |
| `unicorn/no-useless-fallback-in-spread` | 3 | 1 | VRAI_BUG_CORRIGÉ pour les deux fusions HTTP ci-dessus ; DIVERGENCE_STYLE_DIFFÉRÉE pour le repli de configuration Expo. |
| `typescript/no-meaningless-void-operator` | 32 | 32 | DIVERGENCE_STYLE_DIFFÉRÉE · marqueurs sur des callbacks ou des promesses déjà traitées ; une erreur de démarrage GPS précédemment ignorée est désormais signalée à l’utilisateur. |
| `typescript/no-base-to-string` | 3 | 3 | FAUX_POSITIF_DOCUMENTÉ pour les identifiants UUID renvoyés par la RPC et les libellés de repli ; le type générique de la réponse ne décrit pas ces champs. |
| `typescript/no-redundant-type-constituents` | 4 | 4 | DIVERGENCE_STYLE_DIFFÉRÉE · unions contenant `string`, conservées pour rendre les valeurs connues visibles dans le contrat. |
| `typescript/unbound-method` | 1 | 1 | FAUX_POSITIF_DOCUMENTÉ · `randomUUID` est appelé avec `globalThis.crypto` comme récepteur via `call`. |
| `unicorn/no-thenable` | 1 | 1 | FAUX_POSITIF_DOCUMENTÉ · double de requête Supabase intentionnellement assimilable à une promesse. |
| `next/no-assign-module-variable` | 1 | 1 | FAUX_POSITIF_DOCUMENTÉ · variable locale de test, sans réaffectation du module CommonJS. |
| `unicorn/prefer-string-starts-ends-with` | 1 | 1 | DIVERGENCE_STYLE_DIFFÉRÉE · expression régulière de suffixe équivalente à une vérification de fin de chaîne. |
| **Total Mobile** | **86** | **82** | 38 erreurs et 48 avertissements avant, 38 erreurs et 44 avertissements après, sur 130 fichiers. |

Les tests ciblés couvrent les différentes formes de `HeadersInit` et le rejet
du démarrage GPS. Les erreurs `node:test` restantes nécessitent un profil qui
distingue l’enregistrement des tests du code applicatif avant une éventuelle
activation bloquante.

Sur Web, le profil désactive les autres règles et active uniquement les trois
règles typées ci-dessous. Le passage porte sur 5 314 fichiers du checkout.

| Web, règle | Avant | Après |
| --- | ---: | ---: |
| `typescript/no-floating-promises` | 0 | 0 |
| `typescript/no-misused-promises` | 0 | 0 |
| `typescript/await-thenable` | 0 | 0 |

Les 980 avertissements du profil Web général du benchmark restent hors de ce
triage. Ils comprennent notamment 402 `no-base-to-string`, 117 `unbound-method`
et 108 `no-thenable`. Leur gravité et les contrats de test doivent être examinés
avant toute promotion.

### Audit typé optionnel

`npm run lint:typed:oxlint -- --scope=mobile` lance le profil typé Mobile du
benchmark. `--scope=web` limite Web aux règles
`typescript/no-floating-promises`, `typescript/no-misused-promises` et
`typescript/await-thenable`. `--scope=all` sélectionne les deux périmètres et
constitue la valeur par défaut. Les fichiers sont analysés en blocs séquentiels.

Le statut est `DIAGNOSTIC_OPTIONNEL`. Par défaut, les findings sont comptés et
la commande retourne 0. `--strict` retourne 1 si le périmètre contient un
finding. Une erreur d’exécution ou d’installation retourne 2. ESLint conserve
son gate bloquant avec `--max-warnings=0`.

`--json` écrit le rapport sur la sortie standard. Avec
`--sarif=<chemin>.sarif`, la commande crée un rapport SARIF 2.1.0 filtré et
refuse d’écraser un fichier existant. Les sources restent en lecture seule.
Par défaut, Oxlint 1.98.0 et oxlint-tsgolint 7.1.2000 sont installés dans un
répertoire temporaire extérieur au dépôt, supprimé en fin d’exécution.
`--tools-dir=<chemin-absolu>` réutilise une installation isolée existante.

Une promotion future exige une revue des faux positifs, des écarts de règles
et du coût mémoire sur les périmètres concernés, suivie d’une décision explicite
sur le gate et son intégration CI. Aucun gate Oxlint n’est activé ici.

### Décision d’outillage

- **ESLint** reste bloquant avec les configurations et seuils existants.
- **Oxlint** est recommandé en complément typé, à câbler ultérieurement en
  SARIF ou dans `audit:quality`. Les règles `no-misused-spread` et les trois
  règles de promesses Web sont des candidates à un profil ciblé. Le traitement
  des fichiers de tests et la revue des divergences Mobile précèdent un gate.
- **Biome** n’est pas retenu comme remplacement. **Oxfmt** reste différé dans
  l’attente d’une revue du formatage.

## Reproduction

Installer les outils dans un répertoire temporaire extérieur au dépôt avec `npm install --prefix <répertoire> --no-save --no-package-lock --ignore-scripts oxlint@1.98.0 @biomejs/biome@2.6.11 oxfmt@0.83.0 oxlint-tsgolint@7.1.2000`. Depuis la racine, lancer `node scripts/benchmarks/lint-tool-comparison.mjs --tools-dir=<chemin-absolu> --scope=both`. Les options `web` et `mobile` limitent le périmètre. La sortie JSON contient les décomptes, les exemples et les correspondances. `--inventory-only` produit uniquement l’inventaire. Le script écrit ses configurations temporaires hors du dépôt et les supprime à la fin.

Exécuter les tests avec `node --test scripts/benchmarks/lint-tool-comparison.test.mjs`.

## Inventaire des règles

Le tableau réunit les règles actives des configurations ESLint effectives sur des chemins représentatifs des couches Web et Mobile. Les options et la sévérité restent disponibles par chemin avec `--inventory-only`. Les restrictions propres à `lib/learning` et `lib/actions` dépendent des options du fichier concerné.

**COUVERTE** indique une règle de base disponible avec un comportement comparable sur le cas simple. **PARTIELLE** indique un équivalent potentiel dont les options ou la sémantique doivent être vérifiées. **ABSENTE** indique qu’aucun équivalent n’a été identifié dans cet inventaire. **NON_APPLICABLE** concerne Oxfmt pour toutes les règles de lint. La disponibilité d’une règle ne garantit pas son activation dans le profil expérimental.

| Règle ESLint | Oxlint | Biome |
| --- | --- | --- |
| `@next/next/google-font-display` | PARTIELLE · `nextjs/google-font-display` | ABSENTE |
| `@next/next/google-font-preconnect` | PARTIELLE · `nextjs/google-font-preconnect` | ABSENTE |
| `@next/next/inline-script-id` | PARTIELLE · `nextjs/inline-script-id` | ABSENTE |
| `@next/next/next-script-for-ga` | PARTIELLE · `nextjs/next-script-for-ga` | ABSENTE |
| `@next/next/no-assign-module-variable` | PARTIELLE · `nextjs/no-assign-module-variable` | ABSENTE |
| `@next/next/no-async-client-component` | PARTIELLE · `nextjs/no-async-client-component` | ABSENTE |
| `@next/next/no-before-interactive-script-outside-document` | PARTIELLE · `nextjs/no-before-interactive-script-outside-document` | ABSENTE |
| `@next/next/no-css-tags` | PARTIELLE · `nextjs/no-css-tags` | ABSENTE |
| `@next/next/no-document-import-in-page` | PARTIELLE · `nextjs/no-document-import-in-page` | ABSENTE |
| `@next/next/no-duplicate-head` | PARTIELLE · `nextjs/no-duplicate-head` | ABSENTE |
| `@next/next/no-head-element` | PARTIELLE · `nextjs/no-head-element` | ABSENTE |
| `@next/next/no-head-import-in-document` | PARTIELLE · `nextjs/no-head-import-in-document` | ABSENTE |
| `@next/next/no-img-element` | PARTIELLE · `nextjs/no-img-element` | ABSENTE |
| `@next/next/no-location-assign-relative-destination` | ABSENTE · `nextjs/no-location-assign-relative-destination` | ABSENTE |
| `@next/next/no-page-custom-font` | PARTIELLE · `nextjs/no-page-custom-font` | ABSENTE |
| `@next/next/no-script-component-in-head` | PARTIELLE · `nextjs/no-script-component-in-head` | ABSENTE |
| `@next/next/no-styled-jsx-in-document` | PARTIELLE · `nextjs/no-styled-jsx-in-document` | ABSENTE |
| `@next/next/no-sync-scripts` | PARTIELLE · `nextjs/no-sync-scripts` | ABSENTE |
| `@next/next/no-title-in-document-head` | PARTIELLE · `nextjs/no-title-in-document-head` | ABSENTE |
| `@next/next/no-typos` | PARTIELLE · `nextjs/no-typos` | ABSENTE |
| `@next/next/no-unwanted-polyfillio` | PARTIELLE · `nextjs/no-unwanted-polyfillio` | ABSENTE |
| `@typescript-eslint/await-thenable` | PARTIELLE · `typescript/await-thenable` | ABSENTE |
| `@typescript-eslint/ban-ts-comment` | PARTIELLE · `typescript/ban-ts-comment` | ABSENTE |
| `@typescript-eslint/no-array-constructor` | ABSENTE · `typescript/no-array-constructor` | ABSENTE |
| `@typescript-eslint/no-duplicate-enum-values` | PARTIELLE · `typescript/no-duplicate-enum-values` | PARTIELLE · `noDuplicateEnumValues` |
| `@typescript-eslint/no-empty-object-type` | PARTIELLE · `typescript/no-empty-object-type` | ABSENTE |
| `@typescript-eslint/no-explicit-any` | PARTIELLE · `typescript/no-explicit-any` | PARTIELLE · `noExplicitAny` |
| `@typescript-eslint/no-extra-non-null-assertion` | PARTIELLE · `typescript/no-extra-non-null-assertion` | ABSENTE |
| `@typescript-eslint/no-floating-promises` | PARTIELLE · `typescript/no-floating-promises` | PARTIELLE · `noFloatingPromises` |
| `@typescript-eslint/no-for-in-array` | PARTIELLE · `typescript/no-for-in-array` | ABSENTE |
| `@typescript-eslint/no-misused-new` | PARTIELLE · `typescript/no-misused-new` | ABSENTE |
| `@typescript-eslint/no-misused-promises` | PARTIELLE · `typescript/no-misused-promises` | PARTIELLE · `noMisusedPromises` |
| `@typescript-eslint/no-namespace` | PARTIELLE · `typescript/no-namespace` | PARTIELLE · `noNamespace` |
| `@typescript-eslint/no-non-null-asserted-optional-chain` | PARTIELLE · `typescript/no-non-null-asserted-optional-chain` | PARTIELLE · `noNonNullAssertedOptionalChain` |
| `@typescript-eslint/no-require-imports` | PARTIELLE · `typescript/no-require-imports` | ABSENTE |
| `@typescript-eslint/no-this-alias` | PARTIELLE · `typescript/no-this-alias` | ABSENTE |
| `@typescript-eslint/no-unnecessary-type-constraint` | PARTIELLE · `typescript/no-unnecessary-type-constraint` | ABSENTE |
| `@typescript-eslint/no-unsafe-declaration-merging` | PARTIELLE · `typescript/no-unsafe-declaration-merging` | ABSENTE |
| `@typescript-eslint/no-unsafe-function-type` | PARTIELLE · `typescript/no-unsafe-function-type` | ABSENTE |
| `@typescript-eslint/no-unused-expressions` | ABSENTE · `typescript/no-unused-expressions` | ABSENTE |
| `@typescript-eslint/no-unused-vars` | ABSENTE · `typescript/no-unused-vars` | ABSENTE |
| `@typescript-eslint/no-wrapper-object-types` | PARTIELLE · `typescript/no-wrapper-object-types` | PARTIELLE · `noBannedTypes` |
| `@typescript-eslint/prefer-as-const` | PARTIELLE · `typescript/prefer-as-const` | ABSENTE |
| `@typescript-eslint/prefer-namespace-keyword` | PARTIELLE · `typescript/prefer-namespace-keyword` | ABSENTE |
| `@typescript-eslint/triple-slash-reference` | PARTIELLE · `typescript/triple-slash-reference` | ABSENTE |
| `complexity` | PARTIELLE · `eslint/complexity` | PARTIELLE · `noExcessiveCognitiveComplexity` |
| `eqeqeq` | PARTIELLE · `eslint/eqeqeq` | PARTIELLE · `noDoubleEquals` |
| `import/no-anonymous-default-export` | ABSENTE | ABSENTE |
| `jsx-a11y/alt-text` | ABSENTE | PARTIELLE · `useAltText` |
| `jsx-a11y/aria-props` | ABSENTE | PARTIELLE · `useValidAriaProps` |
| `jsx-a11y/aria-proptypes` | ABSENTE | PARTIELLE · `useValidAriaValues` |
| `jsx-a11y/aria-unsupported-elements` | ABSENTE | ABSENTE |
| `jsx-a11y/role-has-required-aria-props` | ABSENTE | ABSENTE |
| `jsx-a11y/role-supports-aria-props` | ABSENTE | ABSENTE |
| `max-lines` | PARTIELLE · `eslint/max-lines` | PARTIELLE · `noExcessiveLinesPerFile` |
| `max-lines-per-function` | PARTIELLE · `eslint/max-lines-per-function` | PARTIELLE · `noExcessiveLinesPerFunction` |
| `no-eval` | COUVERTE · `eslint/no-eval` | PARTIELLE · `noGlobalEval` |
| `no-implied-eval` | PARTIELLE · `eslint/no-implied-eval` | PARTIELLE · `noImpliedEval` |
| `no-new-func` | COUVERTE · `eslint/no-new-func` | ABSENTE |
| `no-restricted-imports` | PARTIELLE · `eslint/no-restricted-imports` | PARTIELLE · `noRestrictedImports` |
| `no-var` | PARTIELLE · `eslint/no-var` | PARTIELLE · `noVar` |
| `prefer-const` | PARTIELLE · `eslint/prefer-const` | PARTIELLE · `useConst` |
| `prefer-rest-params` | PARTIELLE · `eslint/prefer-rest-params` | ABSENTE |
| `prefer-spread` | PARTIELLE · `eslint/prefer-spread` | ABSENTE |
| `react-hooks/config` | ABSENTE · `react/config` | ABSENTE |
| `react-hooks/error-boundaries` | PARTIELLE · `react/error-boundaries` | ABSENTE |
| `react-hooks/exhaustive-deps` | PARTIELLE · `react/exhaustive-deps` | PARTIELLE · `useExhaustiveDependencies` |
| `react-hooks/gating` | ABSENTE · `react/gating` | ABSENTE |
| `react-hooks/globals` | PARTIELLE · `react/globals` | ABSENTE |
| `react-hooks/immutability` | PARTIELLE · `react/immutability` | ABSENTE |
| `react-hooks/incompatible-library` | PARTIELLE · `react/incompatible-library` | ABSENTE |
| `react-hooks/preserve-manual-memoization` | PARTIELLE · `react/preserve-manual-memoization` | ABSENTE |
| `react-hooks/purity` | PARTIELLE · `react/purity` | ABSENTE |
| `react-hooks/refs` | PARTIELLE · `react/refs` | ABSENTE |
| `react-hooks/rules-of-hooks` | PARTIELLE · `react/rules-of-hooks` | PARTIELLE · `useHookAtTopLevel` |
| `react-hooks/set-state-in-effect` | PARTIELLE · `react/set-state-in-effect` | ABSENTE |
| `react-hooks/set-state-in-render` | PARTIELLE · `react/set-state-in-render` | ABSENTE |
| `react-hooks/static-components` | PARTIELLE · `react/static-components` | ABSENTE |
| `react-hooks/unsupported-syntax` | PARTIELLE · `react/unsupported-syntax` | ABSENTE |
| `react-hooks/use-memo` | PARTIELLE · `react/use-memo` | ABSENTE |
| `react/jsx-key` | PARTIELLE · `react/jsx-key` | PARTIELLE · `useJsxKeyInIterable` |
| `react/jsx-max-depth` | PARTIELLE · `react/jsx-max-depth` | ABSENTE |
| `react/jsx-no-comment-textnodes` | PARTIELLE · `react/jsx-no-comment-textnodes` | ABSENTE |
| `react/jsx-no-duplicate-props` | PARTIELLE · `react/jsx-no-duplicate-props` | PARTIELLE · `noDuplicateJsxProps` |
| `react/jsx-no-target-blank` | PARTIELLE · `react/jsx-no-target-blank` | ABSENTE |
| `react/jsx-no-undef` | PARTIELLE · `react/jsx-no-undef` | ABSENTE |
| `react/jsx-uses-react` | ABSENTE · `react/jsx-uses-react` | ABSENTE |
| `react/jsx-uses-vars` | ABSENTE · `react/jsx-uses-vars` | ABSENTE |
| `react/no-children-prop` | PARTIELLE · `react/no-children-prop` | PARTIELLE · `noChildrenProp` |
| `react/no-danger-with-children` | PARTIELLE · `react/no-danger-with-children` | PARTIELLE · `noDangerouslySetInnerHtmlWithChildren` |
| `react/no-deprecated` | ABSENTE · `react/no-deprecated` | ABSENTE |
| `react/no-direct-mutation-state` | PARTIELLE · `react/no-direct-mutation-state` | ABSENTE |
| `react/no-find-dom-node` | PARTIELLE · `react/no-find-dom-node` | ABSENTE |
| `react/no-is-mounted` | PARTIELLE · `react/no-is-mounted` | ABSENTE |
| `react/no-render-return-value` | PARTIELLE · `react/no-render-return-value` | PARTIELLE · `noRenderReturnValue` |
| `react/no-string-refs` | PARTIELLE · `react/no-string-refs` | ABSENTE |
| `react/no-unescaped-entities` | PARTIELLE · `react/no-unescaped-entities` | ABSENTE |
| `react/no-unknown-property` | PARTIELLE · `react/no-unknown-property` | PARTIELLE · `noUnknownProperty` |
| `react/require-render-return` | PARTIELLE · `react/require-render-return` | ABSENTE |
| `sonarjs/no-all-duplicated-branches` | ABSENTE | ABSENTE |
| `sonarjs/no-collection-size-mischeck` | ABSENTE | ABSENTE |
| `sonarjs/no-duplicated-branches` | ABSENTE | ABSENTE |
| `sonarjs/no-identical-expressions` | ABSENTE | ABSENTE |
| `sonarjs/no-ignored-return` | ABSENTE | ABSENTE |
| `sonarjs/no-use-of-empty-return-value` | ABSENTE | ABSENTE |
