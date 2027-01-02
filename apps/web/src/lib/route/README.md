# Domaine route

Cette arborescence porte la création d’itinéraires et ses contrats. Elle ne
mesure pas directement la pollution : elle combine des signaux disponibles
pour produire une décision de planner contrainte et explicable.

Les snapshots contextuels ADEME/SINOE, Dans Ma Rue et OSM ne sont pas joints à
la projection de potentiel pollution ni aux cibles du planner. Les équipements
sont de l’infrastructure, les voies OSM un contexte de routage, et les lignes
Dans Ma Rue des signalements datés avec retard de publication ; aucune de ces
catégories ne démontre la présence actuelle de déchets. Leur présence sur une
carte logistique ou contextuelle ne crée donc ni une seconde formule de risque
ni un effet sur la sélection d’itinéraire. Le planner continue de consommer ses
projections versionnées et leur statut de disponibilité propres.

- `route-response-contract.ts` : contrats HTTP request/response partagés par
  l’API et l’UI ; les types d’état ou de rendu restent dans le domaine UI.
- `route-planner.ts` : sélection déterministe sous contraintes de budget,
  sécurité, origine et nombre maximal d’arrêts. Pour une boucle, chaque
  candidat réserve le retour à l’origine ; pour un trajet ouvert, la dernière
  liaison vise l’arrivée fournie ou déterminée par le planner.
- `fossgis-foot-routing.ts` : résultat de routage
  réseau et fallback explicitement estimé. L’API reçoit une séquence adaptée à
  la topologie : `origine → stops → origine` pour une boucle, ou
  `origine → stops → arrivée` pour un trajet ouvert.
- La provenance d’action `routed` est réservée à une géométrie `network` d’un
  fournisseur réseau cohérent, marquée `estimated: false` et liée à la preuve
  planner attendue ; un fallback, une estimation ou une indication client
  isolée reste `estimated_route` (confiance 0,6). Les dessins manuels et les
  traces GPS/GPX conservent leurs provenances distinctes.
- Une action terminée sans trace observée et sans métadonnées réseau cohérentes
  avec sa géométrie ne publie pas sa ligne historique : la carte et le GeoJSON
  retombent sur son point avec `Localisation seule · itinéraire non démontré`.
  La ligne persistée reste disponible pour l’audit et la remédiation, sans
  être effacée ni assimilée à un parcours réellement observé.
- `pedestrian-network.ts`, `pedestrian-network-store.ts` et
  `../../scripts/import-pedestrian-network.mjs` : représentation versionnée du
  graphe OSM piéton, import borné Panthéon/Jardin des Plantes et lecture
  serveur par RPC. Quand une version active couvre la recommandation, le
  planner route sur ce graphe dirigé sans appel OSM/FOSSGIS ; un point ou une
  restriction non prouvés restent exclus et sont conservés dans les
  diagnostics d’import.

### Snapshots OSM piétons

Le propriétaire de préparation reste `scripts/import-pedestrian-network.mjs`.
Il ne fait aucune requête réseau : il transforme des fichiers XML `.osm` locaux
en source normalisée puis en graphe versionné. Depuis `pedestrian-network-v3`,
une nouvelle source exige un fichier PBF Geofabrik daté (pas l’URL mutable
`latest`), son SHA-256, l’heure de récupération RFC 3339, et une bbox explicite
par fichier. Chaque XML et le lot sont bornés en taille et en nombre de ways ;
les bboxes invalides, les ways dupliqués dont le contenu diverge et les sources
qui ne sont pas Geofabrik sont rejetés. La fusion d’extraits doit donc être
faite localement et ses doublons résolus avant l’import.

L’API principale `api.openstreetmap.org/api/0.6/map` sert à l’édition et n’est
pas une source de lecture en masse. Le snapshot Panthéon/Jardin des Plantes
daté du 4 novembre 2026 et l’entrée historique du pilote 5e/6e gardent leurs
URL et empreintes d’origine comme provenance, mais ne doivent plus être
rafraîchis par ce service. `--apply` refuse l’ancien manifeste de réseau ; un
recalcul local historique reste possible sans publier de version active.

