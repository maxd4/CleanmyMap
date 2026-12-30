# Pipeline ordonné des commandes avant et après publication d'un lot Codex

Statut : `CURRENT` (relevé le 30 décembre 2026). Ce document est un guide synthétique d'exploitation et d'arbitrage des commandes autour de la publication d'un lot Codex. Les contrats normatifs restent [AGENTS.md](../../AGENTS.md), [TESTING.md](./TESTING.md), [validation-execution-guardrails.md](./validation-execution-guardrails.md), [testing-quality-coverage.md](./testing-quality-coverage.md) et [scripts/AGENTS.md](../../scripts/AGENTS.md).

## Légende

- **Score d'importance** : `/5` (`5/5` = critique sécurité, intégrité ou publication ; `4/5` = fort filet de régression ; `3/5` = qualité/maintenabilité utile ; `2/5` = complémentaire ; `1/5` = optionnel/hors flux quotidien).
- **Temps moyen** : ordres de grandeur observés sur ce dépôt en solo (sans contention multi-sessions). En parallèle sans file d'attente, les contrôles V8 typés et Vitest peuvent doubler ou tripler.
- **État** :
  - `ACTIVÉE` : exécutée systématiquement ou automatiquement dans le flux courant.
  - `CONDITIONNELLE` : exécutée seulement si le périmètre touché le justifie (Web, SQL, Mobile, dépendances, etc.).
  - `HORS DEVELOPMENT` : disponible, réservée aux demandes explicites `FULL` / `RELEASE` / audits.
  - `SUSPENDUE` : suspendue temporairement par gouvernance (ex. E2E du 13 décembre 2026 au 13 mars 2027 inclus, sauf demande explicite).

## 1. Ordre chronologique complet des commandes

### Phase 0 — Ouverture de session et contexte

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 1 | `npm run session:compact` (ou `session:bootstrap`) | Charge le contexte compact de session et contrôle le budget d'instructions permanentes. | Fichiers de gouvernance (`AGENTS.md`, docs de session) et `.local/`. | ~1–3 s | ~1–3 s | 2/5 | `ACTIVÉE` |
| 2 | `npm run session:budget` | Vérifie que les fichiers d'instructions chargés en permanence respectent le budget de tokens. | `AGENTS.md`, `*/AGENTS.md` et règles associées. | ~1–2 s | ~1–2 s | 2/5 | `CONDITIONNELLE` (modif règles/docs) |

### Phase 1 — Validations ciblées par workspace (pendant le développement)

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 3 | `npm run test -w apps/web -- <chemins>` | Exécute Vitest uniquement sur les tests TypeScript/TSX ciblés (sans couverture globale). | Tests et modules sous `apps/web/src/`. | ~3–15 s | ~20–90 s | 5/5 | `CONDITIONNELLE` (lot Web) |
| 4 | `node --test <chemins.test.mjs>` | Exécute les tests Node natifs sur les scripts d'outillage et de CI. | Tests et modules sous `scripts/`. | ~0,5–5 s | ~5–20 s | 5/5 | `CONDITIONNELLE` (lot scripts) |
| 5 | `node scripts/ci/validate-sql-syntax.mjs --changed-file=<sql>` | Valide la syntaxe SQL des migrations et fichiers pgTAP modifiés sans Docker/Supabase local. | `apps/web/supabase/migrations/` et `apps/web/supabase/tests/`. | ~1–5 s | ~5–15 s | 5/5 | `CONDITIONNELLE` (lot SQL) |
| 6 | `npm run audit:supabase-migration-trees` | Contrôle l'unicité des horodatages et l'absence de doublons/dérives dans l'arbre des migrations canoniques. | `apps/web/supabase/migrations/`. | ~2–5 s | ~2–5 s | 5/5 | `CONDITIONNELLE` (lot SQL) |
| 7 | `npm run supabase:migration:preflight -- --dry-run` | Vérifie la compatibilité et la file de convergence des migrations (nécessite une CLI liée valide). | `apps/web/supabase/` et métadonnées distantes. | ~10–30 s | ~15–45 s | 5/5 | `CONDITIONNELLE` (lot SQL ; parfois `BLOCKED` si CLI non liée) |
| 8 | `npm run mobile:test` / `mobile:typecheck` / `mobile:lint` | Vérifie tests, types et lint du workspace Expo. | `apps/mobile/`. | ~10–30 s | ~30–120 s | 4/5 | `CONDITIONNELLE` (lot Mobile) |
| 9 | `npm run typecheck -w apps/web` | Lance `next typegen` puis la compilation TypeScript des projets Web (runtime + tests). | `apps/web/src/` et configurations `tsconfig`. | ~30–90 s | ~60–180 s | 5/5 | `CONDITIONNELLE` (lot Web) |
| 10 | `npm run lint -w apps/web` | Exécute ESLint sur le workspace Web (règles syntaxiques et React/Next). | `apps/web/src/` et config ESLint. | ~15–45 s | ~45–150 s | 3/5 | `CONDITIONNELLE` (lot Web) |
| 11 | `npm run security:secrets` | Scanne les fichiers à la recherche de secrets, clés ou tokens exposés. | Tout le lot / arbre candidat. | ~2–8 s | ~5–15 s | 5/5 | `ACTIVÉE` (aussi dans les hooks) |
| 12 | `npm run test:security` | Lance le jeu de tests de sécurité ciblé Web (AuthN/AuthZ, limites, validations). | Suites sécurité sous `apps/web/src/`. | ~10–25 s | ~15–40 s | 5/5 | `CONDITIONNELLE` (lot sensible) |
| 13 | `git diff --check -- <chemins>` | Vérifie l'absence d'espaces finaux parasites, de marqueurs de conflit et d'erreurs d'espacement. | Fichiers exacts du lot. | <1 s | <2 s | 3/5 | `ACTIVÉE` |

