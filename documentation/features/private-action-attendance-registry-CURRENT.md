# Registre privé de présence des actions — CURRENT

## Propriétaire et surfaces

Le registre nominatif partagé est rendu en préparation, dans la feuille
d’appel Jour J et dans le bilan d’action. Ces trois phases lisent et modifient
les mêmes entrées via le même `actionId` et la même API ; aucune copie n’est
stockée dans `preparationData`. Avant la première sauvegarde, l’interface
indique que la liste sera accessible après l’enregistrement sans créer
l’action. La reprise utilise l’identifiant de l’action déjà persistée. Le
registre reste privé et distinct des inscriptions et de la
participation finale. Les entrées actives et leurs compteurs sont la source
des totaux du registre ; la recherche de lignes ne filtre que l’affichage.
L’écart du bilan compare l’effectif déclaré au nombre de présences identifiées
sur toutes les entrées actives.

## Équipes facultatives

Le créateur de l’action et ses coorganisateurs vérifiés peuvent gérer la
préparation privée depuis les trois phases du même registre : modifier les
participants prévisionnels, les structures, les équipes et les coorganisateurs.
Le créateur n’est pas ajouté aux organisateurs, aux participants ni aux équipes.
Le droit de préparation ne donne pas les capacités de pointage, de modération,
de validation administrative ou d’attestation; le pointage et l’affectation des
rôles opérationnels restent réservés aux gestionnaires autorisés de l’action.
Les coorganisateurs vérifiés sont ajoutés ou retirés individuellement dans une
transaction qui vérifie de nouveau le créateur, la relation actuelle et le rôle
global sous verrou d’action, conserve les autres affectations et écrit un audit
idempotent. Les responsabilités prévisionnelles sans compte restent sans droit
informatique. La révocation d’un coorganisateur ne retire pas une délégation
indépendante d’éditeur du formulaire.

Les équipes peuvent être gérées pour l’action depuis le même registre : créer, renommer, retirer une équipe, affecter ou
déplacer une entrée et la remettre « Sans équipe ». Une entrée stable appartient
à zéro ou une équipe. Les équipes sans membre restent présentes et aucun
participant n’est supprimé lorsque l’équipe est retirée.

Chaque chef est une entrée active membre de son équipe, avec ou sans compte ;
zéro, un ou plusieurs chefs peuvent coexister dans la même équipe. Leur état
canonique est `action_attendance_team_members.is_leader`. Le déplacement retire
uniquement la désignation portée par le membership supprimé ; les autres chefs
restent en place. `leader_entry_id` est conservé comme champ historique de
compatibilité et ne pilote plus les nouvelles mutations ni les projections.
« À désigner » et « Sans équipe » sont des états de préparation, sans règle de taille, verrouillage,
classement ou vocabulaire compétitif SPOGOMI.

Le retrait d’une autre entrée détache uniquement cette entrée : le chef, les
autres membres, la révision d’équipe et l’audit avant/après restent cohérents.

Une identité Clerk liée retirée reste une entrée supprimée logiquement. La
synchronisation d’une inscription confirmée ne la réactive pas. Seul un geste
explicite d’organisateur autorisé peut la réactiver ; il conserve son
identifiant stable et son historique d’audit, incrémente
la révision et écrit un nouvel audit avant/après. Une entrée déjà active reste
en conflit et n’est jamais réactivée implicitement.

Les noms sont normalisés et uniques par action. L’affectation, l’ajout ou le
retrait d’un chef et les modifications d’équipe utilisent des RPC serveur atomiques, des
révisions optimistes, l’idempotence par requête et un audit avant/après. Les
références sont limitées à la même action ; RLS et grants empêchent l’accès
direct au navigateur. Les nombres attendues/présentes/absentes/à confirmer d’une
équipe dérivent de ses membres actifs et ne modifient pas les compteurs globaux.
Les équipes n’ajoutent aucun droit, participation finale, classement ni XP.
Le menu de responsabilités expose uniquement chef d’équipe, coorganisateur,
déchets ménagers, recyclables, verre, mégots, matériel et pesée. Les rôles
opérationnels sont cumulables et leurs badges sont affichés près du nom. Le
coorganisateur d’un compte vérifié provient de `action_organizers`; un rôle
prévisionnel sans compte n’accorde aucun droit. Le briefing Jour J ne projette
plus de référent d’accueil.