Pour une mise à jour, récupérer manuellement un fichier daté public de la
région Île-de-France sur [Geofabrik](https://download.geofabrik.de/europe/france/ile-de-france/),
le garder localement et extraire la bbox avec Osmium, par exemple
`osmium extract --bbox 2.338,48.838,2.365,48.851 --strategy=complete_ways -o clipped.osm ile-de-france-YYMMDD.osm.pbf`.
`osmium extract` conserve les
ways complets et peut donc inclure des nœuds hors bbox ; le graphe retient
seulement ses segments dans l’emprise déclarée. Fournir l’URL datée et le
chemin local de l’archive via `--source-archive`; l’importeur calcule et
vérifie lui-même son empreinte, puis enregistre aussi celle du XML extrait.
Fournir la date de récupération et la bbox dans l’ordre sud, ouest, nord, est.
Ne pas traiter la taille ni le
contenu de l’extrait régional comme une garantie de complétude du réseau.

La provenance générée garde fournisseur, URL versionnée, licence ODbL 1.0,
attribution `© OpenStreetMap contributors`, date, bbox, empreinte de l’archive,
empreinte des XML réellement importés et statut `declared-bbox-union` avec
complétude inconnue. L’activation Supabase demeure une étape explicite
`--apply`, idempotente sur la version source. Les tags d’accès piéton restent
ceux de la source : accès explicite interdit ou inconnu n’est pas transformé en
accès autorisé. Une arête du graphe signifie seulement que les tags OSM
permettent le routage piéton selon le contrat courant ; elle ne prouve ni
accessibilité PMR, ni accès légal constaté sur place, ni trottoir nettoyable.

Les cartes affichent l’attribution OpenStreetMap liée à sa page de droit
d’auteur. Les exports de données et bases dérivées distribués suivent l’ODbL ;
pour une œuvre cartographique produite, appliquer les obligations d’attribution
et de mise à disposition indiquées par la [FAQ juridique OSMF](https://osmfoundation.org/wiki/Licence_and_Legal_FAQ).
Le réseau stocké ne devient pas une observation, une action ou une preuve
d’impact CleanMyMap.

- La lecture serveur du graphe actif utilise `get_active_pedestrian_network_page`
  par pages de 900 lignes avec une ligne sentinelle, un ordre `edge_key` stable
  et une identité de version contrôlée entre pages. Une page incomplète, une
  ligne malformée ou un changement de version rend le graphe indisponible ;
  aucune troncature PostgREST à 1000 lignes n’est acceptée comme preuve.
- Le planner ne combine la projection de risque et le graphe stocké que lorsque
  leurs identifiants de version réseau concordent exactement. Une projection
  sans graphe actif correspondant conserve sa projection pour la couche de
  risque, mais force le repli de routage explicite. Une géométrie `network` ne
  contient aucun raccordement direct vers un point approximatif : l’origine,
  l’arrivée et chaque segment sélectionné doivent être des nœuds ou arêtes
  vérifiés, sinon le segment est écarté et les arrêts, budgets et métriques sont
  recalculés.
- `route-predicted-targets.ts` : candidats prédits, distincts des spots
  observés, avec provenance, modèle et état de disponibilité.
- `route-data-status.ts` : états de disponibilité et de dégradation exposés
  par le contrat courant.
- `route-recommendation-loader.ts`, `recommendation-assistant.ts` et
  `trash-spotter-recommendation.ts` : chargement et enrichissements de la
  recommandation ; la pression événementielle peut être chargée comme signal
  d’entrée de l’orchestration API et du contexte d’assistance. Les modes
  `free`, `event-centered` et `territorial-guided` sont des contrats courants.
- `route-trace.ts` : contrat de trace et d’explicabilité lorsqu’il est fourni
  par le pipeline courant.
- `street-cleaning-corridor.ts` : contrat séparé du corridor réellement
  nettoyable. Il exige une preuve géographique latérale ou d’un corridor
  unique ; sans cette preuve, le handoff reste `unknown`.
- `paris-pressure-route-adapter.ts` : politique d’utilisation du prior
  géospatial par le planner. Le rattachement spatial reste dans
  `lib/geo/paris-pressure-lookup.ts`.

La structure reste volontairement plate dans l’état actuel de `main`. Les
groupes événements, prédiction, providers et trace ne constituent pas encore
des sous-domaines publiés dans ce checkout ; aucun déplacement cosmétique n’est
justifié par ce seul classement. Une extraction ultérieure devra réduire un
couplage réel et préserver les imports publics. La couche de serviceabilité
municipale est une fondation de données distincte ; elle ne constitue pas
encore une politique d’additionalité branchée au planner.

La géométrie `network`/`fallback` décrit le déplacement. Elle ne prouve pas
le trottoir nettoyable : ni OSRM/FOSSGIS, ni une polyline, ni les steps ne
permettent seuls de produire `left`, `right` ou `single`. Le contrat de
corridor exige une orientation de référence explicite, une source versionnée,
la provenance et, lorsque connu, les traversées prouvées qui restent sur le
même côté. Aucun nom de rue, largeur supposée, intersection ou terre-plein ne
crée à lui seul un corridor. Le handoff courant est donc `unknown`, car le
snapshot de serviceabilité municipal versionné ne contient pas encore de
preuve latérale ni de traversée ; aucune dépendance Overpass live n’est
ajoutée au hot path. Le planner peut toutefois répartir l’hypothèse
opérationnelle en deux identifiants abstraits `A` et `B` pour une rue routable
(aller/retour ou groupes distincts). `A`/`B` restent `geographicSide:
"unknown"` tant qu’aucune preuve n’est disponible. `networkOverlap` mesure le
passage réseau commun ou proche uniquement lorsqu’une référence de segment ou
une géométrie de step permet de l’identifier ; sinon il vaut `null` (inconnu),
et non zéro. Les métriques de distance partagée sont également recalculées sur
les géométries réseau finales des groupes ; elles ne sont jamais forcées à
zéro. Le nom de rue reste un label. `cleaningCoverageOverlap` ne compte
que la répétition du même corridor opérationnel ; une exception versionnée à un
seul corridor prévaut sur le défaut.

La frontière suit le flux `API → domaine route → UI` : l’API valide et orchestre,
le domaine calcule et trace, l’UI affiche sans recalculer la géographie ni le
planner. `observed` n’est jamais `predicted`; une décision du planner n’est
pas un résultat du fournisseur de routage; une estimation ou un fallback est
identifié comme tel.

La recherche `nearest_relevant` est bornée : elle inspecte au plus huit nœuds
par rayon et n’est donc jamais présentée comme exhaustive. L’accès zoné est
calculé par une recherche multi-source dirigée, partagée pour les candidats du
rayon, avec un plafond de nœuds explorés et les contrôles de délai/annulation
actifs ; il ne lance pas un routage par couple point d’accès/rendez-vous. Pour un départ précis,
la distance d’accès au rendez-vous est calculée par chemin dirigé sur le graphe
piéton couvrant réellement l’origine précise et le rendez-vous ; un simple
ancrage à moins de 50 m sans raccordement vérifié reste inconnu. Pour une zone, elle est calculée depuis un
point d’accès du graphe vérifié à l’intérieur de l’emprise ; le centroïde de la
zone n’est jamais utilisé comme origine physique. Un composant déconnecté, une
barrière, l’absence de point d’accès admissible ou un graphe absent rend
l’accès inconnu et exclut le candidat. La réponse distingue l’absence de
candidat, l’absence de chemin, le quota épuisé, l’échec d’évaluation et le score
indisponible ; un score indisponible suppose qu’une évaluation a effectivement
été exécutée. Une géométrie fallback ne peut jamais
être qualifiée de réseau vérifié. Le quota global de quatre opérations
de routage inclut le baseline, les erreurs et les expirations. Il est partagé
par toute la recherche et débité avant chaque tentative réelle, y compris les
réductions de parcours et les groupes successifs ; aucune réservation
forfaitaire par candidat ne peut bloquer un solde encore disponible. Le signal
d’annulation de la recherche est transmis au transport fournisseur et interrompt
les groupes suivants après une attente de quota. Une alternative multigroupe
n’est qualifiée de réseau que si chaque groupe possède une géométrie réseau
admissible ; le premier groupe ne peut pas masquer un fallback secondaire.

Le budget et la sécurité sont des contraintes dures. À entrées identiques, la
sélection est déterministe. Une version active du graphe pilote évite les
appels de routage externes pendant la recommandation ; en son absence, le
provider FOSSGIS existant reste le chemin de compatibilité documenté.

Le contrat de recommandation expose la topologie (`routeTopology: "loop"` par
défaut ou `"open"`), la sélection de départ (`startLocation`) et l’origine
résolue, la distance et la durée totales, le coût du
retour pour une boucle et le budget restant. Une boucle conserve
strictement départ = arrivée et sa trace ajoute le retour comme dernier
segment explicable. Un trajet ouvert conserve son arrivée distincte, sans
`returnLeg` artificiel ; si elle n’est pas fournie, le planner la choisit dans
les contraintes du parcours. Un fallback conserve la topologie demandée et
estime les legs à 3 km/h, vitesse hypothétique canonique ; cette estimation ne
devient jamais une distance observée.

`startLocation` distingue une adresse précise (`precise`, adresse ou GPS,
origine obligatoire et inchangée) d’une zone (`zone`, emprise confirmée et
bornée). Pour une zone, le serveur ne fabrique pas de centroïde de parcours :
il choisit de façon déterministe un candidat admissible dans l’emprise, selon
la contribution du planner puis la proximité et l’identifiant. Sans candidat
admissible, la requête est refusée explicitement. La sélection et l’origine
résolue sont conservées dans la réponse, le snapshot, la preuve et le
`OperationalRoute`; les brouillons historiques sans `startLocation` gardent
leur résolution d’origine. Dans l’interface, le mode de départ reste la
sélection effective même avant géocodage d’une zone ; changer de source précise
invalide l’ancienne origine devenue inapplicable, tandis qu’un brouillon valide
réhydrate son mode et sa sélection sans les supprimer lors d’un simple
rerender. La zone de départ ne constitue pas une zone de collecte : après la
résolution déterministe de l’origine, le pool canonique de candidats reste
disponible et les contraintes du planner (sécurité, distance, budget et mode)
déterminent les cibles. Les sélections persistées réutilisent le même prédicat
structurel partagé que les brouillons, snapshots et `OperationalRoute` ; un
historique sans `startLocation` reste valide, mais une sélection présente doit
respecter intégralement le contrat de coordonnées, bornes et énumérations.
Lorsqu’une recherche `nearest_relevant` remplace le départ, `requestedOrigin`
reste la demande initiale dans la preuve de recherche et `startLocation` porte
également `resolvedOrigin`; l’origine de la réponse, du snapshot, de la preuve
et de l’`OperationalRoute` est alors le rendez-vous effectivement routé.

## Répartition multi-groupe

La requête HTTP accepte `volunteers` (1 à 100) et `groupCount` (1 à 12), avec
la contrainte `groupCount <= volunteers`. Le défaut reste `1 / 1` afin de
préserver le comportement historique du planner. Pour plusieurs groupes,
`route-group-partition.ts` charge un seul pool de candidats, conserve l'origine
commune et produit une partition déterministe dans le domaine route ; l'UI ne
recalcule ni la sélection ni la répartition.

Les effectifs sont équilibrés au plus près (par exemple `11 → 4 / 4 / 3`).
Chaque candidat est attribué au plus à un groupe par défaut. La sélection
réserve le retour à l'origine dans chaque boucle estimée ; pour un trajet ouvert,
elle évalue la liaison vers l'arrivée lorsqu'elle est fournie. Elle applique d'abord
les exclusions de sécurité, puis la valeur, l'équilibre et les coûts de
recouvrement (cible, zone prédictive et corridor). Un secteur court partagé
près de l'origine n'est pas pénalisé comme un corridor commun inutile.

La réponse expose `groups` et `partition`. Ses métriques sont déterministes :
`sharedTargetRatio`, `coverageGain`, `balanceDistance`, `balanceDuration` et
`balanceTargetCount`. Tant que les géométries finales de chaque groupe ne sont
pas routées, `networkSharedDistanceKm` reste `null` et
`networkDistanceMeasured` reste `false`. Le mode `event-centered` conserve
l'ancre et l'origine communes ; sa complémentarité est calculée sur le pool
déjà pondéré par le contexte événementiel.

Documentation canonique associée :
`documentation/architecture/methodologie-creation-itineraire.md`.

Le mode `territorial-guided` courant reçoit la version
`route-territorial-guided-v2`, un secteur borné, des waypoints ordonnés par
groupe et un budget utilisateur décomposé en créneau total, marge
d’organisation, collecte minimale et plafond de déplacement. La version v1
reste lisible pour compatibilité et reçoit un budget interne conservant sa
sémantique historique : tout le créneau de v1 reste disponible pour le
déplacement, sans marge d’organisation ni collecte minimale artificielles.
Chaque groupe reprend exactement l’origine commune et respecte la topologie
effective : boucle fermée pour `routeTopology: "loop"`, trajet ouvert jusqu’à
l’arrivée pour `routeTopology: "open"`, y compris lorsque le pool de
signalements est vide. Les
`plannedWaypoints` restent séparés des `stops` : ils ne portent ni score,
`observed`/`predicted`, priorité scientifique, additionnalité ou provenance de
pollution.

Le routage guidé appelle FOSSGIS/OSRM groupe par groupe ; l’intervalle de
quota distribué existant d’une requête par seconde est respecté avec une
attente bornée. La réponse expose l’audit `guidedRouting` et les
`guidedSegments` : les liaisons `origin-link` sont distinguées des portions
`collection`, l’ordre des waypoints, la fermeture lorsqu’il s’agit d’une
boucle, l’arrivée d’un trajet ouvert, l’écart au secteur et le budget sont
vérifiables. L’audit du secteur est calculé sur la polyline finale
des seules portions `collection` ; `sectorStatus` vaut `unknown` et
`sectorDeviationKm` vaut `null` si cette séparation ne peut pas être démontrée.
Une géométrie de fallback est toujours marquée estimée et indisponible comme
parcours piéton réseau validé.

Dans `RouteSection`, le mode guidé permet de choisir le départ commun sur la
carte, de configurer chaque secteur, de nommer les groupes, de régler leurs
effectifs, d’ordonner leurs passages et d’ajuster le budget. La carte affiche
les groupes ensemble puis par groupe avec des couleurs distinctes, en
respectant la topologie effective. L’export
terrain produit une vue générale et une fiche par groupe ; il sépare les
passages planifiés des observations/prédictions et signale explicitement les
géométries réseau ou estimées.

Lors du rafraîchissement explicite d’une action guidée, le nombre de groupes,
les secteurs, les passages ordonnés, les noms et le budget sont conservés. Les
effectifs confirmés sont redistribués de façon déterministe en nombres entiers
positifs aussi équilibrés que possible. Le panneau ne propose pas de changer
le nombre de groupes tant qu’un éditeur explicite des nouveaux secteurs et
passages n’est pas disponible ; aucune version active ne change avant
l’acceptation de la proposition.
