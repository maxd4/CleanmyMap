# Mobile Strava-like : chantier de développement intégral

Les tranches A-H ont été intégrées progressivement aux owners natifs. Les
artefacts consommés sont retirés du manifeste. Les validations ciblées locales
passent ; les preuves de rendu sur appareils Android/iOS et la preuve
PostgreSQL/RLS dédiée à F/H restent `NOT_RUN`.

Statut : tranches A-H reçues en `DEVELOPMENT`, avec limites de validation native et de preuve DB précisées ci-dessous. Base historique 95166fb7c2864ccf1b8fd56dd677731aa530ce1d. Cette réception ne constitue pas une preuve de production.

## Architecture et réception progressive

Un produit, deux runtimes. Expo possède navigation, UI et lifecycle natifs. Clerk est l'identité canonique, les services Actions/GPS/Compte/Chat/Gamification/Reports du Web restent les owners métier ; Supabase et RLS restent les frontières de persistance. Aucun second calculateur, système de récompenses, table d'activité ou stockage de messages. A/B ont établi les cinq destinations Accueil / Carte / Agir / Réseau / Compte et consomment les projections publiques existantes. Les validations de test renderer ne prouvent pas le rendu sur Android/iOS.

## Tranche A : reçue en DEVELOPMENT

- Carte : projection publique GET /api/actions/map, zone explicitement recherchée, 80 résultats maximum, point de référence typé, détail local et liste accessible, filtre de présentation, erreurs, annulation et réponses obsolètes, avertissements partiels/tronqués. Pas de permission de géolocalisation, aucune lecture de missions/gps_points, pas de jeton dans cette requête publique. Le pont Web et le suivi GPS restent disponibles. La carte ne représente ni toute la géométrie ni l'état actuel de propreté. La recherche traversant l'antiméridien est refusée explicitement : le serveur ne supporte pas une telle zone.
- Historique : remplacement des trois cartes tronquées de Compte par une chronologie filtrable sur la projection privée déjà chargée, sans seconde requête, sans fusion mission/participation/organisation ni agrégat d'impact. Les mesures finales restent les valeurs serveur ; zéro explicite préservé. Les listes renvoyées par l'API restent bornées et ne sont pas présentées comme exhaustives. L'invitation, les préférences et les Légendes territoriales restent intactes.
- Le registre des capacités futures retire uniquement les deux entrées remplacées. Les tests du shell et de l'écran cartographique sont adaptés. Les artefacts A consommés ont été retirés du manifeste.

Décisions : EXTEND_EXISTING pour shell, compte et registre ; CREATE_MODULE pour projection cartographique, transport, lifecycle de lecture et présentation, et timeline de compte. Pas d'activation de nouveau domaine backend.

Réception A : tests ciblés de contrats, transport, shell, historique et rendu de composant cartographique passés. La fixture de shell seule ne prouve pas l'affichage natif. Android/iOS sur appareil restent `NOT_RUN`; les protections GPS et le pont Web sont conservés.

## Programme restant, non implémenté par cette tranche

| Lot | Owner et contrat à prolonger | Condition de réception |
|---|---|---|
| B GPS et bilan | features/tracking, missions, reconcile et Actions Harvest | preuves appareil, reprise offline, distance serveur, lien bilan distinct ; pause/reprise exige un contrat de temps explicite |
| D Actions | features/actions, formalities, day, review, signalements | formulaires et suivi existants consolidés ; édition cartographique et collecte selon contrats Web, pas de mutation locale fictive |
| E Réseau | annuaire et Chat canoniques, scopes communauté/action/DM | identité et ACL, pagination, retrait et changement de compte prouvés ; réception du chantier messagerie-ui avant extension de ses contrats |
| F Notifications | préférences existantes et owner serveur de notifications | boîte et lectures autorisées, push seulement après consentement, token lifecycle et preuve Android/iOS |
| G Profil et progression | projection Compte, Légendes, gamification | historique paginé, graphiques serveur, confidentialité, aucune récompense locale ; dépendances du moteur reçues avant expansion |
| H Itinéraires et partage | géométrie Actions, rapports et liens révoquables | distinction prévu/observé, partage autorisé et absence de fuite ; pas de moteur de routage bis |
| I Navigation finale | mobile-shell-contract et composants natifs | cinq destinations au maximum, retour et état conservés, pas de destinations vides, accessibilité |
| J Release | Expo/EAS, Android/iOS, TESTING | validation terrain, background headless, permissions, builds signés, sécurité, distribution autorisée |

