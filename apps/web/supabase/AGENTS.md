# Gouvernance locale — `apps/web/supabase`

Appliquer le [contrat de défaillance bornée](../../../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources) aux RPC, requêtes et migrations. Ne pas émettre `40001` ou `40P01` pour un conflit métier permanent. Les erreurs transactionnelles natives conservent leurs codes.

Les refus déterministes de révision, de transition et de rejeu utilisent `PT409`
lorsqu'ils représentent un conflit HTTP. Les exceptions natives sont propagées
sans réécriture. Voir l'[inventaire des conflits](../../../documentation/operations/postgrest-business-conflict-inventory.md).

Héritage : gouvernance racine → `apps/web/AGENTS.md` → ce périmètre Supabase.
Ces règles concernent la configuration, les migrations et les Edge Functions du workspace web.

## Edge Functions et expérimentations

Aucun benchmark ni proxy expérimental sans consommateur métier nécessaire ne
doit rester déployé en production. Réserver ces expérimentations aux environnements
isolés et aux budgets autorisés. Vérifier les consommateurs et le catalogue distant
sans invoquer les endpoints expérimentaux ; traiter toute suppression ou modification
distante selon les autorisations opérationnelles de R02 et le runbook applicable.
Toute fonction conservée doit avoir un owner et une frontière AuthN/AuthZ explicites,
un secret exclusivement côté serveur (jamais dans le code ou l'URL), des limites
de débit, de temps et d'octets, et une validation des destinations et redirections
pour les requêtes sortantes. Un statut ACTIVE ou un code HTTP de désactivation ne
constitue pas une preuve de retrait. Voir la [doctrine sécurité](../../../documentation/security/SECURITY.md#supabase).

## Arbre de migrations

### Décision CURRENT — Supabase lié uniquement

Docker local, WSL, conteneurs et runtime Supabase local sont en pause sur le
poste utilisateur. Codex ne les installe, ne les démarre, ne les sonde et ne
les arrête pas. Le workflow protégé `supabase-convergence.yml` applique
automatiquement la file publiée par la CLI liée lorsque cible, historique,
préflight, preuves et sauvegarde requise sont conformes. Les événements de
preuve et sauvegarde, la publication et le calendrier assurent la reprise.
Codex diagnostique les blocages selon le runbook sans contourner les contrôles
ni lancer une application concurrente. La lane éphémère CI reste séparée.

- `apps/web/supabase/migrations/` est l'unique arbre de migrations éditable et
  canonique ;
- ne créer ni migration ni copie dans un second arbre ;
- les migrations sont append-only. Une migration déjà publiée sur `main` ou
  déjà appliquée sur une base est immuable : ne pas modifier son contenu pour
  corriger une RPC, une fonction, un trigger, un grant ou une règle métier ;
- privilégier systématiquement une correction forward-only dans une nouvelle
  migration, notamment avec `CREATE OR REPLACE FUNCTION` lorsque le contrat
  d'une RPC doit évoluer. N'écarter cette voie que si l'ordre réel d'exécution
  démontre qu'elle est impossible : établir quelle migration antérieure bloque
  la file avant que le correctif puisse s'exécuter, pourquoi aucune migration
  forward-only déjà atteignable ne peut résoudre le blocage, et joindre la
  preuve de replay ou de préflight qui le démontre. Choisir alors la correction
  la plus étroite permise par l'état de publication et d'application décrit
  ci-dessous ; cette exception ne rend jamais modifiable une migration déjà
  appliquée et n'autorise aucune réparation d'historique hors procédure ;
- une base ayant déjà enregistré une migration ne rejouera jamais son nouveau
  contenu simplement parce que Git a changé le fichier ;
- une restauration stricte d'une réécriture accidentelle est une réparation
  traçable, pas une correction runtime : elle doit reprendre exactement un
  contenu publié retrouvé dans l'historique Git, puis porter le comportement
  dans une nouvelle migration. Toute exception de replay doit respecter et
  citer l'ADR-006 ; elle ne permet pas la réécriture générale des migrations
  publiées ;
- garder la migration et le code consommateur cohérents : schéma, types,
  routes, RPC, UI et tests doivent évoluer ensemble lorsque nécessaire.

## Requêtes et contrats de données

- les changements SQL passent par une migration versionnée ;
- vérifier les erreurs de chaque opération Supabase ;
- régénérer ou réaligner les types lorsqu'un schéma change ;
- avant une requête coûteuse, consulter
  `documentation/database/supabase-table-optimization-playbook.md` ;
- vérifier les permissions pour les chemins propriétaire/non-propriétaire,
  connecté/anonyme et privilégié.

## Sécurité des changements SQL

Toute création ou modification d'une table exposée doit auditer :

- RLS et policies ;
- grants, ownership et rôles appelants ;
- `search_path` ;
- `SECURITY DEFINER` / `SECURITY INVOKER` ;
- contrats RPC, fonctions, triggers, contraintes, transactions, reprises et
  courses concurrentes (vérifiés sur le véritable schéma PostgreSQL et non par
  de simples mocks ou assertions textuelles).

Ne jamais désactiver RLS pour débloquer un flux. Ne jamais introduire
`service_role` côté client ; ce secret reste réservé aux opérations serveur
autorisées.

## Avant toute écriture SQL ou pgTAP

Avant de modifier une migration, un contrat SQL ou une preuve pgTAP, exécuter
l'inspecteur ciblé sur les relations et RPC concernées :

```bash
node scripts/ci/inspect-supabase-contract.mjs --table public.actions --rpc public.submit_action
node scripts/ci/inspect-supabase-contract.mjs --view public.action_public_summary
```

Cette commande utilise le CLI Supabase lié en lecture seule et écrit son
contexte temporaire uniquement sur stdout. Les objets sous
`schema.status=OBSERVED_REMOTE` sont les métadonnées effectivement observées.
Les fichiers listés sous `migrations.pendingLocal` sont des changements locaux
`PLANNED_NOT_OBSERVED`, pas une description du schéma distant et pas une preuve
d'application. Une cible absente ou une inspection impossible doit être
résolue avant l'écriture ; ne pas remplacer l'observation par une supposition
tirée d'une migration future.

Avant l'édition, identifier la migration et le test propriétaires, les RPC et
callers concernés, les résultats métier normaux/interdits et les rôles qui
doivent les observer. Concevoir les tests en trois phases explicites :

1. préparer et vérifier les fixtures avec les droits nécessaires ;
2. exécuter le comportement sous le JWT et le rôle minimal réellement testé ;
3. rétablir explicitement le rôle autorisé et vérifier les données persistées.

Appliquer les conventions pgTAP complètes du skill canonique
`cleanmymap-supabase` : types exacts, `results_eq`/`bag_eq`/`set_eq`, ordre
déterministe, `plan`/`finish`, SQLSTATE précis, JWT, `SET LOCAL ROLE`, rollback,
idempotence et harness deux sessions pour la concurrence. Une erreur de
création ou de validation d'une fixture ne peut pas être acceptée comme preuve
d'un échec métier attendu. N'exécuter les preuves mutables que dans la lane
PostgreSQL éphémère autorisée.

## Contrat des migrations SQL non triviales

Pour toute migration qui introduit une RPC, un trigger, une fonction
`SECURITY DEFINER` ou une mutation métier non triviale, rendre vérifiables dans
le SQL ou un commentaire court :

```text
PURPOSE
CALLER
AUTHORIZATION_BOUNDARY
IDEMPOTENCY
ATOMICITY
FAILURE_BEHAVIOR
SEARCH_PATH
GRANTS
```

Une fonction `SECURITY DEFINER` doit permettre d'identifier rapidement qui peut
l'appeler, pourquoi ce mode est nécessaire, son `search_path` et les tables ou
capacités qu'elle expose. Le test d'une migration par lecture de texte ou
regex est un `STATIC_CONTRACT` ; il ne prouve ni atomicité réelle, ni
idempotence, ni contraintes, triggers, RLS ou résultat RPC. Lorsqu'un
`EXECUTED_DB_CONTRACT` n'est pas disponible dans l'environnement supporté,
rapporter `DB_SEMANTICS_NOT_EXECUTED` plutôt que d'assimiler le test statique à
une preuve SQL exécutée.

## Validation Supabase ciblée

Sur Supabase Production, interdire les tests de concurrence, de saturation,
de charge et les tests destructifs. Exécuter ces scénarios uniquement dans un
environnement isolé. Les contrôles de production restent des lectures autorisées
ou les opérations de déploiement explicitement demandées.

Avant de clôturer un changement de migration ou de contrat SQL, exécuter les
contrôles statiques ci-dessous et les tests comportementaux concernés. Réserver
les preuves PostgreSQL éphémères aux changements `SENSITIVE` et à l'analyse
explicitement nécessaire des changements `REVIEW_REQUIRED` :

```bash
npm run audit:supabase-migration-trees
npm run test:security -w apps/web
npm run typecheck -w apps/web
```

Ajouter les tests de contrat SQL/RPC directement concernés. Les migrations
canoniques conformes suivent l'application automatique bornée par
`supabase-convergence.yml` et le [runbook](../../../documentation/operations/runbook-supabase-convergence.md);
la validation locale ne prouve pas leur application. Les autres mutations
distantes restent soumises à une demande explicite.

Pour une correction sensible qui doit converger avec un historique déjà
appliqué, vérifier séparément la reconstruction complète et la mise à niveau
depuis la dernière migration historique publiée uniquement lorsque ces deux
parcours affectent réellement le contrat protégé. Comparer les objets et
contrats concernés; un replay complet n'est pas une condition générale pour
une migration ordinaire.

## Workflow distant lié et diagnostic d'accès

- Priorité : `supabase_mcp` pour les diagnostics en lecture seule; `npx supabase` lié pour le préflight et la convergence protégée; GitHub Actions pour les preuves éphémères et le postflight.
- Si l'authentification CLI échoue, diagnostiquer via MCP puis demander une reconnexion humaine; ne transmettre aucun token ni code.
- Avant de qualifier un connecteur MCP multi-projets d'ambigu, lire `apps/web/supabase/.temp/project-ref` et recouper explicitement cette valeur avec le `project_id` de chaque candidat retourné par `list_projects`. Le projet MCP attendu est celui dont l'identifiant correspond exactement à ce marqueur canonique; ne pas utiliser le marqueur éventuel de `supabase/.temp/project-ref` racine pour le remplacer.
- Si la CLI Supabase locale est absente, cassée ou non authentifiée, basculer immédiatement vers `supabase_mcp` en lecture seule avant toute qualification `BLOQUE`: `list_projects` pour confirmer le `project_id` attendu, `execute_sql` uniquement avec le SELECT fixe émis par l'inspecteur, et `get_advisors` pour les diagnostics requis. L'inspecteur affiche la cause structurée et le project-ref attendu pour permettre ce recoupement; ne pas transmettre de secret dans les diagnostics.
- Aucune mutation distante manuelle (SQL, CLI ou MCP) n'est permise hors du workflow protégé `supabase-convergence.yml`, sauf autorisation explicite du propriétaire prévue par R02.
- Vérifier localement l'orthographe `SUPABASE_DB_PASSWORD`; ne jamais afficher ni committer sa valeur.
- Les migrations canoniques conformes suivent l'application automatique bornée décrite dans le [runbook](../../../documentation/operations/runbook-supabase-convergence.md); toute écriture distante hors de cette file exige une demande explicite du propriétaire selon R02.

### Contrat Codex d'accès et d'audit

1. `CLI_AUTH` vaut `PASS` dès qu'une commande authentifiée prouve l'accès,
   même si `SUPABASE_ACCESS_TOKEN` est absent de l'environnement. Une commande
   `projects list` terminée avec le code 0 ne suffit pas : le projet cible doit
   être explicitement visible dans sa sortie. Rapporter séparément :

   ```text
   CLI_AUTH_SOURCE = ENV_SECRET | NATIVE_CREDENTIAL_STORE | FALLBACK_FILE | UNKNOWN
   ```
2. Un audit Advisors exhaustif utilise MCP security + performance, ou le CLI
   avec `--level info --fail-on none --output-format json`. La sortie CLI par
   défaut n'est jamais considérée comme un inventaire complet.
3. Tout `supabase/` racine non suivi doit être investigué et ne doit jamais
   être committé. L'unique arbre canonique reste `apps/web/supabase/`.

L'authentification CLI et l'authentification plugin/MCP sont indépendantes :

```text
CLI             → session CLI sécurisée ou scoped PAT / SUPABASE_ACCESS_TOKEN
Plugin/MCP      → authentification propre à l'intégration
CLI credentials ≠ MCP credentials
```

`CLI_AUTH=PASS` est une preuve d'accès CLI lorsqu'une commande authentifiée,
par exemple `projects list`, réussit ; l'absence de
`SUPABASE_ACCESS_TOKEN` dans l'environnement ne l'annule pas. Toujours
rapporter `CLI_AUTH_SOURCE` séparément. Un échec CLI avec un MCP fonctionnel
est `CLI_AUTH_BLOCKED`; l'inverse est `MCP_AUTH_BLOCKED`.

Le CLI Supabase est le canal canonique des migrations suivies par Git : les
migrations versionnées vivent exclusivement sous
`apps/web/supabase/migrations/`, puis sont contrôlées avec l'historique
local/distant, la cible liée et `db push --dry-run` avant toute application
automatique. Le plugin/MCP reste en lecture seule par défaut pour
l'observation structurée ; ne pas utiliser `apply_migration`, une commande DDL
MCP, `execute_sql` mutatif ou un autre outil MCP comme substitut du CLI.

Le workflow local supporté utilise `npx supabase` contre le projet distant
explicitement lié. Depuis `apps/web`, les contrôles read-only de base sont :

```bash
npx supabase projects list
npx supabase branches list --project-ref <project-ref> --output json
npx supabase migration list --linked
npx supabase db push --dry-run
```

`db push --dry-run` ne mute rien et ne prouve jamais qu'un vrai `db push` a
été exécuté. Après la réconciliation obligatoire ci-dessus, un vrai
`npx supabase db push --linked --yes` est le chemin automatique normal des
migrations canoniques ; il ne nécessite pas une confirmation supplémentaire
par lot. Cette autonomie ne couvre ni `migration repair`, ni une DDL manuelle,
ni un reset, ni une mutation distante hors migration versionnée.

### Préflight de convergence — toute la file en attente

Le contrôle normal porte sur **toutes** les migrations locales qui manquent à
l'historique lié, et non sur la seule migration du dernier commit. Depuis la
racine du dépôt, exécuter :

```bash
npm run supabase:migration:preflight -- --dry-run
```

Le script réutilise l'owner `audit-supabase-release.mjs` et n'exécute que des
commandes CLI read-only : identité et projet, branches, `migration list`,
`db push --dry-run` et Advisors security/performance. Le parsing exige un
payload JSON unique ; le préflight distingue les mutations exécutées du DML
dans les corps de fonctions, vérifie RLS/grants et les contrats SQL consommés,
et classe les cas indécidables en revue obligatoire.
La classification est `ORDINARY` pour une évolution compatible sans effet
critique, `SENSITIVE` pour un changement effectif de confidentialité, AuthZ,
RLS, intégrité, concurrence ou mutation historique, et `REVIEW_REQUIRED` si
l'effet ou l'ordre reste indécidable. Elle porte sur les statements exécutables
après retrait des commentaires; la seule présence d'un mot-clé ou d'une mention
dans un commentaire ne déclenche pas une preuve PostgreSQL. Une migration
ordinaire peut atteindre `READY_TO_APPLY` avec les contrôles statiques, le
contrat distant et le dry-run concordant, sans replay éphémère.
Il émet un des statuts suivants :

- `ALIGNED` : aucun pending et historiques convergents ; les alertes Advisors
  restent rapportées ;
- `READY_TO_APPLY` : la file complète est ordonnée, le dry-run correspond et
  la rétrocompatibilité des contrats SQL consommés par les applications
  existantes est établie ; cette décision ne dépend pas d'un déploiement Web
  externe ni d'un SHA de déploiement ;
- `BLOCKED` : accès, risque critique, contrat SQL incompatible, mutation réelle,
  parsing ambigu ou autre précondition
  insuffisante ;
- `DIVERGED` : l'historique ou la liste du dry-run ne forme pas le préfixe
  canonique attendu.

Le préflight ne possède aucun mode d'application et ne doit jamais être
remplacé par `migration repair`, `db reset`, une DDL manuelle ou une écriture
hors du workflow CLI canonique. Un statut favorable permet au workflow protégé
d'appliquer la file avec `db push --linked --yes` après vérification de la cible,
des preuves et de la sauvegarde requise. Les tests du contrat
du préflight sont exécutables par :

```bash
node --test scripts/ci/supabase-migration-preflight.test.mjs
```

Le workflow `.github/workflows/supabase-convergence.yml` applique la file
canonique publiée dans l'environnement protégé, après les contrôles de cible,
d'historique, de preuves et de sauvegarde définis dans le
[runbook](../../../documentation/operations/runbook-supabase-convergence.md).
Il sérialise les applications et reprend automatiquement après disponibilité
des preuves. Tout blocage réel est suivi dans une issue dédupliquée.
Aucune réparation d'historique, DDL manuelle ou application concurrente
n'est autorisée. Les tests destructifs, de charge et de concurrence sont
interdits en production.

Une migration déjà appliquée se corrige exclusivement par une migration
forward-only. Une migration publiée mais absente de l'historique du projet lié
peut être corrigée avant application uniquement si un replay ou un push autorisé
reproduit une erreur bloquante dans cette migration ; le correctif doit rester
minimal, être prouvé, et ne pas devenir une réécriture d'une migration déjà
appliquée.

Lorsque l'utilisateur demande l'application, conserver la sortie exacte du
dry-run, la cible, `CLI_AUTH_SOURCE`, l'historique avant/après et le résultat
de la commande. Une migration distante appliquée ne prouve pas à elle seule
les RLS, grants, triggers, transactions, RPC, concurrence ou pgTAP. Le contrat
pgTAP qui crée et supprime des données de test ne doit pas être lancé contre le
projet lié par simple commodité ; utiliser uniquement une base Supabase
éphémère ou une branche de test explicitement autorisée et détruire cette
surface selon son protocole.

Le plugin/MCP est le canal privilégié pour l'observation distante structurée :
projet, branches, historique, schéma, logs et advisors. Pour un inventaire
Advisors exhaustif, récupérer séparément `security` et `performance`, avec les
niveaux `ERROR`, `WARN` et `INFO`, via MCP ou avec le fallback CLI explicite :

```bash
npx supabase db advisors --linked --type security --level info --fail-on none --output-format json
npx supabase db advisors --linked --type performance --level info --fail-on none --output-format json
```

La sortie CLI par défaut n'est jamais considérée comme un inventaire complet.
Lorsque disponibles, conserver au minimum `name`, `level`, `title`, `detail`,
`metadata`, `remediation` et `observed_at`. Les nombres de findings restent un
état runtime mutable et ne sont pas un contrat.

Le script `apps/web/scripts/supabase-security-advisors.mjs` reste le garde
contractuel de sécurité/RLS du dépôt ; il ne devient pas un inventaire général.
Le garde CLI et l'inventaire MCP sont rapportés séparément.

### Supabase Log Query

Les requêtes de logs Supabase sont une ressource facturée et soumise à quota.
Par défaut :

```text
SUPABASE_LOG_QUERY_MODE = FORBIDDEN_UNLESS_NEEDED
```

Les opérations suivantes ne justifient jamais à elles seules une lecture des
logs :

- inventaire des migrations ;
- dry-run de migration ;
- Advisors security/performance ;
- inspection du schéma ;
- tests locaux ;
- diagnostic GitHub Actions lorsqu'un log GitHub suffit.

Préférer respectivement la CLI Supabase, le plugin Supabase structuré et les
logs GitHub Actions. L'outil MCP `query_logs`, le Logs Explorer Supabase et
toute Management API de logs sont des opérations coûteuses en quota.

Ne jamais sonder ou poller les logs en boucle, lancer plusieurs recherches
exploratoires larges, commencer par une fenêtre de 24 h, interroger toutes les
sources sans justification ou répéter une requête identique sans avoir analysé
son résultat. La première requête autorisée, uniquement lorsque les logs sont
réellement nécessaires, respecte :

```text
TIME_WINDOW <= 5 minutes
SOURCE = une seule source pertinente
FIELDS = champs strictement nécessaires
FILTER = erreur/request id/status/endpoint connu si disponible
QUERY_COUNT = 1
```

Si le signal est absent, élargir progressivement de 5 min à 15 min puis 1 h,
jamais directement à 24 h. Au-delà de 15 minutes, de plusieurs sources ou de
plus de deux requêtes de logs dans le même diagnostic, STOP et demander une
autorisation explicite à l'utilisateur. `LIMIT` ne constitue pas un budget de
scan suffisant.

Après avoir trouvé un timestamp, un request id, un SQLSTATE ou une autre ancre,
réutiliser cette ancre et interroger uniquement la source adjacente nécessaire.
Ne pas rescanner toute la période. Les logs Supabase ne sont jamais un
mécanisme de monitoring continu.

Toute utilisation de logs Supabase rapporte :

```text
SUPABASE_LOG_QUERY_USED: yes/no
SOURCE:
TIME_RANGE:
QUERY_COUNT:
REASON:
```

`npx supabase link --project-ref <project-ref>` enregistre la cible locale ;
il ne prouve pas qu'une migration est appliquée sur le projet distant. La
preuve d'alignement de l'historique repose sur
`npx supabase migration list --linked`, après vérification de la paire
`local`/`remote`.

En cas de `403`, diagnostiquer l'accès dans cet ordre :

1. vérifier la commande authentifiée et rapporter sa source dans
   `CLI_AUTH_SOURCE` ;
2. vérifier l'identité utilisée par le CLI avec `npx supabase projects list` ;
3. confirmer que le projet et son organisation sont visibles, puis relancer le
   contrôle concerné.

Si le projet n'est pas visible, classer l'incident comme un mauvais compte,
une mauvaise organisation, une permission insuffisante ou un scoped PAT sans
la capacité requise. Les advisors demandent `Advisors Read`; la lecture des
logs demande `Logs Read`; l'application de migrations demande
`Migrations Read-write`. Un rôle Owner/Admin n'est pas intrinsèquement requis
si le scoped PAT possède les permissions minimales nécessaires.

Le scoped PAT ne doit jamais être stocké dans le dépôt ni documenté avec sa
valeur. `SUPABASE_ACCESS_TOKEN` reste un secret de tooling CLI uniquement,
jamais `NEXT_PUBLIC_*` et jamais une variable du runtime applicatif. Il peut
provenir du stockage sécurisé de `supabase login` ou d'un secret store dédié.

`npx supabase db push`, `npx supabase migration repair` et
`npx supabase db reset` ne sont pas des remèdes à un problème d'authentification
ou de scope. Ils sont soit mutatifs, soit réservés au replay CI explicitement
autorisé, et ne doivent pas être utilisés pour contourner un `403`.

Avant un vrai `db push`, lorsque CLI et MCP sont disponibles, comparer la
cible projet, le dernier historique distant, les advisors BEFORE et le
`db push --dry-run`. Un état incompatible est
`SUPABASE_STATE_DIVERGENCE` et bloque la mutation. Pour un lot SQL automatique,
rapporter séparément les advisors `SECURITY_ADVISORS_BEFORE/AFTER` et
`PERFORMANCE_ADVISORS_BEFORE/AFTER`, ainsi que `NEW_FINDINGS`,
`RESOLVED_FINDINGS` et `UNCHANGED_FINDINGS`. Un nouvel `ERROR` ou `WARN` causé
par le lot bloque la clôture sauf décision explicite.

Un statut de branche `MIGRATIONS_FAILED` est un signal à confronter à
`migration list`, l'état réel du projet, les logs et le dry-run courant ; il ne
justifie pas à lui seul un `repair`, un reset ou un push.

## Runtime local non supporté

- Docker est explicitement **en pause complète sur le poste utilisateur**.
  Docker, WSL, Supabase local et les autres runtimes de conteneurs ne font plus
  partie de l'environnement de développement et de validation locale supporté.
- Ne jamais demander à Codex d'installer, démarrer, sonder ou arrêter Docker,
  WSL, un daemon ou un runtime de conteneurs localement.
- Cette règle n'interdit pas un runtime de conteneurs fourni par un runner CI
  hébergé et éphémère, exclusivement dans une CI explicitement dédiée au replay
  Supabase.
- `supabase start`, `supabase status` et `supabase db reset` sont exclus du
  workflow local CURRENT. Ils peuvent uniquement être utilisés dans une CI
  hébergée et éphémère explicitement dédiée au replay Supabase.
- Toute opération locale qui exige réellement un runtime conteneurisé est
  classée `UNSUPPORTED_CONTAINER_RUNTIME` ; ne pas demander l'installation
  d'un runtime en guise de fallback.
- Les opérations Supabase courantes utilisent `npx supabase` contre le projet
  distant explicitement lié. Les commandes distantes en lecture, dont les
  advisors avec `--linked`, restent autorisées ; l'application des migrations
  canoniques suit l'automatisation bornée ci-dessus. Toute autre mutation
  distante reste explicite et séparée.
- `apps/web/supabase/config.toml` et l'arbre des migrations restent canoniques.
  Leur conservation ne constitue pas un support du runtime Supabase local.

## Skills applicables

Charger `.agents/skills/cleanmymap-supabase/SKILL.md` (inspection préalable, pgTAP et invariants RLS/migrations) et `.agents/skills/cleanmymap-security/SKILL.md` pour toute évolution sensible.

Pour une question de performance PostgreSQL, consulter aussi `.agents/skills/supabase-postgres-best-practices/SKILL.md` comme référence externe d'appoint. Ce guide ne remplace jamais le contrat local ci-dessus et n'autorise ni Supabase local/Docker, ni mutation distante, ni exécution SQL hors des environnements et workflows autorisés.
