# Runbook CURRENT — convergence Supabase par CLI liée

La **CLI Supabase liée** (`npx supabase db push --linked --yes`) est l'unique
voie canonique d'application des migrations de `apps/web/supabase/migrations/`
vers le projet cible `trktzkgujgpgsgkoyndn`. Son application est automatique
dès que le préflight est `READY_TO_APPLY`, que les preuves obligatoires et le
backup requis par le risque sont conformes et que la cible configurée est
correcte, sans demande ni confirmation par migration. Le workflow protégé
exécute la CLI liée avec `npx supabase db push --linked --yes`, commande
canonique d'application. Une précondition manquante ou une erreur
d'application maintient uniquement la file concernée en attente jusqu'à
résolution, puis le cycle reprend automatiquement.

Le workflow `.github/workflows/supabase-convergence.yml` applique la file
canonique publiée dans l'environnement protégé `supabase-production`. Il se
déclenche sur publication de migrations ou de ses contrôles, à la fin des
preuves SQL ou de la sauvegarde, quotidiennement à 03:15 UTC et sur demande.
Les applications sont sérialisées. Le workflow vérifie le projet, l'historique,
les preuves obligatoires et la stabilité de `main` avant l'appel à la CLI liée.
Il utilise les secrets existants de l'environnement protégé.

La réception d'un prompt suit ses migrations attribuées et celles dont elles
dépendent. Conserver le préflight de toute la file et le workflow automatique,
puis vérifier dans l'historique distant l'application exacte de toutes les
migrations requises par ce prompt. Une migration ultérieure étrangère ne
prolonge pas cette réception : rapporter séparément
`TASK_MIGRATIONS_APPLIED` et l'état global (`ALIGNED`, `READY_TO_APPLY` ou
autre statut du préflight). Ne pas appliquer manuellement un sous-ensemble ni
relancer la convergence à la main pour poursuivre les migrations étrangères;
la file complète et le workflow protégé en restent responsables. Les preuves,
backups, préconditions, séquencement et contrôles obligatoires s'appliquent
toujours à l'ensemble de la file.

## Ordre de priorité de connexion Supabase