### Phase 2 — Contrôle qualité différentiel du lot (avant commit)

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 14 | `npm run check:lot-quality -- --base-ref=<ref> --files=<liste>` | Orchestrateur différentiel protégé par une file d'attente séquentielle locale (`<git-common-dir>/cleanmymap-lot-quality.lock`). Les garde-fous statiques restent bloquants; les alertes `near-*` sont consultatives et la couverture V8 est opt-in en local. | Fichiers du lot + lecture du graphe `apps/web/`, `scripts/` et baselines sous `scripts/checks/`. | ~30–90 s (doc/scripts) | ~3–8 min (code Web) | 4/5 | `ACTIVÉE` (et relancé par le publisher) |

Détail interne des sous-moteurs exécutés par `check:lot-quality` :

| Sous-moteur | Rôle | Temps typique observé (solo, 11–12 fichiers) | Importance |
|---|---|---:|---:|
| `complexity` | Empêche l'augmentation de complexité cyclomatique ou de longueur des fonctions modifiées. | ~36–47 s | 3/5 |
| `top-heavy` | Bloque le dépassement des seuils lignes/octets ou la croissance des baselines historiques. | ~36–47 s | 3/5 |
| `quality-gaming` | Bloque compressions de lignes, exemptions abusives et autres contournements; les alertes de proximité des seuils de complexité/longueur sont affichées comme avertissements consultatifs. | ~36–47 s | 3/5 |
| `cycles` | Détecte tout nouveau cycle d'imports introduit par le lot. | ~36–47 s | 4/5 |
| `dead-code` / `unused-vars` | Repère nouveaux exports morts, imports et variables inutilisés. | ~5–20 s | 3/5 |
| `lint` | Exécute ESLint ciblé uniquement sur les fichiers modifiés du lot. | ~5–25 s | 3/5 |
| `baseline-tighten` | Empêche l'assouplissement injustifié des baselines qualité. | ~2–10 s | 4/5 |
| `type-safety` | Lance ESLint en mode typé (`ts.Program` complet en worker V8 borné par la RAM libre via `os.freemem()`). | ~53–58 s | 4/5 |
| `coverage` (V8 ciblé + `Vitest related`) | N'est pas lancé par défaut par le gate local. `--with-coverage` ou `LOT_QUALITY_WITH_COVERAGE=1` l'active; la CI conserve son runner ciblé pour les changements Web concernés. | ~10 s à ~5 min | 4/5 |

> [!NOTE]
> Un seul `check:lot-quality` doit tourner à la fois sur le checkout. La queue séquentielle locale (`scripts/checks/lot-quality-queue.mjs`) sérialise automatiquement les exécutions concurrentes pour éviter l'effondrement du plafond mémoire V8 (`os.freemem()`) et les crashs OOM (`exit 134`).

