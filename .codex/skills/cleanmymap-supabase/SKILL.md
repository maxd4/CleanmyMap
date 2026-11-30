---
name: cleanmymap-supabase
description: "Utiliser pour toute tâche CleanMyMap impliquant Supabase, PostgreSQL, migrations, RLS, RPC, Storage, clients serveur, schéma distant, advisors ou diagnostic d'accès aux données."
category: repository
risk: high
source: local
tags: "[supabase, postgres, database, migration, rls, rpc, storage]"
---

# CleanMyMap — Supabase et données

## But

Faire évoluer les données sans créer une seconde source de vérité ni confondre architecture prévue, migration versionnée et état réellement observé du service distant.

## Sources canoniques

Lire en priorité :

- `AGENTS.md` ;
- `apps/web/AGENTS.md` ;
- `apps/web/supabase/AGENTS.md` ;
- documentation `database/` directement concernée ;
- migrations, callers, types et tests du domaine.

## Invariants

- L'unique arbre de migrations éditable est `apps/web/supabase/migrations/`.
- Une modification SQL durable passe par une migration versionnée ; ne pas créer un second arbre.
- Les migrations publiées sont append-only sauf exception explicitement gouvernée.
- Vérifier ensemble schéma, types, routes/RPC, UI et tests quand le contrat change.
- Auditer RLS, grants, ownership, rôles appelants, `search_path`, `SECURITY DEFINER/INVOKER`, triggers et vues concernés.
- `service_role` reste serveur uniquement.
- Un test statique SQL ne prouve pas les sémantiques d'une base réellement exécutée.
- Ne jamais inventer l'état de Supabase : distinguer source Git, observation distante et preuve d'application.

## Avant toute écriture SQL ou pgTAP

Lire le contrat observé du projet Supabase lié avec l'inspecteur ciblé, avant
de modifier une migration, un script SQL ou un test :

```bash
node scripts/ci/inspect-supabase-contract.mjs --query-only --table public.actions --rpc public.submit_action
node scripts/ci/inspect-supabase-contract.mjs --query-only --view public.action_public_summary
```

Passer seulement les tables, vues et RPC réellement touchées. Si le connecteur
Supabase MCP est disponible, vérifier le projet avec `get_project`, puis exécuter
ce SELECT avec `execute_sql` et utiliser les lignes retournées comme observation
éphémère. La requête produite est figée dans l'owner SQL read-only et ne contient
que des lectures de catalogues. Sinon, exécuter la même cible avec le runner
lié, qui écrit son contexte sur stdout sans enregistrer de snapshot :

```bash
node scripts/ci/inspect-supabase-contract.mjs --table public.actions --rpc public.submit_action
```

`OBSERVED_REMOTE` décrit les catalogues de la base liée. `PLANNED_NOT_OBSERVED`
ne décrit que les migrations locales absentes de l'historique distant ; ne
jamais les présenter comme déjà présentes sur la base. Si l'inspection échoue
ou ne retrouve pas une cible, arrêter l'écriture jusqu'à ce que le contrat soit
clarifié.

Avant d'écrire, noter dans le plan de travail :

1. la table, vue ou RPC et le contrat observé pertinent ;
2. la migration propriétaire, les callers/RPC consommateurs et le test
   `apps/web/supabase/tests/` ou preuve concurrency `e2e/` qui porte l'invariant ;
3. le résultat métier attendu, les cas interdits et le rôle/scope qui doit les
   observer ;
4. les fixtures et droits requis pour les créer ;
5. la frontière entre préparation des fixtures, exécution sous le rôle testé,
   puis vérification de la persistance avec privilèges explicitement rétablis.

Les détails d'écriture et de validation pgTAP ci-dessous complètent le scoped
`apps/web/supabase/AGENTS.md`; ils ne remplacent pas le runbook de migration ni
les contrats AuthN/AuthZ/RLS.

### pgTAP : assertions déterministes et erreurs fiables

- Utiliser les types exacts du schéma : caster explicitement les UUID, enums,
  dates, horodatages, JSONB et numériques des fixtures et valeurs attendues.
  Comparer des valeurs `NULL` avec des assertions qui expriment explicitement
  leur type et leur sémantique.
- Choisir l'assertion selon le contrat : `results_eq` compare des résultats
  avec ordre ; utiliser un `ORDER BY` total lorsque l'ordre est métier. `bag_eq`
  compare les multiensembles en conservant les doublons ; `set_eq` compare les
  ensembles sans tenir compte de l'ordre ni des doublons. Ne pas s'appuyer sur
  l'ordre physique PostgreSQL.
- Déclarer exactement un `plan(n)` positif égal au nombre d'assertions pgTAP
  reconnues, appeler `finish()` une fois à la fin et terminer la transaction
  avec `ROLLBACK`. Le contrôle syntaxique du dépôt vérifie les plans littéraux
  démontrables ; seule la preuve PostgreSQL démontre leur exécution effective.
- Pour une erreur attendue, `throws_ok` doit vérifier le SQLSTATE précis (et la
  contrainte ou le message stable lorsque c'est utile). Une erreur pendant
  l'insertion d'une fixture ne doit jamais satisfaire le test négatif : créer
  et valider les préconditions avant l'assertion négative, puis vérifier que
  la fixture existe et est valide sous le rôle préparateur.
- Séparer setup privilégié, `SET LOCAL ROLE`/JWT du rôle testé, puis contrôle
  explicite de la persistance après `RESET ROLE` ou via la voie de lecture
  autorisée. Les claims JWT doivent être définis avant l'appel et couvrir les
  claims réellement consommés. Ne jamais donner un rôle privilégié implicitement.
- Prouver l'idempotence en répétant la commande puis en comparant l'état stable.
  Une assertion séquentielle ne prouve pas la concurrence ; utiliser les
  harness deux sessions existants pour les courses et conflits.
- Conserver `BEGIN`, assertions et `finish()` dans la transaction du test,
  puis `ROLLBACK`, y compris après insertion de fixtures. Ne pas lancer pgTAP
  destructif contre le projet lié ; seule la lane PostgreSQL éphémère est
  recevable pour ces preuves.

## Mutations distantes

Une lecture structurée peut être utilisée pour observer le projet. Une migration distante, un `db push`, un repair ou toute DDL mutative nécessite le contrat et l'autorisation prévus par la gouvernance. Un dry-run ne prouve pas une application réelle.

Les logs Supabase sont une ressource coûteuse : n'y recourir que si une autre preuve ne suffit pas, avec fenêtre et requête minimales selon `apps/web/supabase/AGENTS.md`.

## Validation

Pour une correction reproductible ou une évolution critique de persistance,
RLS, RPC, transaction ou migration, fixer les scénarios SQL attendus depuis le
contrat avant l'implémentation et appliquer RED/GREEN/REFACTOR selon
[`TESTING.md`](../../../documentation/development/TESTING.md). Utiliser les
harness PostgreSQL existants pour démontrer la sémantique nécessaire ; ne pas
fabriquer un RED quand l'invariant est déjà satisfait.

Utiliser les checks Supabase/security/typecheck et tests de contrat directement concernés définis par le scoped `AGENTS.md`. Ne pas déclarer une migration appliquée sans preuve distante correspondante.