Ces lots sont des limites et critères de réception, pas des implémentations ni des prompts demandant à Codex de concevoir l'ensemble. Les futures contributions doivent produire de vrais candidats avant transmission. STOP globale : les 22 guides sont réconciliés avec des fonctionnalités effectives ou une exclusion produit explicite ; flux de bout en bout, permissions, reprise, appareil physique et distribution prouvés. Les métriques et maquettes de novembre ne sont pas des données runtime.

## Preuves de préparation historique

À la préparation historique, seuls des contrôles statiques et d'empreintes avaient été exécutés ; les tests fournis étaient alors `NOT_RUN`. Cette preuve historique ne décrit pas la réception A/B ci-dessus. Aucun build natif ni rendu sur appareil n'a été exécuté dans la réception actuelle ; aucun statut `RELEASE_READY`.

## Tranche B : reçue en DEVELOPMENT

Les candidats ajoutent les deux destinations réellement alimentées, Accueil et Réseau, et portent le shell à cinq entrées ordonnées Accueil / Carte / Agir / Réseau / Compte. Le libellé Compte est conservé tant que la refonte complète du profil ne le remplace pas ; l'identifiant et les préférences de navigation historiques restent valides. L'entrée initiale Agir et le retour matériel existant restent inchangés.

Accueil consomme GET /api/actions en lecture publique stricte, sur deux sélections bornées (futures publiées, achevées approuvées). Aucun feed social, nombre de réactions, présence, image ni métrique non qualifiée n'est simulé. Le détail interne recharge GET /api/actions/:id/public et vérifie l'identité et la visibilité de la référence ; il présente le retour d'expérience publié, partage uniquement un lien canonique via le système natif, ouvre la bonne page Web ou le parcours Agir existant. La sélection publique ne prétend pas être un inventaire complet. Les actions de sources externes restent consultables sur le pont cartographique. L'ouverture native Agir n'est pas encore ciblée sur l'identifiant : le bouton la décrit comme accès aux inscriptions, pas comme inscription automatique.

