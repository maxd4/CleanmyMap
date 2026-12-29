# Project Context

Index semi-stable du contexte nécessaire pour travailler sur CleanMyMap. Les
états de chantier, résultats de tests, métriques et décisions temporaires
restent dans les sources de session ou les documents d'audit appropriés.

## Applications et stack

- Monorepo CleanMyMap : `apps/web` (Next.js App Router, React, TypeScript) et
  `apps/mobile` (Expo/React Native).
- `maintenance/python/` reste hors du runtime applicatif.
- Données et backend : Supabase/PostgreSQL (mode lié uniquement ; Docker/WSL
  local en pause).
- Identité : Clerk pour Web et Mobile, intégré à Supabase via le jeton Clerk.
- Dépendances : npm workspaces ; le lockfile racine est canonique.

## Sources canoniques à relire

- Gouvernance et exécution : `AGENTS.md` et le `AGENTS.md` scoped concerné.
- Découverte technique Web/Mobile :
  `documentation/development/AI_DEVELOPER_GUIDE.md`, `apps/web/src/lib/README.md`,
  `apps/mobile/README.md`.
- Architecture et frontières : `documentation/architecture/README.md`,
  `documentation/architecture/master-architecture.md` et ADR applicables.
- Données, SQL et Supabase : `documentation/database/README.md`,
  `documentation/architecture/data-governance.md`, `apps/web/supabase/AGENTS.md`,
  `documentation/operations/runbook-supabase-convergence.md`.
- Sécurité et accès : `documentation/security/README.md`.
- Design system : `documentation/design-system/README.md`.
- Validation, preuves et qualité : `documentation/development/TESTING.md`.
- Session et budget : `documentation/sessions/history/latest-session.md` et
  `documentation/operations/agent-memory-governance.md`.

## Exclusions de contexte

- `.gitignore` exclut les sorties générées de Git. Antigravity peut aussi
  masquer les chemins ignorés; garder les contrats, migrations historiques,
  lockfiles, traductions et fixtures hors des motifs d'exclusion.
- `artifacts/` reçoit les sorties locales générées (audits, preuves,
  catalogues SQL, graphes) sans être versionné.
- Ne pas scanner par défaut : `node_modules/`, `.next/`, `.vercel/`,
  `.playwright-mcp/`, `.gitnexus/`, `artifacts/`, `backups/` et caches Quarto.

## Doctrine de lecture progressive et outillage de découverte

Appliquer la matrice de retrieval ciblé de
[`agent-memory-governance.md`](../operations/agent-memory-governance.md#contexte-permanent-retrieval-et-compression).
Ce fichier reste un index d'architecture et de frontières, pas une seconde
procédure de sélection des sources.

## Frontières et zones sensibles

- `apps/web` : frontières Server/Client et AuthN/AuthZ côté serveur préservées.
- `apps/mobile` : contrats d'identité Clerk, missions/GPS, RLS et finalisation
  serveur protégés.
- Migrations Supabase : unique arbre éditable sous `apps/web/supabase/migrations/`.
- Zones sensibles : AuthN/AuthZ, rôles, permissions, proxy, ingestion, RPC,
  migrations, administration, modération, messagerie, PII, secrets et RLS.

## Session et validation

Le cycle `session:compact`/`session:close`, la note locale et les conditions
d'usage de `--shared` sont définis par
[`agent-memory-governance.md`](../operations/agent-memory-governance.md#session-protocol).
En `DEVELOPMENT`, choisir les checks et tests ciblés selon les fichiers touchés;
`FULL` reste explicite, selon
[`TESTING.md`](../development/TESTING.md).