## Structures et effectifs prévisionnels

Le formulaire demande un effectif prévisionnel global et un nombre d’équipes.
Les anciens effectifs par structure restent lisibles dans les données historiques.
Les équipes peuvent mélanger les participants et portent, si nécessaire, leur
propre rattachement opérationnel dans `planning_structure_key`. Une structure
contributive unique est attribuée automatiquement. Avec plusieurs structures,
chaque équipe peut être attribuée ou rester non attribuée. Une redistribution
conserve les rattachements encore compatibles. Aucun rattachement d’équipe ne
détermine la répartition environnementale.

La sélection explicite des structures contributives est conservée dans
`organizationalRelations.collectionContributorKeys`. Les partenaires issus de
l’annuaire peuvent contribuer sans espace organisationnel. Les partenaires de
soutien seuls restent à 0 %. Chaque identité contributive canonique
(`private.action_collection_canonical_identity`) ne reçoit au plus qu’une seule
quote-part exacte de 1/N des résultats admissibles, indépendamment des rôles
d’organisateur, coorganisateur et partenaire. Les structures sans espace
organisationnel et les homonymes sans identifiant canonique restent distincts
et ne sont jamais fusionnés sur le seul nom. Le formulaire résout les identifiants d’organisateurs par les liens explicites
des entrées acceptées de l’annuaire. Une erreur de lecture suspend l’affichage
des parts et leur modification. Les clés déclarées restent disponibles avant
application de la sélection historique, puis les parts sont dédupliquées par
identité. Les homonymes ne sont jamais rapprochés par leur nom. La validation
transactionnelle et la projection SQL utilisent les identités canoniques des
migrations 00026 et 00029. La projection SQL fournit les structures et leurs
`organizationId` ; le calcul des quantités et des restes appartient à TypeScript.
La convergence effective dépend du replay SQL et de l’application distante
vérifiée de la migration 00029.
Les pourcentages affichés sont arrondis
pour la lecture. Les changements après publication passent par
`set_action_collection_contributors`, avec contrôle des droits, comparaison de
l’état attendu et audit versionné. Une identité contributive publiée ne peut
être modifiée directement dans le formulaire.

L’éditeur ordinaire ne lie aucun compte et ne choisit aucune structure
individuelle. La réclamation après l’action passe par le parcours de validation
existant. Une fois la participation confirmée, son titulaire choisit sa
structure ou « Participant indépendant ». Le choix privé est versionné et ne
crée aucun droit, mandat ou adhésion. Les liens historiques et les corrections
administratives autorisées restent conservés.

Les emplacements historiques sont synchronisés par action, structure et ordinal
et restent privés.
Après sauvegarde, le registre privé crée des emplacements prévisionnels
inconnus, stables par action, structure et ordinal. Ils n’ont aucun compte lié
et ne créent ni inscription confirmée, ni présence, ni participation finale.
Une réduction d’effectif ne retire que les emplacements encore vierges; une
entrée renommée, liée, pointée ou déplacée est conservée. Une entrée dont la
catégorie a été explicitement choisie (`demographic_category_source =
'organizer'`) reste également active après une baisse d’effectif ou le retrait
de sa structure. Elle demeure un emplacement prévisionnel tant qu’elle n’est
pas pointée; une catégorie ne prouve jamais une présence. Une hausse ultérieure
réutilise l’identifiant stable des autres emplacements retirés.
L’affectation à une structure et les mutations d’équipes vérifient l’autorisation côté serveur,
révision, portée de l’action, idempotence et audit. Une équipe peut mélanger
plusieurs structures; la structure et l’équipe restent deux relations
distinctes. Lorsqu’une personne est déplacée vers un ordinal prévisionnel,
elle en reprend atomiquement l’ordinal; l’emplacement historique consommé est
conservé comme tombstone sans ordinal afin que les synchronisations répétées ne
puissent pas le réactiver.