Réseau expose les partenaires réellement publiés via /api/partners/published-directory (sous-ensemble explicite de l'annuaire) et les événements publics via /api/community/events. Le curseur serveur est transmis sans modification ; doublons, curseurs bloqués, réponse invalide et résultats obsolètes sont refusés. Les profils privés, liens non vérifiés, adhésions, RSVP et discussions ne sont pas inventés. Les ponts Web demeurent accessibles.

Transport partagé public sans token ni cookie, cycle de lecture annulable, projections étroites. Tests ciblés des DTO, visibilité, pagination, transport, navigation et historique passés. Les artefacts B consommés ont été retirés du manifeste ; les corrections appliquées ont été adaptées aux owners actuels.

Limites de B : test renderer ciblé seulement, sans rendu sur appareils Android/iOS. Pas de feed personnalisé, réactions, abonnements, bilan/itinéraire complet, notification ou messagerie native. La progression et la publication Web restent owners. Ne pas transformer les ponts en capacités natives annoncées.

Réception A/B actuelle : les contrats de liste, de visibilité, de transport, de curseur et de shell ont des tests ciblés ; le rendu du composant carte est couvert par test renderer. Le détail et le partage canonique sont vérifiés par le contrat et l'owner UI, mais le refus natif de feuille de partage et l'affichage Android/iOS restent non prouvés. Les owners documentaires actifs ont été mis à jour ; les entrées PLAN restantes demeurent identifiées.

## Tranche C : notifications et séparation des sessions — reçue en DEVELOPMENT

La boîte native est accessible depuis Activité. Le contrat reste `apps/web/src/lib/notifications/client.ts`, avec migration canonique `20261018000005_harden_user_data_rls_boundaries.sql` et propriétaire pgTAP `user-data-boundaries.pgtap.sql`. Aucun endpoint, `service_role`, migration ou push n'a été ajouté. La lecture demande au plus 21 lignes (20 visibles et une anticipation), avec ordre stable, filtre propriétaire, curseur strict et projection sans payload. L'accusé de lecture exige la ligne confirmée par le serveur et ne déclenche aucune décision métier. Les notifications ne permettent pas d'ouvrir des URL arbitraires. Le shell est remonté au changement de `userId` Clerk ; la boîte et les réponses asynchrones sont owner-scoped et les réponses obsolètes sont écartées.

Preuves locales requalifiées : `notification-inbox-contract.test.ts`, `mobile-notification-service.test.ts`, `notification-inbox-runtime.test.tsx`, `notification-inbox-screen-runtime.test.tsx` et `account-screen-runtime.test.tsx` passent dans le lot ciblé décrit ci-dessous. Elles couvrent pagination, accusé serveur, refus de compte étranger, démontage/changement d'identité et cycle écran. La preuve PostgreSQL/RLS éphémère complémentaire est `INTEGRATION_PROOF` : le run `52396445201` a exécuté `notifications-decision-boundary.pgtap.sql` (74/74 assertions) et `user-data-boundaries.pgtap.sql` (61/61), après application des migrations canoniques et du seed. Cette preuve couvre les politiques et comportements SQL exercés par ces suites ; elle ne prouve pas une session Clerk réelle sur appareil. Les push restent hors périmètre et suspendus.

## Tranche D : géométrie publique et tracé GPS privé — reçue en DEVELOPMENT

La fiche publique lit uniquement `PublicActionReference.route`. Le décodeur conserve les points, les segments distincts et les anneaux intérieurs, garde une ligne comme une ligne, et refuse les formats, coordonnées, tailles et étendues non supportés. Le contrôle d'antiméridien est appliqué au décodage public ; un résultat rejeté est signalé indisponible et n'est pas envoyé au composant carte. Le composant refuse aussi de dessiner directement une géométrie d'étendue non supportée.

Le tracé d'une mission terminée n'est chargé qu'à la demande avec `getMission` et `getMissionTrack`. L'identifiant, le propriétaire et l'état terminé sont revérifiés après la lecture de mission ; l'identité est aussi vérifiée après la lecture des points. Les points doivent appartenir à la mission demandée. La projection est potentiellement partielle, sans recalcul ni écriture de métrique. Aucun GPS n'est activé, aucun tracé privé n'est partagé, et aucune permission n'est ajoutée. Les tests ciblés couvrent route publique, ligne/multiligne/polygone avec trous, géométrie refusée, rendu de carte, identité changée après lecture, refus d'un tiers, lecture à la demande et réponse obsolète du panneau. La suite PostgreSQL/RLS `gps-point-lifecycle-boundary.pgtap.sql` a passé ses 20/20 assertions dans le même run SQL éphémère `52396445201`. Le rendu Android/iOS réel et une session Clerk réelle sur appareil restent non prouvés. Le bilan de collecte éditable, l'import GPX et le moteur de préparation des itinéraires ne sont pas inclus.

## Réception tranche E : organisateur et retour d’expérience — reçue en DEVELOPMENT

Le runtime Actions expose le retour d’expérience depuis le détail d’une action achevée, uniquement aux organisateurs autorisés. La route canonique accepte les sessions Web et le Bearer natif via `requireActionRequestAccess`, puis réutilise les RPC privés existants. Brouillon et publication restent distincts. Modifier un retour déjà publié demande une confirmation explicite et met à jour la version publique. Le client transmet la révision lue et rejette une révision déjà dépassée avant l’écriture; la comparaison applicative précède un RPC verrouillé, sans prétendre fournir un CAS atomique du brouillon. Une réponse tardive ne remplace pas l’écran courant. Les refus d’inscription requièrent un motif; l’état et l’accusé viennent du serveur. Aucun nouveau calcul de progression ou d’XP n’est ajouté.

## Deuxième passe / tranche F : messagerie textuelle native — reçue en DEVELOPMENT

Les routes GET/POST Chat et inbox acceptent le JWT Clerk natif vérifié et utilisent ce même token pour le client Supabase RLS ; la branche cookie Web reste inchangée. Autorisations, vérification des destinataires, limites, résolution de discussion, RPC et fanout restent canoniques. Le mobile expose les six salons communautaires explicites, les DM existants et les discussions d'action autorisées. Il conserve les curseurs serveur, vérifie le propriétaire après transport, attend l'accusé d'envoi ou de lecture et efface l'affichage privé ainsi que le brouillon sur erreur jusqu'à relecture. Le POST n'a pas d'idempotence générique : un accusé ambigu n'est pas rejoué automatiquement. Réseau et détail d'action ont une entrée native. Médias, sondages, nouveaux contacts et fils spécialisés restent sur le Web. Tests ciblés simulés : contrat/session et routes de lecture/écriture (85 tests web) ; les suites mobile ciblées (43 tests) couvrent contrat, navigation/changement de compte, progression, Account, actions et erreurs privées Chat. Aucune preuve PostgreSQL/RLS dédiée ni session Android/iOS réelle n'est revendiquée.

## Réception tranche G : bilan quantitatif natif — reçu en DEVELOPMENT

Le panneau mobile édite via `/api/actions/:actionId` le contrat Actions canonique reçu : `collectionDeclaration` version 1, mode simple ou détaillé, masse totale, méthode et données finales des participants. Une masse inconnue n'est jamais convertie en zéro; le serveur vérifie les limites, la cohérence de ventilation, la provenance et `finalizationEligible`. Le client envoie la révision lue; la route rejette une révision dépassée avant la préparation, et la persistance garde son CAS `updated_at`. Mégots, photos et géométrie restent sous leurs propriétaires existants et ne sont pas inclus dans le PATCH. L'accusé est suivi d'une relecture de phase, mesure et déclaration. Aucun calcul scientifique, import ou stockage hors ligne n'est ajouté.

## Réception tranche H : participation exacte et progression Compte native — reçue en DEVELOPMENT

Depuis la fiche, le panneau charge la projection privée de l'action exacte par `/api/mobile/actions/:actionId`, reprend `requestFutureAction`, `cancelFutureAction` et `claimPastAction`, vérifie l'intention permise pour cette action avant écriture et exige un accusé recevable avant rafraîchissement. Les RPC et états existants restent propriétaires des décisions finales. L'ouverture du pont Web ne vaut jamais inscription. Le Compte lit `loadUserProgressionStats`, distingue masse pesée, estimation visuelle et méthodes non classées, et projette le taux de validation, la couverture et jusqu'à 30 missions GPS terminées datées UTC. Le client n'ajoute aucun calcul XP ou d'impact. Aucun parcours n'écrit de progression réelle.

## Réception intégrée ciblée des contrats (2 décembre 2026)

Les contrats notifications, géométrie et participation reçus précédemment sont consommés par les flux runtime existants. Pour C/D, dix suites Vitest ciblées passaient alors dans cette réception (42 tests), avec `mobile:typecheck`, `mobile:security` (31 tests) et `mobile:lint`. Aucun moteur métier, endpoint, migration, permission ou système de push n'a été ajouté. La couverture V8 reste informative.

Les chiffres historiques de la réception précédente ne sont pas réutilisés comme preuve du candidat courant. Les validations de F/H sont des suites locales ciblées; elles ne prouvent pas l'acceptation sur appareil ni une preuve PostgreSQL/RLS dédiée. La preuve C/D déjà consignée reste propre à ces contrats. Le manifeste conserve 3 artefacts candidats non consommés (README, règles mobile et finalisation GPS); les 16 artefacts F/H consommés ont été supprimés.
