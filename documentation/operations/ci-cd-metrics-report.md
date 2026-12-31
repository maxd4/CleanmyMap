> **CURRENT — procédure de collecte, pas mesure actuelle.** `npm run metrics:cicd` appartient au `package.json` et exécute `scripts/reports/cicd-metrics-report.mjs`. La présence de ce script ne prouve aucune métrique GitHub/Vercel sans nouvelle exécution authentifiée. Ne pas publier les tokens.
# CI/CD Metrics Report

## Collecte

```bash
npm run metrics:cicd -- --days 30 --github-limit 10 --cache-log-limit 8 --vercel-limit 10
```

Le script lit automatiquement `VERCEL_TOKEN`, `VERCEL_ORG_ID` et `VERCEL_PROJECT_ID` depuis l'environnement courant, puis depuis `.env` et `.env.local` à la racine du dépôt si les variables ne sont pas déjà définies.

Pour limiter les exécutions redondantes, regrouper plusieurs petits commits compatibles avant `npm run publish:main`, lorsque le délai de livraison le permet.

## Sources

- GitHub Actions API via `gh run list`, `gh run view --log`, `gh api .../jobs` et `gh api .../artifacts` (`ci.yml`, `codeql.yml`, `supabase-sql-proof.yml`, `supabase-convergence.yml`)
- Vercel Deployment API via `https://api.vercel.com/v6/deployments`
- Logs de cache via les logs de workflow GitHub Actions

## Colonnes

### GitHub Actions

- `workflow`
- `run`
- `attempt`
- `conclusion`
- `jobs`
- `duration_ms (derived)` : calculé depuis `startedAt` et `updatedAt`
- `concurrency_wait` : attente initiale de concurrence entre `run.createdAt` et la création du premier job (`job.created_at`)
- `runner_queue` : attente de disponibilité des runners entre `job.created_at` et `job.started_at`
- `execution` : durée d'exécution cumulée des jobs (`job.completed_at - job.started_at`)

### Redundant Runs & Artifacts

- Groupes `(workflow, headSha)` exécutés plusieurs fois (doublons `push` / `workflow_dispatch`)
- Nombre et volume (MiB) des artefacts GitHub scannés
- Mémoire RSS du collecteur, hits/misses de cache, installations `npm` et récupérations Git complètes (`fetch-depth: 0`)

### GitHub Cache Logs

- `hit lines`
- `miss lines`
- `result` : `hit`, `miss`, `mixed` ou `none`

### Vercel Deployments

- `created_at`
- `readyState`
- `duration_ms (derived)` : calculé depuis `ready` et `buildingAt` ou `createdAt`
- `gitBranch`
- `gitCommitRef`

## Limites

- `duration_ms` côté GitHub n'est pas exposé directement par `gh run list`, donc le script le dérive à partir des timestamps.
- `gitBranch` et `gitCommitRef` côté Vercel sont lus dans le payload de déploiement quand ils sont présents. Sinon le rapport affiche `n/a`.
- Si `VERCEL_TOKEN` est absent, la section Vercel reste vide et le script le signale explicitement.
