# Mobile Strava-like : chantier de développement intégral

Les tranches consolidées A/B ont été intégrées aux owners natifs : découverte
publique, détail, Réseau, historique borné et shell à cinq destinations. Les
artefacts A/B consommés sont retirés du manifeste. Les validations ciblées
locales passent ; les preuves de rendu sur appareils Android/iOS restent
`NOT_RUN`. Les tranches C-H demeurent candidates et ne sont pas activées par
cette réception.

Statut : programme mixte : A/B reçues en `DEVELOPMENT` avec limite de rendu natif ; C-H restent `CANDIDATE / PLAN`. Base historique 95166fb7c2864ccf1b8fd56dd677731aa530ce1d. Cette réception ne constitue pas une preuve de production.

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

Preuves locales requalifiées : `notification-inbox-contract.test.ts`, `mobile-notification-service.test.ts`, `notification-inbox-runtime.test.tsx`, `notification-inbox-screen-runtime.test.tsx` et `account-screen-runtime.test.tsx` passent dans le lot ciblé décrit ci-dessous. Elles couvrent pagination, accusé serveur, refus de compte étranger, démontage/changement d'identité et cycle écran. Elles ne prouvent pas l'exécution PostgreSQL/RLS distante ni une session Clerk réelle sur appareil. Les push restent hors périmètre et suspendus.

## Tranche D : géométrie publique et tracé GPS privé — reçue en DEVELOPMENT

La fiche publique lit uniquement `PublicActionReference.route`. Le décodeur conserve les points, les segments distincts et les anneaux intérieurs, garde une ligne comme une ligne, et refuse les formats, coordonnées, tailles et étendues non supportés. Le contrôle d'antiméridien est appliqué au décodage public ; un résultat rejeté est signalé indisponible et n'est pas envoyé au composant carte. Le composant refuse aussi de dessiner directement une géométrie d'étendue non supportée.

Le tracé d'une mission terminée n'est chargé qu'à la demande avec `getMission` et `getMissionTrack`. L'identifiant, le propriétaire et l'état terminé sont revérifiés après la lecture de mission ; l'identité est aussi vérifiée après la lecture des points. Les points doivent appartenir à la mission demandée. La projection est potentiellement partielle, sans recalcul ni écriture de métrique. Aucun GPS n'est activé, aucun tracé privé n'est partagé, et aucune permission n'est ajoutée. Les tests ciblés couvrent route publique, ligne/multiligne/polygone avec trous, géométrie refusée, rendu de carte, identité changée après lecture, refus d'un tiers, lecture à la demande et réponse obsolète du panneau. Le rendu Android/iOS réel et la sémantique RLS exécutée restent non prouvés. Le bilan de collecte éditable, l'import GPX et le moteur de préparation des itinéraires ne sont pas inclus.

## Deuxième passe / tranche E : organisateur et retour d’expérience

Candidats complets : retour d’expérience privé (lecture, modification, sauvegarde, publication) depuis les actions organisées achevées de Compte ; même endpoint et RPC que Web, frontière `requireActionRequestAccess` pour accepter le Bearer natif vérifié sans modifier les permissions relationnelles existantes. Le client distingue publication, brouillon et collecte ; édition d'un texte déjà publié explicitement confirmée. Détection préalable d'une révision concurrente, mais pas de garantie CAS atomique : le RPC actuel remplace le brouillon entier sans précondition de révision. Les textes non enregistrés sont conservés après erreur tant que le panneau reste monté ; pas de stockage hors ligne promis. Le parcours de revue existant permet maintenant refus motivé et acceptation, confirme les états serveur, réactualise les demandes et inscriptions confirmées, verrouille les mutations concurrentes locales et écarte les lectures obsolètes. Les listes restent bornées à 50. Les tests de route et services sont candidats ; les tests runtime des parcours et la preuve Clerk réelle/RLS restent NOT_RUN. Le bilan scientifique chiffré, la messagerie et le reste du programme ne sont pas assimilés à ces capacités.

## Deuxième passe / tranche F : messagerie textuelle native