Les contrôles locaux gardent les seuils et tests directs. Les deux alertes
`near-complexity-threshold` et `near-function-length-threshold` sont visibles
dans la sortie sous `QUALITY_WARNING` et ne font pas échouer le lot. Pour
mesurer le plancher V8 ciblé localement, ajouter `--with-coverage` à
`check:lot-quality` ou définir `LOT_QUALITY_WITH_COVERAGE=1`. Le workflow
`ci.yml` continue de lancer `run-targeted-web-coverage.mjs` pour les lots
Web dont le scope active `web-coverage`.

### Phase 3 — Contrôles rapides et réception `DEVELOPMENT`

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 15 | `npm run checks:changed:quick` (ou `:staged:quick`) | Contrôles rapides sur les fichiers changés/indexés (Web/Python) sans build complet. | `apps/web/`, `maintenance/python/` et `scripts/checks/`. | ~10–30 s | ~30–120 s | 3/5 | `CONDITIONNELLE` |
| 16 | `npm run checks:development` | Plan de validation officiel en mode `DEVELOPMENT` (`validation-mode-development.mjs`), sans `FULL` ni E2E. | Périmètre détecté sur le diff (`apps/web/`, `apps/mobile/`, `scripts/`, `supabase/`). | ~30–120 s | ~3–8 min | 4/5 | `ACTIVÉE` (à la demande) |
| 17 | `npm run check:reception -- --profile=development --base-ref=<ref>` | Évalue l'état de réception d'un lot runtime (périmètre couvert, scénarios critiques requis, preuve qualité). | Base Git, candidat committé et preuves sous `artifacts/` / rapports locaux. | ~5–15 s | ~15–45 s | 3/5 | `ACTIVÉE` (lots runtime) |

### Phase 4 — Hooks Git, commit attribué et publication `main`

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 18 | `npm run precommit:guard` | Hook `pre-commit` (PowerShell) : sérialise via verrou de finalisation, vérifie les sentinelles de workspace indexées, lance les checks rapides/SQL/secrets sur le staged. | Fichiers staged, `scripts/ci/pre_commit_guard.ps1` et `scripts/checks/`. | ~10–40 s | ~30–120 s | 5/5 | `ACTIVÉE` (auto au commit) |
| 19 | `npm run prepush:guard` | Hook `pre-push` (PowerShell) : vérifie les attestations de commits, les frontières sensibles, la cohérence du push fast-forward et les gardes statiques. | Plage de commits à pousser, `scripts/ci/pre_push_guard.ps1`. | ~15–60 s | ~45–180 s | 5/5 | `ACTIVÉE` (auto au push) |
| 20 | `npm run publish:main` | Orchestrateur canonique de publication sur `main` : verrou de finalisation R05, `fetch`/`reconcile` fast-forward, vérification d'attestation, `check:lot-quality`, garde pré-commit, push et vérification distante. | Index temporaire isolé, historique Git, `scripts/ci/publish-main*.mjs`. | ~1–3 min | ~4–10 min | 5/5 | `ACTIVÉE` |