## Catégories démographiques

La catégorie individuelle est portée par la même entrée stable du registre.
Une entrée reçoit côté serveur `child` lorsque le type d’organisateur principal
est `school`, et `adult` dans tous les autres cas. La règle couvre toutes les
origines, dont les actions spontanées. La provenance reste
`forecast_default` : un défaut prévisionnel ne compte pas comme une catégorie
confirmée ni comme une présence. Un changement du type principal recalcule
uniquement les emplacements prévisionnels encore modifiables dont la source
reste `forecast_default`. Une catégorie explicite pour l’action et une
participation historique ne sont pas requalifiées.

Le compte possède une catégorie facultative et exclusive (`child`, `adult`,
`retired` ou absente) dans `private_profile_demographic_preferences`, source
privée canonique commune au web et au mobile via
`/api/users/profile/demographic-category`. Cette valeur n’est pas déduite de
`AgeBand`, d’un rôle, d’un nom ou d’une structure. Elle n’est partagée dans
une action qu’avec l’autorisation active du titulaire pour cette action,
conservée séparément dans `action_attendance_demographic_share_consents`.
L’organisateur ne peut pas donner ce consentement à la place du bénévole.

L’ajout ou la liaison atomique applique la priorité suivante : catégorie
explicitement passée pour l’action (`organizer`), catégorie du compte avec
consentement actif (`account_preference`), puis défaut calculé depuis le type
principal (`forecast_default`). Une correction organisateur ne modifie pas le
paramètre du compte. Après révocation, l’API du registre masque la catégorie
personnelle copiée dans une entrée et la rend non exploitable par l’interface.
Les déclarations d’inclusion (handicap, insertion professionnelle, insertion
sociale) restent trois données distinctes, cumulables et désactivées selon le
contrat légal; elles ne sont ni collectées ni partagées par cette catégorie.
Les compteurs de catégories attribuées dérivent des catégories explicitement
choisies sur les entrées actives. Les compteurs de présence par catégorie ne
comptent que les entrées explicitement catégorisées et pointées présentes. Les
emplacements prévisionnels par défaut, les inscriptions seules et les présences
inconnues ou absentes ne sont pas assimilés à des données démographiques
observées. Les anciennes compositions action restent inchangées; les nouvelles
catégories ne créent pas une seconde saisie de totaux ni une participation
finale.

La synchronisation des effectifs ignore désormais les entrées de source
`organizer` dans les suppressions automatiques, tant pour une réduction
d’effectif que pour le retrait d’une structure coorganisatrice. La migration
forward-only `20261204000001_action_attendance_protect_explicit_categories.sql`
remplace uniquement les deux fonctions de synchronisation existantes.
`20261204000004_action_attendance_demographic_resolution.sql` ajoute le stockage
privé des préférences et autorisations, les défauts côté serveur et la
résolution atomique pour les ajouts et liaisons. L’ajout par composition
d’équipe applique la même priorité de catégorie explicite, préférence consentie,
puis défaut prévisionnel. La migration forward-only
`20261210000002_action_attendance_forecast_ordinal_reconciliation.sql` conserve
l’occupation des ordinaux consommés lors d’un déplacement de structure et
reconcilie cette résolution démographique avec les mutations de composition.

