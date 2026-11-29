# Mobile Strava-like : chantier de développement intégral

Statut : CANDIDATE / PLAN. Base 95166fb7c2864ccf1b8fd56dd677731aa530ce1d. Aucun fichier runtime n'est activé par ce dossier. L'autorisation de concevoir l'application complète ne constitue pas une preuve de production.

## Architecture et réception progressive

Un produit, deux runtimes. Expo possède navigation, UI et lifecycle natifs. Clerk est l'identité canonique, les services Actions/GPS/Compte/Chat/Gamification/Reports du Web restent les owners métier ; Supabase et RLS restent les frontières de persistance. Aucun second calculateur, système de récompenses, table d'activité ou stockage de messages. Les migrations restent dans l'arbre canonique seulement après revue et preuves. La cible Accueil / Carte / Agir / Réseau / Profil demeure conditionnée à l'existence de surfaces réellement consommées. La première tranche conserve les trois destinations et n'introduit aucune dépendance.

## Tranche A : candidats concrets

- Carte : projection publique GET /api/actions/map, zone explicitement recherchée, 80 résultats maximum, point de référence typé, détail local et liste accessible, filtre de présentation, erreurs, annulation et réponses obsolètes, avertissements partiels/tronqués. Pas de permission de géolocalisation, aucune lecture de missions/gps_points, pas de jeton dans cette requête publique. Le pont Web et le suivi GPS restent disponibles. La carte ne représente ni toute la géométrie ni l'état actuel de propreté. La recherche traversant l'antiméridien est refusée explicitement : le serveur ne supporte pas une telle zone.
- Historique : remplacement des trois cartes tronquées de Compte par une chronologie filtrable sur la projection privée déjà chargée, sans seconde requête, sans fusion mission/participation/organisation ni agrégat d'impact. Les mesures finales restent les valeurs serveur ; zéro explicite préservé. Les listes renvoyées par l'API restent bornées et ne sont pas présentées comme exhaustives. L'invitation, les préférences et les Légendes territoriales restent intactes.
- Le registre des capacités futures retire uniquement les deux entrées remplacées. Les tests du shell sont adaptés au menu restant. Chaque artefact est lié à son chemin cible par le manifeste.

Décisions : EXTEND_EXISTING pour shell, compte et registre ; CREATE_MODULE pour projection cartographique, transport, lifecycle de lecture et présentation, et timeline de compte. Pas d'activation de nouveau domaine backend.

Réception A : comparer les empreintes sur le checkout courant et intégrer les deltas du manifeste, pas écraser les writers concurrents. Vérifier les tests comportementaux ciblés, transport HTTP public, réponses partielles et privées, annulation de requêtes lors du changement d'onglet, accessibilité des marqueurs/liste, affichage Android/iOS, régression Compte et GPS. Les fixtures du test runtime de shell isolent le nouveau composant : elles ne prouvent pas son rendu. Produire aussi des tests d'intégration du nouveau composant et du transport/lifecycle. Mettre à jour apps/mobile/README.md, AGENTS.md, architecture_gps_companion.md et les fiches de benchmark 02/09 uniquement après intégration de la capacité exacte ; ne pas requalifier en production.

## Programme restant, non implémenté par cette tranche

| Lot | Owner et contrat à prolonger | Condition de réception |
|---|---|---|
| B GPS et bilan | features/tracking, missions, reconcile et Actions Harvest | preuves appareil, reprise offline, distance serveur, lien bilan distinct ; pause/reprise exige un contrat de temps explicite |
| C Accueil et détail | projection publique Actions, détail et participation existants | flux publié, sélection et retour natifs, pagination réelle, état privé/refusé ; aucun feed social fictif |
| D Actions | features/actions, formalities, day, review, signalements | formulaires et suivi existants consolidés ; édition cartographique et collecte selon contrats Web, pas de mutation locale fictive |
| E Réseau | annuaire et Chat canoniques, scopes communauté/action/DM | identité et ACL, pagination, retrait et changement de compte prouvés ; réception du chantier messagerie-ui avant extension de ses contrats |
| F Notifications | préférences existantes et owner serveur de notifications | boîte et lectures autorisées, push seulement après consentement, token lifecycle et preuve Android/iOS |
| G Profil et progression | projection Compte, Légendes, gamification | historique paginé, graphiques serveur, confidentialité, aucune récompense locale ; dépendances du moteur reçues avant expansion |
| H Itinéraires et partage | géométrie Actions, rapports et liens révoquables | distinction prévu/observé, partage autorisé et absence de fuite ; pas de moteur de routage bis |
| I Navigation finale | mobile-shell-contract et composants natifs | cinq destinations au maximum, retour et état conservés, pas de destinations vides, accessibilité |
| J Release | Expo/EAS, Android/iOS, TESTING | validation terrain, background headless, permissions, builds signés, sécurité, distribution autorisée |

Ces lots sont des limites et critères de réception, pas des implémentations ni des prompts demandant à Codex de concevoir l'ensemble. Les futures contributions doivent produire de vrais candidats avant transmission. STOP globale : les 22 guides sont réconciliés avec des fonctionnalités effectives ou une exclusion produit explicite ; flux de bout en bout, permissions, reprise, appareil physique et distribution prouvés. Les métriques et maquettes de novembre ne sont pas des données runtime.

## Preuves de préparation

