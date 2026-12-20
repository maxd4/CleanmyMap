# Domaine Gamification

Ce dossier porte les contrats et calculs de progression de l'application web :
XP, niveaux, statuts, badges, jalons et journal d'événements de contribution.

## Sous-domaines

```text
gamification/
├── progression/       règles, faits, calculs, catalogues et projections
├── reconciliation/    événements, plans, reçus, notifications et exécution
├── badges/             catalogue et lectures de badges spécialisées
├── points/             compatibilité analytique des points historiques
├── referrals/          invitations et récompenses de parrainage
├── territorial-legends/ classement territorial, consentements et preuves annuelles
├── progression.ts     façade publique historique de progression
├── progression-data.ts façade publique historique des données de progression
└── types.ts            types partagés minimaux
```

`progression/` est l'owner unique des règles versionnées, des faits métier,
des formules XP/niveaux et des projections utilisateur, leaderboard et
spécialisations. `reconciliation/` est l'owner unique de l'identité et de
l'écriture des événements `progression_events`, des plans de diff, des reçus,
notifications, refreshs et exécutions de réconciliation. Les deux frontières
réutilisent les mêmes types et règles ; aucune seconde implémentation n'est
créée.

`badges/`, `points/`, `referrals/` et `territorial-legends/` restent des sous-domaines autonomes. `points/` est une compatibilité analytique, pas une économie XP concurrente.

## Frontières internes du moteur

- `progression/gamification-registry.ts` possède le catalogue des mécaniques et la classification des événements. Les définitions unitaires restent dans leurs modules propriétaires ; `progression-utils.ts` conserve ses utilitaires de données Actions et ses exports historiques.
- `reconciliation/gamification-reconciliation-receipt.ts` construit le reçu déterministe. `gamification-reconciliation-receipt-types.ts` porte le contrat partagé et `gamification-reconciliation-receipt-store.ts` réalise les lectures, insertions et finalisations conditionnelles de notifications.
- `territorial-legends/territorial-window.ts` possède la fenêtre civile de 90 jours ; `territorial-ranking.ts` projette les faits en classements et vainqueurs ; `territorial-facts-loader.ts` charge les actions, participations, consentements et profils autorisés. `engine.ts` compose et conserve les exports consommés par les routes et la réconciliation.

- `progression/gamification-contract-types.ts` possède les identités et types du catalogue ; `progression-source-types.ts` les lignes sources et paramètres d'événement ; `progression-level-types.ts` les conditions et statistiques de niveau ; `progression-response-types.ts` les DTO. `progression-types.ts` conserve les exports historiques sans redéfinition.
- `progression/gamification-catalog-progression-facts.ts` projette les métriques en paliers. `gamification-catalog-loader.ts` charge les dépendances privées ; `leaderboard-badge-projection.ts` agrège les faits publics par utilisateur ; `progression-ranking-batch.ts` possède les lectures paginées du classement. Les deux projections partagent les progressions de base.
- `referrals/referral-contribution-proof.ts` possède la sélection de la première contribution CURRENT admissible (date civile, puis identifiant). Le fallback temporel stable est la date de filiation, puis l'époque documentée ; aucune date d'exécution n'est injectée. Les anciens événements dont la preuve reste admissible ne sont pas recrédités par le chemin incrémental ; la reconstruction complète converge vers la première preuve.

La séparation préserve les identités et les interfaces existantes. Les corrections de preuve (parrainage, paliers infinis de modération, erreurs de lecture) ne créent ni nouvelle règle économique, ni permission, ni migration SQL.

### Lectures complètes avant reconstruction

`progression/gamification-evidence-pagination.ts` réutilise la primitive
`readBoundedPages` du domaine Actions. Les lectures raccordées demandent
un décompte exact et un ordre stable avec clé unique, avancent du nombre
réel de lignes retournées et refusent tout inventaire incohérent, y compris
les doublons entre pages. Le budget de 100 000 lignes par inventaire et
le découpage des filtres IN en groupes de 200 identifiants bornent les
lectures ; un dépassement provoque une erreur, jamais un résultat partiel.