1. **`supabase_mcp` pour le diagnostic en lecture seule et l'import autorisé** : l'utiliser en
   premier pour inspecter schéma, contraintes, clés étrangères, politiques RLS,
   Advisors et comptages agrégés. Son authentification est indépendante de la
   CLI. Une exception distincte autorise l'écriture ciblée dans `public.actions`
   pour les imports complets de `documentation/operations/data-import/`, après
   autorisation explicite du propriétaire, contrôle anti-doublon récent,
   vérification des valeurs et provenances, puis relecture de la ligne et de
   ses relations. Cette exception n'autorise aucune migration, écriture d'une
   autre table ni autre mutation de production; elle ne remplace pas la CLI
   liée comme voie d'application des migrations.

   Pour les rattachements d'identité, résoudre le handle public `@maxence_drm`
   par `public.profiles.handle` en lecture seule et vérifier qu'une seule ligne
   correspond. `current_user = postgres` et `auth.uid() = null` sont des valeurs
   normales du contexte SQL MCP : elles ne prouvent ni ne contredisent
   l'identité applicative et ne justifient pas de bloquer sur une reconnexion
   MCP. Une recherche de handle absente ou ambiguë bloque le rattachement.
   Ne jamais inscrire d'adresse e-mail personnelle, mot de passe, session ou
   jeton dans Git. La procédure complète est dans
   [le contrat d'import](./data-import/README.md#décision-dimport-direct-en-production).
2. **CLI liée pour les opérations propres à la CLI** : `npx supabase` utilise
   notamment le stockage natif `NATIVE_CREDENTIAL_STORE`; sa session peut
   expirer. Elle sert au préflight
   `npm run supabase:migration:preflight -- --dry-run` et à la voie de
   migration protégée décrite ci-dessous. Si elle
   renvoie `Invalid access token` ou si le projet n'est pas lié, ne pas répéter
   les tentatives : poursuivre les diagnostics possibles via MCP, puis demander
   une reconnexion humaine avec `npx supabase login` et
   `npx supabase link --project-ref trktzkgujgpgsgkoyndn`. Ne jamais demander,
   afficher ou committer un token ou un code de session.
3. **GitHub Actions pour les preuves et la convergence** :
   `.github/workflows/supabase-sql-proof.yml` est la source canonique des
   preuves PostgreSQL éphémères exigées par `SENSITIVE_PROOF_STATUS` pour les
   migrations sensibles; `.github/workflows/supabase-convergence.yml` porte le
   contrôle protégé de convergence après publication.

Pour les opérations de CLI qui requièrent le mot de passe de base,
vérifier localement le nom exact `SUPABASE_DB_PASSWORD` dans
`apps/web/.env.local`. Ne jamais afficher ni committer sa valeur. Les migrations
canoniques suivent l'application automatique bornée ci-dessus. Toute écriture
distante hors de cette file reste soumise à l'autorisation explicite du
propriétaire et aux contrôles R02, quel que soit le canal d'accès.

Les workflows `.github/workflows/supabase-sql-proof.yml`
(`supabase-sql-proof-ephemeral`), `.github/workflows/e2e-supabase.yml`
(`e2e-supabase-ephemeral`) et
`.github/workflows/supabase-backup-restore-proof.yml` restent des lanes
indépendantes de validation (preuves PostgreSQL ciblées des changements
sensibles, E2E applicatif et backup/restore). La lane SQL complète est
déclenchée manuellement en `FULL`; les migrations ordinaires compatibles ne
déclenchent pas de reconstruction PostgreSQL.

## 1. Procédure canonique d'application par CLI liée

Après publication des migrations sur `main`, le workflow applique la file
selon cette séquence sérialisée. Les commandes ci-dessous permettent le diagnostic
et la vérification des étapes :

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
   - Après un échec au reset, lancer `isolate-replay` pour localiser le premier
     préfixe fautif et conserver ses empreintes exactes. Ce résultat est un
     `DIAGNOSTIC`, jamais une preuve d'application ni de passage pgTAP; si le
     reset échoue, les tests SQL n'ont pas été exécutés. Ne pas modifier un
     test pour masquer cet échec.
   - Si le premier bloqueur est une migration déjà publiée mais encore en
     attente, une migration forward-only ultérieure ne peut pas être atteinte
     au replay. Ne corriger cette migration que si une exception ADR-006 déjà
     applicable nomme cette version et autorise explicitement la correction
     observée. Sans exception correspondante, conserver la file bloquée et
     obtenir une décision propriétaire documentée dans l'ADR avant toute
     correction de source historique. L'ancienneté non appliquée ne constitue
     pas une autorisation implicite. Ne jamais utiliser `migration repair`,
     une DDL manuelle ou un replay Supabase local pour contourner ce blocage.
   - Après une correction autorisée, reconstruire une preuve `PROOF` sur le
     candidat exact et vérifier à nouveau toute la file avec le préflight
     `READY_TO_APPLY` avant la convergence protégée. Une preuve isolée ou un
     statut `PUBLISHED` ne remplace ni cette preuve, ni le postflight `ALIGNED`.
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

## 2. Convergence GitHub Actions

Le workflow utilise le préflight et le validateur de preuves canoniques. Une
preuve SQL absente déclenche la lane éphémère existante sur `main`. Pour une
file sensible, une sauvegarde chiffrée récente et vérifiée est requise. Le
workflow réutilise la sauvegarde existante ou demande le workflow de sauvegarde
si elle a expiré. La vérification inclut l'intégrité, la restauration isolée
et la récupération du fichier chiffré. Le délai maximal de 24 heures limite la
fenêtre de perte potentielle pour une opération sensible.

Les événements de fin de preuve et de sauvegarde relancent la convergence.
Les preuves compatibles sont reconnues par leurs empreintes exactes et leur
provenance GitHub. Un échec de CI sans rapport avec les contrats de la file
ne bloque pas l'application. Un blocage réel crée ou met à jour une issue
unique assignée à `maxd4`. Une preuve ou une permission manquante reste
bloquante. Les protections de l'environnement GitHub demeurent applicables.

Une migration portant `WEB_COMPATIBILITY_REQUIRED: pt409-v1` exige une
compatibilité attestée avec le déploiement Production READY servi par l'alias
public. Le contrôle vérifie le projet, l'identité du déploiement et son SHA
Git, puis les signatures RPC SQL de la file et les adaptateurs Web concernés.
Les tests ciblés s'exécutent sur un instantané jetable des sources de ce SHA,
avec les dépendances verrouillées correspondantes. Les sondes vérifient les
réponses aux conflits PT409 et aux refus 42501. Une modification Web indépendante
sur `main` n'invalide pas ces preuves.

Les preuves SQL existantes restent réutilisables lorsque leurs entrées exactes
correspondent. L'identité des fichiers de migration seule ne prouve aucune
compatibilité Web. Les contrats concernés sont liés aux preuves SQL des entrées
exactes et à leurs tests Web. Une migration gardée inconnue demande une revue
du contrat. Une modification SQL invalide les preuves SQL correspondantes.
Une incompatibilité effective ou une preuve indispensable impossible à obtenir
maintient la file bloquée. Un nouveau déploiement peut être demandé au propriétaire
uniquement si nécessaire pour résoudre cette incompatibilité ou obtenir cette
preuve. Le workflow consulte Vercel en lecture seule et ne déploie jamais.
Il revérifie le déploiement, la file et `main` avant application.

Le résultat `ALIGNED` après application exige un historique sans migration
en attente. Une publication Git seule ne constitue aucune preuve d'application.
Les tests de charge, de saturation, de concurrence destructrice et les
réinitialisations sont interdits en production.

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
node --test scripts/ci/supabase-convergence-automation.test.mjs scripts/ci/supabase-convergence-workflow.test.mjs scripts/ci/supabase-migration-preflight.test.mjs
npm run check:github-actions
```
