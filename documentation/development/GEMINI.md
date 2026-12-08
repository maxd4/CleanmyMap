# GEMINI.md — Guide de Développement Antigravity pour CleanMyMap

Ce document synthétise les repères d'exécution essentiels pour le développement de CleanMyMap avec Google Antigravity (Gemini), dans le respect strict des invariants du projet.

---

## 1. Source de Vérité et Priorité

La gouvernance d'ingénierie et les invariants universels du dépôt s'appliquent en priorité absolue :
- Workspace Web (`apps/web`) : Next.js, SSR, frontières client/serveur, contrats AuthZ et RLS
- Workspace Mobile (`apps/mobile`) : Expo, React Native
- Scripts et outillage (`scripts/`) : outillage de validation et audits de qualité
- Documentation technique (`documentation/`) : contrats CURRENT et politiques de documentation

Ce document synthétise les repères d'environnement sans modifier aucune règle métier ou architecturale. Les invariants universels (`AGENTS.md` R01–R06) — vérification des consommateurs directs et indirects avant suppression, primauté des invariants sur les métriques, validation selon la surface d'impact transitive, attribution causale des échecs par comparaison, découpage progressif et distinction entre publication et validation CI — s'appliquent intégralement.

---

## 2. Invariant de Workflow Git : `MAIN-ONLY / MULTI-WRITER`

* **Travail direct sur `main`** dans le checkout canonique : ne jamais créer de branche locale, worktree ou clone alternatif pour des tâches ordinaires.
* **Établir la base avant toute écriture** : rafraîchir `origin/main`, puis relever la racine, la branche, `HEAD`, `origin/main`, l'arbre de l'index et l'état staged/unstaged/untracked. Les changements déjà présents sont étrangers jusqu'à attribution précise des hunks; éditer un fichier dirty ne transfère pas ses autres changements.
* **Préserver le worktree et l'index partagés** : relire l'état actuel avant chaque écriture, appliquer uniquement les hunks du lot dans un `GIT_INDEX_FILE` isolé depuis `HEAD` et expliciter les chemins des créations, suppressions, binaires et renommages (source et destination). Ne pas utiliser `git add`, `git commit` ou `git push` directement pour publier un lot.
* **Valider et publier chaque lot indépendant immédiatement** : exécuter les tests ciblés sur le candidat exact, le committer avec son intention préalable, puis utiliser exclusivement `npm run publish:main`. Le publisher synchronise `origin/main`, vérifie les intentions de tous les commits en attente, les protections et le fast-forward. Après publication, confirmer que le SHA commité est présent sur `origin/main`; des changements dirty étrangers n'empêchent pas cette convergence.
* **Préserver l'historique** : ne pas réécrire ni forcer les mises à jour. Ne publier aucun commit dont l'attestation manque, est altérée ou ne correspond pas à ses parents, son arbre et son patch. Les commits historiques déjà publiés forment la frontière de transition.

---

## 3. Commandes et Environnement PowerShell (Windows)

Antigravity s'exécute sur l'hôte Windows avec le shell `powershell`.
- Préférer les commandes PowerShell natives ou universelles Node.js :
  - `Select-Object -First N` plutôt que `head -N`
  - `Select-String` plutôt que `grep`
  - `Test-Path` ou `Get-Item` plutôt que des commandes de test Unix

### Validations Rapides
- **Contrôle de types Web** : `npm run typecheck -w apps/web`
- **Tests unitaires Web** : `npm run test -w apps/web -- <motif-ou-fichier>`
- **Garde-fous pre-commit** : `npm run checks:changed` ou `powershell -ExecutionPolicy Bypass -File scripts/ci/pre_commit_guard.ps1`

---

## 4. Compétences (.agents/skills) et Outils MCP Disponibles

Les compétences spécialisées du projet sont chargées depuis `.agents/skills/` :
- `cleanmymap-repo` : socle de travail et navigation
- `cleanmymap-authz-roles` : gestion des rôles Clerk et capacités
- `cleanmymap-supabase` : schémas PostgreSQL, migrations, RLS et conventions
- `cleanmymap-design-system` : règles UI, composants `Cmm*`, `PageHeader`
- `cleanmymap-performance` / `cleanmymap-accessibility` / `cleanmymap-security`

### Plugins et MCP Connectés
- **Supabase MCP** : accès direct au projet distant (`supabase-vercel-codex`) pour inspection de schémas et exécution SQL.
- **Vercel MCP** : supervision des déploiements et des variables d'environnement.
- **GitHub CLI (`gh`)** : déjà authentifié (`maxd4`).

---

## 5. Invariants Métier Transverses

1. **Un seul owner par comportement** : pas de second registre, calcul ou table concurrente.
2. **Fail-closed** : toute indisponibilité serveur/base renvoie un statut d'erreur structuré, jamais un fallback silencieux ou une valeur nulle considérée comme acquise.
3. **Aucune régression d'AuthZ / RLS** : l'accès privilégié est réservé aux gardes serveur stricts (`requireCreatorAccess`, `requireAdminAccess`) ; `service_role` ne remplace jamais l'authentification utilisateur.
