# Plan de performance CI/CD et cycle de contribution (PERF-05)

> **Statut : `PLAN`.** Ce document porte l'objectif résiduel `PERF-05` issu de la réception de `documentation/specs/performance-global-contribution/` (`SPEC-PERF-002`). Il ne constitue pas un contrat `CURRENT` de validation ni une preuve de gain mesuré.

## État de réception des exigences (`PERF-01` à `PERF-05`)

| ID | Objet | État | Owner canonique |
| --- | --- | --- | --- |
| `PERF-01` | Agrégation et réutilisation inter-SHA des preuves SQL exactes | `PASS` (attesté) | [`scripts/ci/reuse-supabase-sql-evidence.mjs`](../../scripts/ci/reuse-supabase-sql-evidence.mjs), [`scripts/ci/supabase-convergence-automation.mjs`](../../scripts/ci/supabase-convergence-automation.mjs) |
| `PERF-02` | Préflight SQL exhaustif rapportant tous les manques en une passe | `PASS` (attesté) | [`scripts/ci/supabase-migration-preflight.mjs`](../../scripts/ci/supabase-migration-preflight.mjs) |
| `PERF-03` | Sélection transitive Node et ressources littérales `readFileSync` en `DEVELOPMENT` | `PASS` (attesté) | [`scripts/ci/run-script-tests.mjs`](../../scripts/ci/run-script-tests.mjs) |
| `PERF-04` | Diagnostic causal requis après deux signatures d'échec identiques | `PASS` (attesté) | [`scripts/ci/validation-investigation-state.mjs`](../../scripts/ci/validation-investigation-state.mjs) |
| `PERF-05` | Réduction ≥ 50 % de la durée murale des cycles ordinaires (comparaison appariée) | `NON_MESURÉ` / objectif global non atteint | Ce document (`PLAN`) et [`ci-cd-metrics-report.md`](./ci-cd-metrics-report.md) |

## Références diagnostiques SQL (non comparables en avant/après apparié)

Les runs suivants servent uniquement de références diagnostiques (séparation attente de concurrence workflow vs queue runner vs exécution ; une campagne échouée ne vaut jamais réception) :

| Run ID | Événement | Verdict | Durée totale | Attente concurrence | Queue runner | `Start Supabase` | `db reset` | Preuves SQL | Clôture |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `50065286875` | `workflow_dispatch` | `PASS` | 499 s | 231 s | 7 s | 94 s | 33 s | 60 s | 23 s |
| `50072464039` | `push` | `FAIL` | 487 s | 221 s | 12 s | 109 s | 37 s | 9 s (`FAIL`) | 29 s |
| `50075417134` | `push` | `FAIL` | 502 s | 249 s | 4 s | 107 s | 37 s | 9 s (`FAIL`) | 25 s |

## Comparabilité et limites chiffrées de `PERF-05`

- **SQL (`241 s → 69 s`, −71,4 %)** et **Node (`313 s → 61 s`, −80,5 %)** : gains observés sur périmètres ciblés antérieurs, non généralisables sans protocole apparié (nombre de cibles, données, versions, type de runner, cache froid/chaud et exigences identiques).
- **Web (`web-static` `209–243 s`, `web-tests` `46–63 s`)**, **Mobile (`58 s` ou `SKIPPED`)**, **scénario fixture seule à deux cibles**, **scénario migration sensible** et **publisher Git** : aucune comparaison appariée avant/après n'est disponible (`NON_MESURÉ`).
- **Invariants conservés** : aucun affaiblissement des hooks, sécurité, AuthN/AuthZ/RLS, couverture ou fallbacks conservateurs ; aucune réutilisation ou déduplication ne doit occulter une obligation de preuve.

## Objectif ouvert

Produire les mesures appariées manquantes via [`npm run metrics:cicd`](./ci-cd-metrics-report.md) (séparant attente GitHub, préparation/cache, bootstrap/replay, assertions, artefacts, publication et temps de diagnostic) pour démontrer ou arbitrer l'objectif ≥ 50 % sur les six scénarios représentatifs.