Les appels de reconstruction et de preuve de parrainage demandent
`loadActionRowsForUser(..., { complete: true })` ; la lecture limitée
historique reste réservée aux consommateurs existants non migrés.
La lecture du journal avant la RPC est exhaustive selon ce contrat.
La lecture stricte des zones propres reste distincte du best-effort
d'affichage. La reconstruction des spécialisations terrain utilise le même
owner d'attestations en mode complet, y compris actions liées et présences
confirmées ; les preuves territoriales actives sont lues selon leur clé
`proof_id` et une preuve mal formée bloque la reconstruction. Un inventaire vide explicitement complet est un résultat
valide ; une erreur, un décompte inconnu, une page incohérente ou une
relation organisateur dont l'action manque interrompent le traitement.
Le décompte et les identités ne constituent pas un snapshot transactionnel
des sources métier. Consulter le contrat technique pour les limites.

## Contrat courant

Le contrat publié courant est `progression-rules-v3`, représenté par
`ProgressionRulesV3` et l'export canonique
`PROGRESSION_RULES_V3` dans `progression/progression-rules.ts`. Les niveaux
suivent les seuils XP calibrés de `progression/economy-calibration.ts`; les
anciennes exigences de contribution restent informatives et ne bloquent plus le
niveau. Les faits métier vérifiés restent la provenance des récompenses.

La progression reste déterministe et dérivée de faits métier vérifiés. Les
consommateurs importent les types et règles depuis leur module propriétaire ;
un barrel ne doit pas recréer une seconde identité du contrat.

## Reconstruction CURRENT

Le moteur CURRENT est reconstructible depuis les faits métier canoniques. Le
contrat versionné est `GAMIFICATION_RULES_V1` dans
[`progression/gamification-rules.ts`](./progression/gamification-rules.ts). La chaîne de calcul est :

```text
sources métier → GamificationRulesV1 → computeExpectedGamificationState
→ reconcileUserGamification → progression_events → profil/niveaux/badges
```

`computeExpectedGamificationState` est pur : il ne lit jamais le ledger et ne
modifie aucune donnée. Il indexe les faits par mécanique, puis conserve l'ordre des règles et les filtres par type d'événement et scope. Le contrat porte `rulesVersion` pour l'identification
humaine et `rulesRevision` pour les comparaisons monotones ; chaque mécanique
CURRENT porte aussi `introducedInRulesRevision`. Chaque événement attendu porte
une identité logique stable et une provenance (`rulesVersion`, `rulesRevision`,
`mechanicId`, `introducedInRulesRevision`, source, `awardKind` et palier lorsque
nécessaire). Une lecture en échec des organisateurs, participants, filleuls, zones propres (mode strict de reconstruction) ou dossiers de modération interrompt le calcul attendu : une erreur n'est pas une preuve d'absence. La projection destructive du ledger ne doit pas être appelée sur ces faits incomplets. Les lectures d'affichage best-effort restent distinctes.

Le reconciler ne possède que les événements
CURRENT explicitement identifiés ; les événements LEGACY et les sources métier
restent préservés. Une évolution de règle met à jour ou retire la projection
CURRENT, elle n'ajoute jamais une compensation additive.

Le profil conserve `currentAppliedRulesRevision` et
`lastAcknowledgedRulesRevision`. La nouveauté est orthogonale à l'état : une
mécanique introduite par la dernière révision applicable peut être
`not_started`, `in_progress` ou `completed`. L'action utilisateur
`POST /api/gamification/me/acknowledge-rules-migration` acquitte l'affichage
sans supprimer la mécanique, ses faits ni l'historique des reçus.

