# Database — index de responsabilités

**État : `CURRENT` pour l'orientation**, pas pour un inventaire figé du schéma. Le SQL versionné, les migrations, les RPC, les règles de données et les tests propriétaires prévalent sur tout résumé de ce dossier. La présence d'une migration Git ne prouve pas son application sur une base distante.

## Lecture ciblée

| Question | Source canonique | Vérification |
|---|---|---|
| Sources de vérité, familles de données et stockage | [`../architecture/data-governance.md`](../architecture/data-governance.md) (`CURRENT`) | Types, contrats, code, migrations `apps/web/supabase/migrations/` |
| RLS et permissions réellement appliquées | [`../security/authz-authn-regles.md`](../security/authz-authn-regles.md) (`CURRENT`) et [`../security/supabase-review-checklist.md`](../security/supabase-review-checklist.md) | SQL, AuthZ serveur, clients `service_role`, tests d'accès négatifs |
| Capacités et scopes proposés | [`../security/authorization-capabilities.md`](../security/authorization-capabilities.md) (`PLAN / TARGET`) | Aucune permission actuelle ne se déduit de cette cible |
| Requêtes, index, RPC et agrégations | [`supabase-table-optimization-playbook.md`](./supabase-table-optimization-playbook.md) (`CURRENT`, méthode) | Plan `EXPLAIN`, requête cible, volumétrie et RLS du flux |
| Quotas et coûts | [`supabase-quota-audit.md`](./supabase-quota-audit.md) (`AUDIT`) | Observations datées ; revalider le service et les accès |
| Requêtes et index historiques | [`QUERY_INDEX_AUDIT.md`](./QUERY_INDEX_AUDIT.md) (`AUDIT`) | Ne pas reconduire une mesure historique sans exécution |
| Transactions et opérations atomiques | [`ATOMIC_OPERATIONS_AUDIT.md`](./ATOMIC_OPERATIONS_AUDIT.md) (`AUDIT`) | Runtime, migrations et tests PostgreSQL lorsque disponibles |
| Revue Supabase historique | [`../security/supabase-linked-advisories-2026-05-20.md`](../security/supabase-linked-advisories-2026-05-20.md) (`SNAPSHOT`) | Advisors réellement consultés et datés |
| Actualisation des données | [`../operations/audits/supabase-refresh-strategy-audit.md`](../operations/audits/supabase-refresh-strategy-audit.md) (`AUDIT`) | Consommateurs et coûts d'actualisation actuels |

## Invariants pour les changements

1. Partir du chemin de lecture/écriture réel et de son propriétaire : API, client navigateur/mobile, import, RPC, fonction ou trigger. Ne jamais transformer une table d'audit, une projection ou un cache en source métier concurrente.
2. Pour une requête croissante, borner le périmètre (utilisateur, action, période, territoire, statut), sélectionner les colonnes utiles et vérifier pagination, volume et index. Un compteur n'exige pas l'export complet de sa table.
3. Préserver AuthN/AuthZ serveur, ownership, RLS, permissions des fonctions, restrictions de Storage et projection publique. `service_role` est une capacité technique serveur, **pas** une autorisation utilisateur.
4. Les modifications persistantes passent par l'unique arbre canonique de migrations et impliquent consommateurs, types, tests et rétrocompatibilité justifiée. Le mode d'exécution CURRENT utilise uniquement la CLI Supabase contre le projet lié ; Docker local, WSL et Supabase local restent en pause. Une application distante exige la vérification de la cible, de l'historique, du dry-run et des contrôles de sécurité avant `db push --linked --yes` ; elle ne remplace pas les preuves PostgreSQL ou pgTAP.
5. Distinguer explicitement `STATIC_CONTRACT`, test exécuté et validation transactionnelle PostgreSQL. Si les contraintes, triggers ou règles RLS n'ont pas été exécutés, déclarer `DB_SEMANTICS_NOT_EXECUTED`.

### CURRENT — besoins structurés d'action (6A1)

La représentation persistante canonique des besoins est `public.action_needs`.
Elle porte les huit valeurs exactes de `COMMUNITY_HELP_CATEGORIES`, les
statuts persistés `open`, `fulfilled` et `cancelled`, ainsi que les contraintes
de longueur, de date et de cohérence de `fulfilled_at`. `expired` est une
projection de lecture lorsque `status = open` et que `expires_at < now()` ; il
n'est jamais persisté.