### Phase 5 — Build, `FULL`, couverture globale, E2E et Release

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Petit lot | Grand lot | Importance | État |
|---:|---|---|---|---:|---:|---:|---|
| 21 | `npm run build` | Build de production Next.js (`apps/web`), compilation des routes, bundles et types serveur/client. | `apps/web/` et `.next/`. | ~1,5–4 min | ~2–5 min | 4/5 | `CONDITIONNELLE` (avant déploiement / changement de build) |
| 22 | `npm run vercel:deploy:preflight` | Vérifie la compatibilité de déploiement Vercel (config, env contracts, quotas). | `apps/web/`, config Vercel et `scripts/ci/`. | ~15–30 s | ~20–45 s | 4/5 | `CONDITIONNELLE` (avant déploiement) |
| 23 | `npm run test:coverage` | Lance la suite complète Vitest Web avec instrumentation V8 (`--full-suite`). | Tout `apps/web/src/`. | ~4–10 min | ~4–10 min | 3/5 | `HORS DEVELOPMENT` |
| 24 | `npm run test:coverage:node` | Couverture complète des scripts Node (`scripts/`). | `scripts/` (`*.test.mjs`). | ~1–3 min | ~1–3 min | 3/5 | `HORS DEVELOPMENT` |
| 25 | `npm run test:coverage:python` | Couverture complète des scripts Python. | `maintenance/python/`. | ~15–60 s | ~15–60 s | 2/5 | `HORS DEVELOPMENT` |
| 26 | `npm run mobile:coverage` / `quality:mobile-coverage` | Couverture complète et contrôle de seuils du workspace Mobile. | `apps/mobile/`. | ~1–3 min | ~1–3 min | 3/5 | `HORS DEVELOPMENT` |
| 27 | `npm run checks:full` (alias `checks`, `checks:global`) | Campagne complète `FULL` couvrant statique, sécurité, tests, couvertures et contrats transversaux. | Tout le monorepo. | ~10–25 min | ~10–25 min | 4/5 | `HORS DEVELOPMENT` (demande explicite) |
| 28 | `npm run test:e2e` / `checks:full:e2e` / `checks:changed:e2e` | Campagnes Playwright navigateur (public, authentifié, compatibilité navigateurs, visuel). | `e2e/` et serveur Next local/CI. | ~5–15 min | ~10–30 min | 3/5 | `SUSPENDUE` (13/12/2026–13/03/2027 sauf demande explicite) |
| 29 | `npm run mobile:maestro:e2e` | Scénarios E2E natifs Maestro sur appareil/émulateur. | `apps/mobile/`. | ~5–15 min | ~5–15 min | 2/5 | `SUSPENDUE` / manuelle |
| 30 | `npm run pre-release:check` / `npm run release:check` | Barrières finales avant mise en production/release (build, env, sécurité, artefacts, politiques). | Monorepo entier et `scripts/ci/`. | ~5–15 min | ~5–15 min | 5/5 | `HORS DEVELOPMENT` (avant release) |

### Phase 6 — CI/CD GitHub Actions (exécutée à distance après push sur `main`)

Ces workflows ne bloquent pas l'écriture locale mais déterminent l'état distant vérifié en revue (`PASS_LOCAL_CI_PENDING`).

| Workflow | Rôle | Durée typique distante | Importance | État |
|---|---|---:|---:|---|
| `ci.yml` | Détection de scope, `quality-static`, `secret-audit`, `web-static` (typecheck/lint), `node-coverage`, `web-coverage`, `web-build` (selon périmètre). | ~3–12 min | 5/5 | `ACTIVÉE` (auto sur push) |
| `codeql.yml` | Analyse statique de sécurité sémantique GitHub CodeQL. | ~5–15 min | 5/5 | `ACTIVÉE` (auto sur push) |
| `quality-sarif.yml` | Génère et téléverse le SARIF de dette qualité. | ~2–6 min | 3/5 | `ACTIVÉE` (auto sur push) |
| `supabase-sql-proof.yml` | Exécute les preuves pgTAP et de concurrence sur base PostgreSQL éphémère. | ~5–15 min | 5/5 | `CONDITIONNELLE` (lot SQL) |
| `supabase-convergence.yml` | Convergence des migrations Supabase publiées. | ~2–8 min | 5/5 | `CONDITIONNELLE` (lot SQL) |
| `supabase-backup*.yml` | Sauvegarde et preuve de restauration chiffrée. | ~3–10 min | 4/5 | `CONDITIONNELLE` / planifiée |
| `script-portability.yml` | Vérifie la portabilité cross-platform des scripts. | ~2–5 min | 3/5 | `CONDITIONNELLE` (lot scripts) |
| `e2e-supabase.yml` | E2E navigateur contre base Supabase éphémère. | ~10–25 min | 3/5 | `ACTIVÉE` auto côté GitHub (non inspectée/relancée par les agents pendant la suspension) |
| `dast-zap-baseline.yml` / `scorecard.yml` / `zizmor.yml` | Audits sécurité complémentaires (DAST, Supply Chain, sécurité workflows). | ~2–10 min | 3/5 | Planifiée / manuelle |
| `sonarqube-manual.yml` | Scan SonarQube complet (lancé uniquement sur demande explicite). | ~5–15 min | 2/5 | `HORS DEVELOPMENT` (manuel) |

### Phase 7 — Clôture de session

| Ordre | Commande | Fonctionnement | Fichiers / dossiers impliqués | Temps | Importance | État |
|---:|---|---|---|---:|---:|---|
| 31 | `npm run session:close -- --done "..." --next "..." --risk "..."` | Enregistre l'état local de fin de session (non committé). | `.local/session-close/latest-session.md`. | ~1 s | 2/5 | `ACTIVÉE` |

