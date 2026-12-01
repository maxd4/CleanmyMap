# Runbook CURRENT — convergence Supabase par CLI liée

La **CLI Supabase liée** (`npx supabase db push --linked --yes`) est l'unique
voie canonique d'application des migrations de `apps/web/supabase/migrations/`
vers le projet cible `trktzkgujgpgsgkoyndn`. Son application est automatique
dans le même lot dès que la file publiée est `READY_TO_APPLY` et que les
preuves obligatoires, le backup requis par le risque, l'identité et la cible
sont conformes ; aucune confirmation supplémentaire n'est demandée. Une
précondition manquante ou une erreur d'application maintient uniquement la file
concernée en attente jusqu'à résolution, puis le cycle reprend automatiquement.

Le workflow `.github/workflows/supabase-convergence.yml` est un mécanisme de
**surveillance strictement read-only** (`workflow_dispatch` et `schedule`
quotidien). Il n'applique jamais de migration sur la base distante et ne dépend
d'aucun `workflow_run` ni d'aucune égalité entre un SHA testé et le `HEAD`
courant de `main`.

Les workflows `.github/workflows/supabase-sql-proof.yml`
(`supabase-sql-proof-ephemeral`), `.github/workflows/e2e-supabase.yml`
(`e2e-supabase-ephemeral`) et
`.github/workflows/supabase-backup-restore-proof.yml` restent des lanes
indépendantes de validation (preuves PostgreSQL ciblées des changements
sensibles, E2E applicatif et backup/restore). La lane SQL complète est
déclenchée manuellement en `FULL`; les migrations ordinaires compatibles ne
déclenchent pas de reconstruction PostgreSQL.

## 1. Procédure canonique d'application par CLI liée

Après publication des migrations sur `main`, Codex applique la file selon cette
séquence sérialisée :

1. **Identité et projet cible** : vérifier `CLI_AUTH` (`npx supabase projects list`)
   et la visibilité du projet cible `trktzkgujgpgsgkoyndn` ainsi que la cible liée.
   Rapporter `CLI_AUTH_SOURCE`. En cas d'échec d'accès ou d'organisation,
   classer `CLI_AUTH_BLOCKED` sans contourner ni basculer sur Docker/WSL.
2. **Lecture et réconciliation des historiques** : exécuter
   `npx supabase migration list --linked` et vérifier que l'historique distant
   forme un préfixe exact de l'arbre canonique `apps/web/supabase/migrations/`.
3. **Préflight canonique de toute la file** : exécuter
   `npm run supabase:migration:preflight -- --dry-run`. Vérifier le statut
   (`ALIGNED`, `READY_TO_APPLY`, `BLOCKED`, `DIVERGED`), les dépendances SQL,
   les mutations exécutées vs DML dans les corps de fonctions, RLS, grants,
   contrats SQL consommés et Advisors `BEFORE`.
4. **Analyse des risques et des preuves nécessaires** :
   - La classification est `ORDINARY`, `SENSITIVE` ou `REVIEW_REQUIRED` et
     porte sur les effets SQL exécutables et les dépendances établies; des mots
     dans les commentaires ne constituent pas un risque.
   - Les **migrations ordinaires compatibles** (sans changement effectif de
     confidentialité, AuthZ, RLS, intégrité, concurrence ou mutation historique)
     peuvent être appliquées après leurs contrôles proportionnés
     (`audit:supabase-migration-trees`, validation syntaxique, contrats
     statiques/applicatifs) et un préflight `READY_TO_APPLY`. Elles ne requièrent
     pas de replay PostgreSQL éphémère.
   - Les **migrations sensibles** (DML/backfill approuvé dans
     `scripts/ci/supabase-migration-approvals.json`, RLS critique,
     concurrence, triggers/transitions sensibles) exigent préalablement leurs
     preuves PostgreSQL, pgTAP, RLS, transactionnelles ou de concurrence
     pertinentes. Leur validité est vérifiée par les **empreintes exactes
     (SHA-256)** des migrations, tests, dépendances et contrats SQL concernés
     (`validateEphemeralEvidence` dans `scripts/ci/supabase-convergence-gate.mjs`) :
     un commit indépendant qui laisse toutes ces entrées identiques n'invalide
     pas une preuve acquise.
   - `REVIEW_REQUIRED` signifie que l'effet, l'ordre ou la dépendance n'est pas
     déterminable avec fiabilité : clarifier et reclassifier avant d'appliquer.
   - Ne jamais appliquer une file contenant une erreur SQL connue non résolue
     ou un risque critique.
5. **Backup vérifié selon le risque** : avant une file sensible ou une
   évolution structurelle/destructive dont le risque d'irréversibilité le
   justifie, vérifier la disponibilité d'une
   sauvegarde récente récupérable selon le runbook backup/restore.