La lecture `GET /api/gamification/me` et les deux acquittements de cette
surface utilisent `requireAuthenticatedAccess()` ; les handlers ne dérivent
jamais l'identité depuis une autre source après le garde et n'initialisent pas
de client Supabase privilégié avant l'AuthN. L'acquittement de
réconciliation accepte uniquement `{ notificationId: UUID }` sans propriété
supplémentaire. Sa mutation reste owner-scoped et idempotente, sans révéler
qu'une notification existe pour un autre compte.

Les tests de reconstruction couvrent notamment `XP → XP`, `XP → BADGE_ONLY`
et `BADGE_ONLY → NON_GAMIFIED`, avec baisse possible de l'XP et du niveau.

## Reçu utilisateur de réconciliation

`reconciliation/gamification-reconciliation-receipt-types.ts` porte le contrat structuré
`GamificationReconciliationReceipt` ; `gamification-reconciliation-receipt.ts` le construit et conserve les exports compatibles. Le reconciler le construit depuis le
même plan déterministe que les écritures `progression_events`, puis le
persiste dans `app_notifications` uniquement lorsqu'une conséquence visible
existe. Le payload contient les versions de règles, les valeurs XP et niveaux
avant/après, les identifiants canoniques des progressions, badges et jalons,
ainsi que les compteurs d'événements ajoutés, modifiés et retirés et
`catalogChanges` (`newProgressionIds`, `newMilestoneIds`,
`retiredMechanicIds`). Une nouvelle mécanique applicable reste un changement
visible même si elle ne produit encore ni XP ni badge.

Un plan sans changement visible ne crée aucune notification. La persistance
reste propriétaire de l'utilisateur et protégée par RLS ; `app_notifications`
est une boîte de réception utilisateur, jamais un remplacement de
`admin_operations_audit`. Le client peut extraire le reçu avec
`getGamificationReconciliationReceipt` sans recalculer le delta.

Le loader ignore tout payload qui n'est pas un reçu de réconciliation valide,
qui est déjà acquitté ou dont `receipt.userId` ne correspond pas à l'utilisateur
demandeur. Cette vérification complète le filtre SQL par
`app_notifications.user_id` et ne modifie ni le reçu persistant ni le moteur
de réconciliation.

## Coordination inter-serveurs

Une réconciliation d'un utilisateur est engagée par la RPC PostgreSQL
`apply_gamification_reconciliation`, ajoutée par la migration
`20261013000013_gamification_reconciliation_atomicity.sql`. Le serveur conserve
le moteur de règles et prépare un plan en lecture, puis transmet à la RPC le
snapshot complet de `progression_events`, les changements attendus et la
révision `updated_at` du profil lorsqu'il doit être recalculé.

La RPC prend un verrou transactionnel PostgreSQL propre à l'utilisateur,
vérifie ces deux révisions avant toute écriture, puis applique dans une seule
transaction le journal CURRENT, le profil, la notification de niveau et le
reçu. Un snapshot obsolète renvoie explicitement `status=conflict` sans
écriture partielle ; le serveur recharge alors les faits et retente au plus
trois fois. Cette coordination fonctionne entre instances et ne repose pas
sur une `Map`, une promesse partagée ou un autre verrou mémoire.

Les rafraîchissements de profil déclenchés par les autres écritures utilisent
également `refresh_gamification_profile` : leurs totaux XP sont recalculés dans
la transaction PostgreSQL et leur `updated_at` est vérifié avant remplacement.

Le reçu de réconciliation et la notification de niveau sont idempotents : un
retry ou une réponse réseau inversée ne peut pas créer un second reçu pour la
même réconciliation. Les réconciliations d'utilisateurs différents ne
partagent pas ce verrou. Le journal `progression_events` reste la source
canonique ; les faits métier, les événements LEGACY et les règles ne sont ni
remplacés ni recalculés depuis les notifications.

## Outil de réconciliation administrative

Le plan de diff en lecture est porté par
`reconciliation/gamification-reconciliation-plan.ts` et le traitement par lots par
`reconciliation/gamification-reconcile-runner.ts`. L'interface serveur est le script
`apps/web/scripts/gamification-reconcile.mjs` :