La table est protégée par RLS et aucun rôle navigateur (`anon` ou
`authenticated`) ne dispose d'une écriture directe. Les mutations passent par
un service serveur authentifié et autorisé ; les routes communautaires
réutilisent cette représentation sans créer une seconde table ou un second
statut effectif.
La lecture publique d'un besoin ouvert est limitée à son action parente
publiée, visible, approuvée et explicitement `access_mode = public`. Son
éligibilité temporelle utilise l'instant canonique UTC `actions.event_start_at`;
les actions `internal` et `invite_link` restent exclues.

Pour le classement des sources de stockage (Git, navigateur, Supabase, cache/ISR, Storage), voir **uniquement** `../architecture/data-governance.md` : aucun second tableau n'est maintenu ici. Les familles de tables sont inventoriées dans cette source et dans les migrations, pas dans cet index.

### CURRENT — préférences d'aide et suggestions (6A4)

`public.community_helper_skills` est la représentation canonique des catégories
d'aide choisies volontairement par un membre. Elle utilise exclusivement
`COMMUNITY_HELP_CATEGORIES`, reste privée par utilisateur sous RLS et ne crée
ni annuaire, ni badge, ni score. Les routes `GET` et `PUT`
`/api/community/helper-skills` lisent et remplacent l'ensemble via la RPC
serveur atomique ; l'identité vient uniquement de la session.

`GET /api/community/needs/suggestions` réutilise la projection publique
canonique des besoins. Il ne sélectionne que les besoins ouverts, non expirés
et réellement publiés, correspondant aux catégories choisies. Le territoire
préféré et ses voisins canoniques ordonnent les résultats sans exclure les
autres territoires. Aucune notification n'est générée par ce lot.

### CURRENT — digest communautaire in-app

`public.community_digest_runs` est la trace canonique d'une génération de
digest par membre, cadence et période. Les périodes sont calculées en
`Europe/Paris` : `daily` utilise `YYYY-MM-DD` et `weekly` utilise l'année et
la semaine ISO (`YYYY-Www`), y compris aux frontières d'année et de changement
d'heure. L'unicité `(user_id, cadence, period_key)` rend les retries
idempotents.

Le refresh `POST /api/community/digest/refresh` est authentifié, limité et
déclenché depuis le parcours communautaire. Il consulte d'abord les
abonnements actifs et les exécutions déjà enregistrées ; une période traitée
ne relance pas l'agrégation. Pour une future pré-action,
`public_visibility_started_at` est le premier passage effectivement public ;
`published_at` reste le marqueur de publication initiale et sert de repli
uniquement pour les anciennes lignes qui n'ont pas encore ce nouveau marqueur.
Pour un résultat, `results_published_at` est capturé lors de sa première
visibilité publique effective et n'est jamais recalculé à partir de
`published_at` ou `updated_at`. Pour un besoin ouvert, la date canonique est le
maximum entre `created_at` du besoin et la première visibilité publique de son
action porteuse. Les timestamps historiques de résultats qui ne peuvent pas
être établis sans inventer de date restent absents. Seules les références
publiques dues, dédoublonnées et limitées à dix entrées sont transmises à la
RPC.

La RPC `commit_community_digest_run` est réservée à `service_role` : elle
verrouille la clé logique, persiste le run et crée, dans la même transaction,
zéro notification pour un résultat vide ou une notification `community` unique
pour un résultat non vide. Aucun cron, email ou abonnement implicite n'est
introduit. Les contrats SQL statiques et le pgTAP sont présents ; leur
exécution PostgreSQL reste à distinguer dans les preuves de validation.

### CURRENT — matching et échanges privés buddy des actions futures (6C2)

La migration append-only `20261030000030_action_buddy_matching.sql` ajoute les
tables privées `action_buddy_availability`, `action_buddy_requests` et
`action_buddy_proposals`. Les clés étrangères suivent `actions` et les
requêtes, les statuts sont fermés par `CHECK`, et les index uniques partiels
portent les invariants actifs : une demande `open|matched` par
demandeur/action, une proposition `pending` par mentor/demande et un seul
mentor `matched` par action. Le matching actif reste porté par la demande ;
aucune quatrième table n'est utilisée.

RLS est activé et les grants `anon`/`authenticated` sont révoqués pour les
trois tables. Les routes serveur utilisent `service_role` après AuthN/AuthZ
Clerk et ownership ; l'acceptation est limitée à
`accept_action_buddy_proposal(uuid)`, qui verrouille l'action, la demande, la
proposition, les inscriptions confirmées et la disponibilité avant de muter
les états. Le pgtap `action-buddy-contract.pgtap.sql` couvre contraintes,
grants, RLS, refus métier, replay et atomicité séquentielle ; la preuve
multi-session est `e2e/action-buddy-concurrency.mjs`. Leur présence Git ne
prouve pas une exécution PostgreSQL distante ou locale.