La couverture PostgreSQL comportementale est dans
`apps/web/supabase/tests/action-attendance-demographic-categories.pgtap.sql` :
attribution individuelle et groupée, catégories historiques inconnues,
conflits de révision et rollback complet, idempotence, isolation par action,
droits serveur, réconciliation baisse/hausse, retrait de structure, rétention
des audits et distinction entre emplacements prévisionnels, catégories
explicites et présence observée. Le typecheck couvre aussi les gardes de
validation du batch API; les tests ciblés de route vérifient le rejet des
tableaux manquants.

La mise à jour individuelle conserve la révision optimiste et l’audit du
registre. L’attribution groupée utilise une seule transaction, vérifie toutes
les révisions avant écriture et rejette la totalité du lot en cas de conflit.
Les réponses restent limitées à l’API privée sans cache et les projections
publiques n’utilisent pas ces données.

## Identités et liaison

L’organisateur peut saisir librement une identité sous un seul libellé
distinctif. La recherche Clerk facultative utilise ce même champ. La saisie
libre ne crée aucun compte et n’associe aucun identifiant. La sélection explicite
d’un résultat peut créer une entrée liée ; une entrée libre propose aussi
l’opération explicite de liaison. La liaison conserve le libellé, le statut,
l’observation de présence et l’historique de l’entrée. Une identité Clerk déjà
liée à la même action est refusée en conflit ; aucune fusion automatique n’est
effectuée. Les homonymes restent des entrées indépendantes.

## Pointage et accès

La capacité de pointer dépend de l’heure de début planifiée de l’action
(`event_start_at`). Aucun début réel observé n’est requis ni créé par le
registre. Le pointage reste une observation explicite de l’organisateur ; une
entrée inconnue, une inscription confirmée ou un compte associé ne prouvent
pas à eux seuls une présence.

La demande privée « J’ai participé » utilise le RPC serveur
`request_action_attendance_claim`, réservé à `service_role`. Il verrouille
l’action, l’entrée présente et la clé action/compte ; un même compte retrouve
sa demande `pending` au retry, et une entrée ne peut être réclamée par un autre
compte. La confirmation reste une décision séparée qui lie le compte à cette
entrée sans changer l’observation de présence.

L’API conserve ses contrôles AuthN/AuthZ côté serveur, les révisions
optimistes, l’idempotence par requête, l’audit avant/après et le conflit HTTP
409. Le registre ne crée pas de participation finale ni d’XP.

## Minimisation, confidentialité et effacement

Le seul champ d’identité accepte un libellé minimal. L’interface invite à ne
pas saisir de données médicales, de coordonnées ou d’informations inutiles,
en particulier pour les mineurs ; aucun âge, date de naissance ou découpage
nom/prénom n’est demandé. La finalité est l’organisation et le pointage de
l’action.

Les identités, les équipes, leurs membres, leurs chefs et les audits nominatifs
sont privés. La lecture passe par l’API organisateur et le client serveur ; les
réponses sont `private, no-store`. Les rôles navigateur n’ont aucun accès SQL
direct. Les projections publiques, exports et briefings ne consomment pas les
tables du registre. Les erreurs d’API journalisent un message générique et le
job de maintenance n’émet que des statuts et compteurs agrégés.

« Retirer de la liste » est une suppression logique auditée : l’entrée quitte
la liste active et sa composition d’équipe est détachée, mais ses données
restent dans l’audit privé jusqu’à l’échéance de purge. Ce geste n’est pas un
effacement définitif et ne modifie jamais les participations finales. La
purge physique des entrées actives ou retirées, des audits avant/après, des
équipes, compositions et audits d’équipe devient éligible 90 jours après la
fin de l’action. Pour une action historique sans fin horodatée, le calcul
utilise la fin du jour local de `action_date` dans le fuseau de l’action, ce
qui évite une purge anticipée. Les suppressions des quatre familles de données
sont atomiques par lot et rejouables ; le dry-run expose les actions candidates
et des nombres, sans identité ni composition. Le job quotidien existant
`action-retention` réalise le dry-run puis la purge avec revalidation ; aucun
cron parallèle n’est ajouté. La synchronisation des inscriptions confirmées
respecte aussi cette échéance et ne peut pas recréer une identité opérationnelle
déjà purgée. Les écritures d’entrées, d’équipes, de compositions et d’audits
sont aussi refusées à la frontière PostgreSQL une fois l’échéance atteinte ;
les retries idempotents déjà audités restent lisibles sans écriture de ligne.
La purge physique n’est pas bloquée par ces garde-fous. Ses journaux restent
agrégés.

