---
name: cleanmymap-supabase
description: "Use for CleanMyMap Supabase, PostgreSQL, migrations, RLS, RPC, Storage, server clients, remote schema, or database authorization."
category: repository
risk: high
source: local
tags: "[supabase, postgres, database, migration, rls, rpc, storage]"
---

# Supabase et données CleanMyMap

Sources prioritaires : `AGENTS.md`, `apps/web/AGENTS.md`, `apps/web/supabase/AGENTS.md`, docs `database/` concernées, migrations, callers et tests.

## Invariants

- Seul arbre éditable : `apps/web/supabase/migrations/` (migrations publiées append-only sauf exception gouvernée).
- Vérifier ensemble schéma, types, routes/RPC, UI et tests ; auditer RLS, grants, ownership, rôles, `search_path`, `SECURITY DEFINER/INVOKER`, triggers et vues.
- `service_role` serveur uniquement. Un test statique SQL ne prouve pas l'exécution PostgreSQL ; distinguer source Git, observation distante et preuve d'application.
- Supabase local/Docker interdit. Logs Supabase : fenêtre et requête minimales (ressource coûteuse).

## Inspection préalable (avant toute écriture SQL / pgTAP)

```bash
node scripts/ci/inspect-supabase-contract.mjs --query-only --table public.actions --rpc public.submit_action
node scripts/ci/inspect-supabase-contract.mjs --table public.actions --rpc public.submit_action
```

Si MCP Supabase est disponible : `get_project`, puis `execute_sql` avec le SELECT read-only produit. `OBSERVED_REMOTE` = catalogues distants observés ; `PLANNED_NOT_OBSERVED` = migrations locales non observées (ne jamais les déclarer appliquées). Si l'inspection échoue ou ne trouve pas une cible, arrêter l'écriture.

Consigner avant écriture : (1) table/vue/RPC et contrat observé ; (2) migration propriétaire, callers et test `apps/web/supabase/tests/` ou preuve concurrence `e2e/` ; (3) résultat métier, cas interdits, rôle/scope ; (4) fixtures et droits ; (5) frontière setup / rôle testé / vérification persistance.

## pgTAP (lane PostgreSQL éphémère uniquement)

- Caster explicitement UUID, enums, dates, timestamps, JSONB, numériques et `NULL`.
- `results_eq` (ordre métier avec `ORDER BY` total), `bag_eq` (multiensemble), `set_eq` (ensemble sans ordre ni doublon).
- Un seul `plan(n)` positif, un `finish()`, `BEGIN ... ROLLBACK` (y compris après fixtures).
- `throws_ok` avec SQLSTATE précis ; vérifier les préconditions sous le rôle préparateur pour qu'une erreur de fixture ne satisfasse jamais un test négatif.
- Séparer setup privilégié, `SET LOCAL ROLE`/claims JWT complets du rôle testé, et vérification persistance après `RESET ROLE`.
- Prouver l'idempotence en rejouant la commande ; la concurrence exige les harness deux sessions. Ne jamais lancer pgTAP destructif contre le projet lié.

## Mutations distantes et validation

`db push`, repair ou DDL mutative exigent le contrat et l'autorisation prévus (un dry-run ne prouve pas une application). Fixer les scénarios SQL attendus avant implémentation et suivre RED/GREEN/REFACTOR selon [TESTING.md](../../../documentation/development/TESTING.md), plus les checks Supabase/security/typecheck scoped.