```text
--user <id> --dry-run | --apply
--all --dry-run | --apply [--batch-size N] [--resume <checkpoint.json>]
```

Le dry-run ne fait aucune écriture. L'apply réutilise le reconciler CURRENT,
journalise l'opération technique et conserve un checkpoint local ignoré par
Git pour permettre la reprise. Le checkpoint v2 conserve, avant l'écriture
du registre, le résumé du plan et les empreintes des états avant et après.
Le curseur et l'agrégat avancent ensemble après l'audit. Si une confirmation
est perdue, la reprise vérifie l'état du registre et du profil avant de réutiliser
le delta initial. Un état divergent entraîne un refus de reprise. L'audit
réutilise son identifiant d'opération et vérifie le contenu déjà enregistré.
Les erreurs de tentative restent dans l'historique du checkpoint et sont
distinctes des erreurs de prévisualisation non résolues. Les checkpoints v1
sont refusés car leur agrégat peut déjà inclure le compte du curseur suivant.
Conserver ces fichiers pour examen avant toute nouvelle reconstruction.
Le reçu scientifique existant est conservé pendant la reprise de sa finalisation.
Le runner et le plan sont testés sans accès réseau ; aucune exécution globale
de production ne fait partie de la suite locale.

## Frontières

- les formules et règles pures de `progression/` restent indépendantes du rendu ;
- `reconciliation/` ne change jamais l'identité logique des événements, les
  règles, l'ownership, l'idempotence ou l'atomicité des écritures ;
- la persistance, les écritures d'événements et les lectures Supabase passent
  par leurs capacités dédiées ;
- l'UI consomme les contrats de progression mais ne recalcule pas les règles ;
- `GamificationSummary`, construit par `getUserProgression`, est la lecture
  utilisateur canonique des progressions et jalons. Il dérive `xpTotal` et
  les contributions depuis `progression_events`, expose les niveaux et le
  prochain palier déjà calculés, et porte explicitement l'XP de compatibilité
  qui ne relève d'aucune mécanique CURRENT. Les surfaces Gamification et
  profil ne reconstruisent pas ces valeurs localement.
- les futures récompenses communautaires ne sont pas un runtime Gamification.

## Sous-domaine referrals

Le parcours de parrainage possède sa propre capacité sous
[`referrals/`](./referrals/) :

- `referrals.ts` porte les invitations, l'identité du parrainage, les caches
  invalidés et la réconciliation des récompenses ;
- `referral-lineage-model.ts` porte les graphes, chaînes d'ancêtres, vues et classements purs ; `referral-lineage.ts` charge les profils via la RPC et conserve les exports historiques ;
- `referral-contribution-proof.ts` porte la sélection de la première preuve admissible, commune à l'attribution et à la reconstruction ;
- `referral-reconciliation.ts` porte l'idempotence et la réconciliation des
  contributions utiles ;
- `referrals-cache.ts` conserve le nom historique du lecteur serveur privé ; il ne crée pas de cache partagé des données privées.

Les tests et leurs helpers vivent avec cette capacité dans `referrals/`.
Les consommateurs importent directement le module propriétaire, sans barrel
global ni façade à l'ancien chemin. Les dépendances vers les notifications et
la progression restent celles des modules existants ; ce découpage ne modifie
ni les règles XP, ni le registre CURRENT, ni les migrations.

Une récompense future pourra partager un fait métier vérifié, mais ne doit pas
modifier les invariants de progression : XP non achetable et non dépensable,
niveau et badge sans avantage probabiliste, et aucune contribution financière
ne donnant de ticket. Un badge de mérite reste déterministe.

La spécification fonctionnelle canonique reste
[`gamification-SPEC_CANONIQUE.md`](../../../../../documentation/pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md).

## Validation

Les tests de progression restent auprès des modules concernés. Pour une
modification locale :

```text
npm run test -w apps/web -- src/lib/gamification/progression src/lib/gamification/reconciliation
npm run typecheck -w apps/web
npm run lint -w apps/web
```