La demande de rectification ou d’effacement passe par le canal RGPD documenté
dans la politique de confidentialité. Elle est instruite selon les droits des
tiers et les obligations de conservation applicables. Actions, inscriptions,
participations finales, instantanés statistiques collectifs et preuves
juridiques conservés dans leurs contrats indépendants ne sont ni supprimés ni
recalculés par cette purge. Les durées des sauvegardes et des fournisseurs
externes ne sont pas établies par ce mécanisme.

## Délégation de l’édition du formulaire et gestion unifiée

`action_form_editors` est une relation limitée à une action, indépendante de
`action_organizers` et des rôles Clerk. Le créateur, tout coorganisateur actuel
ou `ACTIVE_ROLE=admin|max` peut accorder ou retirer ce privilège après
vérification côté serveur du compte Clerk cible. Une RPC réservée au serveur
verrouille l’action et enregistre l’octroi ou le retrait avec une clé
d’idempotence et un audit avant/après dans la même transaction. Les rôles
navigateur n’accèdent ni à la table ni à la RPC.

`canEditActionForm` permet au créateur, aux organisateurs, aux rôles actifs
admin/max et aux comptes explicitement délégués de lire, reprendre, modifier et
soumettre le formulaire pré/post-action existant. Un délégataire ne devient pas
gestionnaire de l’action : l’API du formulaire retire les relations protégées
inchangées des sauvegardes ordinaires et refuse leurs modifications. Le
pointage, les équipes, les missions, l’organisation, les attestations, la
modération, la correction d’un impact validé et la gestion des délégations
conservent leurs gardes dédiées. Chaque mutation du formulaire relit les
délégations ; une révocation s’applique dès la requête suivante.
Le créateur seul n'obtient pas la gestion opérationnelle via `canManageAction`.
Les nouvelles actions n'attribuent aucun organisateur individuel principal ;
les anciennes relations `is_primary` restent disponibles tant qu'elles sont
actives et ne bloquent pas une révocation ordinaire. Une édition ne crée jamais
de nouvelle relation principale ; un participant peut devenir coorganisateur
sans quitter son équipe.

Le même panneau de liste d’appel est utilisé en préparation, Jour J et Bilan.
Il regroupe les personnes et présences observées, les équipes et leurs
identifiants stables de chefs, les missions terrain, l’organisation actuelle,
les privilèges de formulaire et, au bilan, les attestations. L’API projette les
états d’inscription existants avec les entrées de présence ; elle ne crée pas
d’entrée d’appel pour une inscription sans liaison existante. Les identités
libres et les homonymes restent indépendants. La participation finale confirmée
garde sa source et son parcours distincts. Les anciennes affectations de rôles
`organizer_primary` et `coorganizer` et leurs attestations restent lisibles,
mais ces valeurs ne sont plus proposées comme missions opérationnelles.

Les responsabilités opérationnelles ont pour owner l’affectation à l’entrée du
registre, y compris après association ultérieure d’un compte. Leur remplacement
ne révoque que les rôles opérationnels sélectionnés. Les chefs restent portés
par les membres de l’équipe, les coorganisateurs authentifiés par
`action_organizers`, et les coorganisateurs anonymes par les seules affectations
prévisionnelles. L’ancienne écriture par compte est retirée ; les anciennes
affectations et attestations restent conservées pour les lecteurs historiques.