Lecture des owners, DTO public, route cartographique, viewport, projection Compte, shell et tests consommateurs à la base. Contrôles de présence des chemins, ancres uniques, SHA-256 des sources et artefacts, inspection statique et encodage. Aucun test Vitest, TypeScript, lint, native build, EAS, PostgreSQL ou appareil exécuté ici ; HOOK_NOT_AVAILABLE. Les tests fournis restent NOT_RUN jusqu'à exécution. Le lot A reste partiel sur le plan de l'intégration et de la réception ; aucun statut RELEASE_READY.

## Tranche B : Accueil, détail public, Réseau et navigation

Les candidats ajoutent les deux destinations réellement alimentées, Accueil et Réseau, et portent le shell à cinq entrées ordonnées Accueil / Carte / Agir / Réseau / Compte. Le libellé Compte est conservé tant que la refonte complète du profil ne le remplace pas ; l'identifiant et les préférences de navigation historiques restent valides. L'entrée initiale Agir et le retour matériel existant restent inchangés.

Accueil consomme GET /api/actions en lecture publique stricte, sur deux sélections bornées (futures publiées, achevées approuvées). Aucun feed social, nombre de réactions, présence, image ni métrique non qualifiée n'est simulé. Le détail interne recharge GET /api/actions/:id/public et vérifie l'identité et la visibilité de la référence ; il présente le retour d'expérience publié, partage uniquement un lien canonique via le système natif, ouvre la bonne page Web ou le parcours Agir existant. La sélection publique ne prétend pas être un inventaire complet. Les actions de sources externes restent consultables sur le pont cartographique. L'ouverture native Agir n'est pas encore ciblée sur l'identifiant : le bouton la décrit comme accès aux inscriptions, pas comme inscription automatique.

Réseau expose les partenaires réellement publiés via /api/partners/published-directory (sous-ensemble explicite de l'annuaire) et les événements publics via /api/community/events. Le curseur serveur est transmis sans modification ; doublons, curseurs bloqués, réponse invalide et résultats obsolètes sont refusés. Les profils privés, liens non vérifiés, adhésions, RSVP et discussions ne sont pas inventés. Les ponts Web demeurent accessibles.

Transport partagé public sans token ni cookie, cycle de lecture annulable, projections étroites. Tests candidats des DTO, visibilité, pagination et transport ajoutés, et adaptation des consommateurs du shell et de l'historique. Les changements de A et B sont consolidés : intégrer les versions actuelles du manifeste, non la version initiale de A séparément.

Limites de B : pas de preuve de rendu ou d'intégration native ; pas encore de feed personnalisé, réactions, abonnements, bilan/itinéraire complet, notification ou messagerie native. La progression et la publication Web restent owners. Ne pas transformer les ponts en capacités natives annoncées. Les statuts du tableau du programme restant se lisent avec cette tranche : C et I sont partiels, E public est partiel.

Réception : tests comportementaux des listes, retour du détail, partage annulé/refusé, changements de phase et pagination concurrente, plus tests natifs sur appareils. Mettre à jour les propriétaires documentaires de navigation et de découverte uniquement après réception de ces candidats ; les entrées PLAN restantes doivent rester identifiées.

## Tranche C : notifications et séparation des sessions

La boîte native de réception est accessible depuis Activité et notifications. Le contrat de référence est `apps/web/src/lib/notifications/client.ts` et la migration `20261018000005_harden_user_data_rls_boundaries.sql`, avec les tests `user-data-boundaries.pgtap.sql`. Aucun nouvel endpoint, aucun service_role, aucune migration. Sélection bornée à 21 lignes (20 visibles et une anticipation), ordre stable, filtre propriétaire, validation stricte des curseurs, projection sans payload, réponse serveur exigée pour la lecture. Les décisions métier ne sont ni traitées ni acquittées et aucun lien tiré d'un payload n'est ouvert. Les push restent PLAN. Le shell est remonté au changement de userId Clerk afin de ne pas conserver les vues de l'identité précédente ; les contrôles d'identité du suivi GPS restent inchangés. Les tests unitaires proposés couvrent les frontières de lecture, le refus de session étrangère, le changement d'identité et les accusés. Les tests de rendu et PostgreSQL/RLS réel restent requis. Les versions candidates de README et AGENTS sont des mises à jour à intégrer avec le runtime correspondant, pas une modification de la gouvernance active. Elles ne requalifient pas la production. Le contrat de données appliqué sur Supabase distant n'a pas été observé.

## Tranche D : géométrie publique et tracé GPS privé

Les fiches publiques lisent exclusivement la géométrie de `PublicActionReference.route` fournie par le serveur. La vue native conserve les points, lignes séparées et anneaux, refuse les formes non prises en charge, coordonnées invalides, tailles excessives et emprises traversant l'antiméridien. Elle ne transforme jamais une ligne en aire nettoyée. Les missions terminées proposent, à la demande, un aperçu de leurs points persistés via `getMission` et `getMissionTrack` existants ; la mission doit être terminée, correspondre à l'identifiant demandé et appartenir au userId courant, contrôlé aussi après les lectures. L'aperçu reste explicitement potentiellement partiel (le service actuel ne prouve pas l'exhaustivité), sans recalcul ni écriture de métrique. Aucun GPS activé, aucun partage du tracé privé, aucune nouvelle permission. Les tests proposés couvrent la projection GeoJSON, la séparation des segments, les trous, les géométries invalides et le refus d'un autre propriétaire. Rendu, contraintes natives, RLS et tests TypeScript/Vitest restent NOT_RUN. Le bilan de collecte éditable et le moteur de préparation des itinéraires ne sont pas implémentés par D. La réconciliation du benchmark et de la documentation doit conserver ces limites.