---

## 2. Commandes qu'on peut désactiver ou alléger temporairement (gains vs pertes)

> [!WARNING]
> **Ne jamais désactiver** (ligne rouge sécurité/intégrité) : `security:secrets`, `typecheck` (sur lot Web), `validate-sql-syntax.mjs` / `audit:supabase-migration-trees` (sur lot SQL), `precommit:guard`, `prepush:guard`, `publish:main` et les tests directs du lot.

Voici les seuls leviers réalistes pour accélérer les lots multi-writer sans compromettre la sécurité :

| Commande / étape | Action temporaire possible | Ce qu'on y gagne | Ce qu'on y perd / risques | Recommandation |
|---|---|---|---|---|
| **Sous-moteur `coverage` (Vitest `related` + V8) dans `check:lot-quality`** | Désactivé par défaut en local; l'activer ponctuellement avec `--with-coverage` ou `LOT_QUALITY_WITH_COVERAGE=1`. | Évite les relances V8 locales de 2 à 5 min et 1 à 2 Go de RAM pour chaque candidat. | Pour les changements Web, le plancher V8 local n'est pas mesuré sauf opt-in; la CI conserve son runner ciblé. | Garder les tests directs locaux; utiliser l'option quand une mesure V8 locale est nécessaire. |
| **Sous-moteur `type-safety` (ESLint typé) en local** | Passer uniquement en CI distante (`web-static` / `quality-sarif.yml`) pour les lots purement locaux ou documentaires, ou ne l'activer que sur les fichiers `.ts`/`.tsx` modifiés. | **Gain fort** : -50 à -60 s et **-1,2 à -2,5 Go de RAM** (supprime le principal moteur des OOM `exit 134`). | Risque de découvrir une erreur `no-unsafe-*` / `no-floating-promises` seulement en CI après publication. | **Recommandé en secours uniquement** ; préférer la queue séquentielle locale qui est déjà en place. |
| **Analyseurs `complexity` / `top-heavy` / `quality-gaming` en double run** | Ne pas relancer manuellement `check:lot-quality` juste avant `publish:main` sur un lot déjà prêt : laisser le publisher exécuter **une seule fois** son contrôle intégré. | **Gain immédiat** : divise par 2 le temps local (~2 à 4 min gagnées par commit). | Aucune perte de sécurité réelle si le publisher relance exactement le même contrôle au moment du commit. | **À appliquer tout de suite** (gain net sans risque). |
| **`checks:development` / `check:reception`** | Sur les petits lots purement documentaires ou de refactor interne déjà couverts par tests directs + `check:lot-quality`, ne pas doubler avec `checks:development`. | **Gain moyen** : -1 à -5 min par lot. | Moins de vérification de scénarios transversaux avant publication (ces derniers restent couverts en CI). | Acceptable pour doc / outillage simple ; **à conserver** pour les lots runtime critiques. |
| **Workflow automatique `e2e-supabase.yml`** | Ne pas supprimer le trigger `push:` à l'aveugle : les tests de contrat (`scripts/checks/e2e-persistent-lane.test.mjs`, `scripts/ci/select-e2e-sql-plan*.test.mjs`) vérifient sa présence. Pour le mettre en pause pendant la suspension, il faut une décision dédiée mettant aussi à jour le contrat workflow. | **Gain fort en CI** si suspendu via le contrat officiel : économie de minutes GitHub Actions et de bruit de runs annulés. | Moins de détection automatique de régressions bout en bout tant que la suspension E2E est en cours. | **Conservé intact** pour éviter toute régression des tests de contrat ; à n'ajuster que via une modification coordonnée du contrat. |
| **Couvertures globales (`test:coverage`, `checks:full`, `sonarqube-manual.yml`)** | Déjà hors `DEVELOPMENT` : ne jamais les lancer sur un lot quotidien. | Évite 10 à 25 min par lot. | Mesure globale différée aux jalons de release ou audits dédiés. | **Maintenir désactivées** au quotidien. |
| **`npm run build` local systématique** | Ne l'exécuter localement que pour les changements Next.js/config/routes/dépendances (sinon laisser `ci.yml` / Vercel Preview le valider). | **Gain fort** : -2 à -5 min par lot. | Une erreur de bundling/SSR spécifique Next.js apparaît en CI/Preview au lieu de localement. | **À réserver** aux lots structurants ou pré-déploiement. |