6. **Application sérialisée** : depuis `apps/web`, exécuter :

   ```text
   npx supabase db push --linked --yes
   ```

7. **Postflight, historique et Advisors** : relancer
   `npm run supabase:migration:preflight -- --dry-run` et exiger `ALIGNED`
   (`PENDING_MIGRATIONS: 0`), relire `npx supabase migration list --linked` et
   comparer les Advisors security/performance `BEFORE`/`AFTER`.

## 2. Surveillance GitHub Actions (read-only)

`.github/workflows/supabase-convergence.yml` conserve :

- `permissions: {}` au niveau workflow et `contents: read` au niveau job ;
- `concurrency: group: supabase-production-migrations, cancel-in-progress: false` ;
- `environment: supabase-production` avec uniquement `SUPABASE_ACCESS_TOKEN`
  et `SUPABASE_DB_PASSWORD` ;
- aucun déclencheur `pull_request`, `push` ou `workflow_run` ;
- exécution read-only de `npm run supabase:migration:preflight -- --dry-run`,
  résumé du nombre de migrations en attente et de l'ancienneté de la plus
  ancienne, contrôle `supabase-convergence-postflight.mjs` (acceptant `ALIGNED`
  et `READY_TO_APPLY` en mode read-only, bloquant `BLOCKED` et `DIVERGED`),
  `audit:supabase-migration-trees` et tests statiques critiques.

## 3. Interdictions permanentes

Les règles R03/R10 distinguent la publication Git de l'application DB.
`PUBLISHED` atteste uniquement la convergence Git ; elle n'atteste jamais
l'application DB. Un préflight `BLOCKED` ou `DIVERGED` peut
bloquer l'application distante, mais ne bloque pas à lui seul une publication
Git sûre. Aucune application n'est permise sans les contrôles et preuves requis
par les sections précédentes.

- Aucun `supabase migration repair`, `supabase db reset` distant, DDL manuelle
  en production ou réécriture d'une migration déjà appliquée.
- Aucun Docker, WSL ou runtime Supabase local sur le poste utilisateur.
- Le plugin/MCP Supabase reste en lecture seule (`list_migrations`,
  `get_advisors`, etc.) et ne remplace jamais la CLI pour appliquer une
  migration.
- La publication Git reste indépendante de l'application Production.

## 4. Diagnostic de la lane SQL éphémère (`supabase-sql-proof-ephemeral`)

La lane `.github/workflows/supabase-sql-proof.yml` reste disponible pour le
replay complet PostgreSQL + seed + pgTAP + concurrence sur runner éphémère,
ainsi que son mode `workflow_dispatch` `isolate-replay` (read-only) pour
isoler une migration défaillante par dichotomie sans exposer de journaux
privés.

Le plan des preuves est calculé une fois sur la file sensible complète par le
préflight et réutilise le catalogue canonique des dépendances de contrats. Les
cibles sont dédupliquées et le résumé expose toutes les entrées manquantes,
afin de lancer une seule campagne `DEVELOPMENT` pour les besoins indépendants.
Le préflight accepte plusieurs `--evidence=<fichier>` : chaque artefact doit
avoir une provenance GitHub vérifiée, toutes ses étapes et preuves en `PASS`,
et les empreintes exactes des migrations pendantes, tests, seed, configuration,
workflow et runner. Une preuve compatible reste réutilisable malgré des
commits indépendants ; une entrée différente, échouée ou ambiguë bloque.
L'agrégat ne fabrique pas un PASS : les obligations doivent être couvertes par
des entrées exactes d'artefacts authentifiés.

Le mode `isolate-replay` produit uniquement `DIAGNOSTIC` : il peut localiser
bootstrap et préfixe fautif mais n'est jamais une attestation de convergence.
Seul le mode `PROOF`, reconstruit sur le SHA publié exact avec migrations,
seed, validation schéma et toutes les cibles attendues, peut fournir cette
attestation. Le job éphémère démarre une instance puis exécute toutes ses
cibles indépendantes avant le nettoyage `always()`. Les timings GitHub
distinguent les étapes de démarrage, reset canonique (migrations + seed),
validation schéma, preuves et cleanup ; le reset CLI ne sépare pas encore les
durées internes migration/seed. Aucun cache d'images ni snapshot n'est ajouté
sans mesure reproductible d'un gain et vérification de l'identité des versions.

Validations locales du contrat de convergence :

```text
node --test scripts/ci/supabase-convergence-workflow.test.mjs scripts/ci/supabase-migration-preflight.test.mjs
npm run check:github-actions
```