Le panneau web reste conditionné à l'inscription future `confirmed` et ne
projette aucune liste publique. Les demandes ouvertes et propositions n'ont
pas d'identité affichée ; après un match, les deux acteurs reçoivent une
projection minimale du partenaire. Les événements de proposition,
acceptation et annulation pertinente utilisent `app_notifications` de type
`community`, avec `eventKey` unique par destinataire. Le premier DM réutilise
`app_messages` et vérifie le match `action_buddy_requests` au moment de
l'envoi via `buddyRequestId`; `action_share_contact_requests` reste réservé au
partage d'action.

### CURRENT — visibilité publique et décisions UTC des actions

La lecture publique de `public.actions` exige une action `access_mode =
'public'`, visible et autorisée par `review_state`; le créateur et
`service_role` conservent leurs branches d'accès dédiées. Les actions
`invite_link` ne sont donc pas exposées par la policy publique. La fonction
publique historique `can_insert_action_message_reference(uuid)` reste
réservée à `service_role`; la policy de `app_messages` utilise son helper
privé authentifié, avec le même filtre public, de revue et de disponibilité
fondé sur `event_start_at`.

Les besoins ouverts, l'acceptation buddy et les transitions de trajets
utilisent l'instant UTC persistant de l'action. Pour un trajet, `departure_at`
doit être strictement antérieur à `event_start_at` et appartenir à la même
date civile dans `action_timezone`; les changements d'heure sont donc traités
par le fuseau IANA de l'action sans reconstruction Europe/Paris. Les signatures,
verrous, contrôles d'acteur, états terminaux et droits `service_role` restent
inchangés. Les contrats pgTAP et les tests statiques sont versionnés ; leur
présence ne prouve pas une exécution PostgreSQL distante et doit rester
qualifiée `DB_SEMANTICS_NOT_EXECUTED` tant qu'une instance isolée ou staging
n'a pas exécuté ces scénarios.

## Découvrir un objet SQL sans lire toutes les migrations

- Identifier l'objet avec son schéma et, pour une fonction surchargée, sa
  signature d'identité. Rechercher son nom littéral sous
  `apps/web/supabase/migrations/` ; vérifier les créations, modifications,
  renommages et suppressions. Une occurrence n'est pas une provenance prouvée.
- Distinguer le schéma Git attendu (replay de la lane éphémère autorisée),
  le schéma distant observé en lecture seule et les types générés.
- Pour un inventaire reproductible, lire les métadonnées PostgreSQL :
  relations, colonnes, contraintes, index, RLS, policies, ACL, signatures
  de fonctions et triggers. Ne pas exporter les lignes métier ni les secrets.
  Les sorties locales restent sous `artifacts/`, non versionnées.
- Associer à chaque inventaire sa cible, son environnement, le SHA Git de
  référence, l'historique de migrations observé et la date de lecture.
  L'introspection distante ne démontre pas à elle seule l'alignement avec Git.
- Rechercher tables, RPC et routes dans les workspaces pertinents ; vérifier
  les services, contrats et tests propriétaires. La preuve de comportement
  PostgreSQL, de concurrence et de RLS reste distincte du catalogue.
- Outillage intégré (`CURRENT`) :
  - Requête SQL read-only canonique : [`apps/web/supabase/schema-catalog.READ_ONLY.sql`](../../apps/web/supabase/schema-catalog.READ_ONLY.sql) (schémas `public`/`private`, ACL schémas/relations/colonnes/fonctions, séquences, types/enums, héritage, contraintes, index, triggers et policies `public`/`private` + `storage.objects`/`storage.buckets`, sans lignes métier, valeurs de séquences ni corps de fonctions).
  - Générateur d'analyse DDL statique depuis un arbre Git immuable (`--ref <SHA>`), provenance par objet, mapping consommateurs et contrôle de fraîcheur (migrations + consommateurs) : `npm run audit:sql-catalog -- --output artifacts/sql-catalog/git-static-ddl.json [--compare-remote artifacts/sql-catalog/remote-observed.json] [--check-freshness artifacts/sql-catalog/git-static-ddl.json]`. Distinguer explicitement cette analyse DDL statique (`STATIC_DDL_ANALYSIS`, `DB_SEMANTICS_NOT_EXECUTED`), le catalogue distant observé (`supabase-linked-read-only`) et un véritable replay PostgreSQL sur lane éphémère autorisée.