Le code candidat adapte les routes Web chat GET/POST et inbox au JWT de session Clerk natif vérifié par la frontière existante, et construit le client Supabase RLS avec ce même JWT ; la branche cookie historique reste intacte. Les fonctions canoniques d'autorisation, de vérification de destinataire, de quota, de résolution de discussion et d'envoi/fanout sont conservées. Le périmètre textuel mobile comprend six salons communautaires explicites (jamais le salon SPOGOMI historique), les conversations DM existantes et les discussions d'action autorisées. Le client projette uniquement le contenu textuel et l'état de lecture ; les médias, sondages, nouveaux contacts, espaces SPOGOMI et fils spécialisés gardent leur pont Web. Réseau et fiche d'action raccordent les écrans ; la pagination conserve le curseur serveur, les réponses d'une autre session sont refusées, l'envoi exige un accusé réel et un échec ambigu n'est pas automatiquement rejoué. Le serveur de messagerie standard ne fournit pas de clé idempotente générique : une décision manuelle après actualisation peut encore doubler un message. La liste DM reste la projection bornée seulement par le contrat RPC courant, le rendu est progressif. La réception exige les tests route auth/RLS, quotas, exclusion/retrait, changement de compte, historique, erreurs et absence de fuite des salons événementiels après réception du chantier messagerie-ui ; ne pas intégrer aveuglément en parallèle les candidats communs. Les preuves runtime et DB restent NOT_RUN.

## Deuxième passe / tranche G : bilan quantitatif borné et confidentialité des discussions

Candidat mobile de bilan via GET/PATCH `/api/actions/:actionId`, depuis l’historique organisé et la mission GPS liée terminée. Aucun nouveau calcul ni propriétaire métier. Seule la projection serveur `finalizationEligible` permet d’afficher l’édition ; l’accès réel demeure celui du formulaire canonique. La saisie de masse et méthode peut être enregistrée en brouillon ; les autres saisies restent locales jusqu’à finalisation explicite. Une pré-action n’est jamais préremplie avec ses prévisions. Les quantités inconnues ne deviennent pas des zéros. La finalisation exige le total et la durée réels, permet ramasseurs et catégories facultatifs et utilise la provenance canonique. Les données détaillées de mégots, photos, géométrie et caractérisation ne sont pas écrasées par cette interface. L’accusé de PATCH et une relecture sont exigés. Contrôle préalable non atomique des changements de projection ; pas de CAS ajouté ni de garantie contre les modifications concurrentes invisibles. Pas de validation scientifique locale ; correction des bilans finalisés et récolte avancée restent Web. Le brouillon de masse n’est pas une sauvegarde intégrale hors ligne. Les tests de contrat sont ajoutés ; la compilation et les tests réels restent NOT_RUN. Après erreur de lecture, d’envoi ou d’accusé dans la messagerie native, les messages affichés sont effacés et la composition désactivée jusqu’à une nouvelle lecture autorisée, pour ne pas laisser de données affichées après une perte de droits observée. Aucun runtime activé.

## Deuxième passe / tranche H : participation exacte et progression

Depuis la fiche publique, le panneau charge la projection privée de l’action exacte par `/api/mobile/actions/:actionId`, reprend les opérations `requestFutureAction`, `cancelFutureAction` et `claimPastAction` de l’owner existant, vérifie la possibilité juste avant écriture et exige un état de mutation recevable puis recharge. Le serveur conserve la décision finale. La progression de Compte reprend les statistiques canoniques `loadUserProgressionStats`, corrige le libellé trompeur « déchets pesés » (les masses disponibles peuvent être estimées), montre taux de validation et couverture et ne transforme pas un total sans données en zéro mesuré. Le graphe GPS agrège uniquement les missions terminées datées présentes dans la projection bornée à 30 missions, par mois UTC, en affichant le nombre de mesures connues. Il ne calcule pas l’impact ni l’XP. Aucun nouveau moteur ou total annuel prétendument exhaustif. Tests purs candidats ; compilation et tests runtime non exécutés. Aucun runtime activé.

## Réception intégrée ciblée des contrats (2 décembre 2026)

Les contrats notifications, géométrie et participation reçus précédemment sont consommés par les flux runtime existants. Pour C/D, dix suites Vitest ciblées passent dans cette réception (42 tests), avec `mobile:typecheck`, `mobile:security` (31 tests) et `mobile:lint`. Aucun moteur métier, endpoint, migration, permission ou système de push n'a été ajouté. La couverture V8 reste informative.

Les chiffres historiques de la réception précédente ne sont pas réutilisés comme preuve du candidat courant. Les validations locales ci-dessus ne prouvent pas l'acceptation d'une session Clerk réelle, les policies RLS exécutées sur PostgreSQL/Supabase, ni le rendu Android/iOS. Les artefacts de candidats C/D ne figurent pas dans le manifeste actif ; les candidats E-H restent dans le périmètre de suivi et ne sont pas consommés par cette réception.