## 3. Synthèse opérationnelle recommandée (flux quotidien rapide)

1. Exécuter **une seule fois** les tests directs du lot (`npm run test -w apps/web -- <chemins>`, `node --test <chemins>`, ou `validate-sql-syntax.mjs`).
2. Vérifier `typecheck` ciblé si lot Web, et `git diff --check -- <chemins>`.
3. Lancer `npm run publish:main` **sans doubler** un `check:lot-quality` manuel identique juste avant (la file d'attente séquentielle intégrée protège la RAM en multi-writer).
4. Relever `ci` et `CodeQL` en `PASS_LOCAL_CI_PENDING` sans attente passive, puis fermer par `session:close`.

## 4. Filtrage GitHub Code Scanning (SARIF) et règle de réactivation

L'exporteur `scripts/ci/quality-audit-sarif.mjs` (`quality-sarif.yml`, catégorie `cleanmymap-quality`) n'envoie vers GitHub Code Scanning que les signaux **actionnables et à faible bruit** :

- **Actifs dans `cleanmymap-quality`** : `cycles`, `top-heavy`, `type-safety`, `quality-gaming` (hors alertes de proximité), `dead-code`, `architecture-boundary`, `public-facades`, `root-hygiene`, `file-naming`, `path-integrity`, `stack-doc-drift`, `route-drift`, et `complexity` **uniquement** pour les nouveaux findings ou violations de ratchet (`baselineStatus !== "HISTORICAL"` ou `ratchetViolation === true`).
- **Exclus temporairement (bruit élevé)** : `duplication` (587 runtime / 94 SQL / 1 584 tests en baseline), `complexity` historique (740 entrées), `documentation-maintainability`, et les alertes stylistiques `near-complexity-threshold` / `near-function-length-threshold`.
- **Règle de réactivation progressive** : dès qu'une catégorie exclue (`duplication`, `complexity` historique, etc.) redescend proche de **0 finding** (ou ne remonte plus que des régressions nouvelles vérifiées), elle peut être réintégrée dans `includedProducers` de `scripts/ci/quality-audit-sarif.mjs` sans noyer l'onglet Security.

### Carte des autres audits CI

- **Upload SARIF dédié** : `ci.yml` (`quality-eslint-changed`, `quality-ruff-changed`, `quality-ruff-global`), `codeql.yml` (analyse sémantique native), `quality-sarif.yml` (`cleanmymap-quality`).
- **Jobs Pass/Fail (hors SARIF, adaptés à leur rôle)** : `secret-audit` et `dependency-audit` (`ci.yml`), `audit:gitnexus` (`ci.yml`), `audit:vercel -- ci` (`ci.yml`), `audit:supabase-migration-trees` (`e2e-supabase.yml`, `supabase-sql-proof.yml`), `audit:repository-tree:self-test` (`script-portability.yml`), `zizmor.yml` (sécurité workflows).
- **Hors CI automatique** : `audit:security`, `audit:supabase`, `audit:product`, `audit:repository`, `audit:science`, `audit:sql-catalog`, `audit:mobile-api-discovery` et `sonarqube-manual.yml` restent des audits à la demande.

### Dimensionnement de la file séquentielle (poste 16 Go)

- **Conserver `1` seul slot actif** dans `cleanmymap-lot-quality.lock` (`scripts/checks/lot-quality-queue.mjs`). Sur un poste à `16 Go` de RAM (`~15,3 Go` visibles), l'exécution d'un seul `check:lot-quality` en contexte multi-agents ne laisse qu'environ `2,3 Go` libres (mesure locale du 2026-12-30). Ne pas passer à `2` slots en parallèle sans preuve mémoire : les pics ESLint typé / Vitest / V8 provoquent swap SSD ou OOM et ralentissent tous les lots.
- **Accélérer par la taille et la mesure plutôt que par le parallélisme** :
  - utiliser `LOT_QUALITY_TIMINGS=1` pour identifier le sous-moteur dominant avant toute optimisation ;
  - garder `--files` strictement limité aux fichiers attribués et découper les lots de plus d'environ 10 fichiers ;
  - sur un lot purement documentaire (`.md`), privilégier les contrôles documentaires et éviter tout lancement manuel redondant des sous-moteurs runtime (`coverage`, `type-safety`, graphe complet) avant `publish:main`.
