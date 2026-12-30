# Méthodologie de création d’itinéraire

## Statut et périmètre

Ce document est la référence canonique de l’architecture pédagogique du
moteur de création d’itinéraire. Il explique comment CleanMyMap transforme des
données disponibles en une proposition de parcours de nettoyage priorisée et
contrainte.

Cette version ne publie ni formule, ni poids, ni coefficient du moteur. Ces
détails relèvent de contrats et de versions de modèle distincts lorsqu’ils
sont suffisamment stabilisés pour être documentés.

Le moteur produit une proposition d’itinéraire. Il ne mesure pas directement
la pollution et ne garantit pas la présence de déchets sur un lieu donné.

## 1. Objectif du moteur

Le moteur cherche un parcours praticable à partir d’une origine, d’un budget
et de contraintes de planification. Il met en relation des candidats de
nettoyage, leur niveau de preuve et les contraintes de déplacement afin de
proposer un ordre d’arrêts explicable.

Le résultat est une décision du planner, pas une observation supplémentaire.
La présence d’une zone ou d’un arrêt dans la proposition ne transforme pas une
estimation en constat de terrain.

## 2. Données d’entrée

Le planner reçoit les grandes familles de données suivantes :

- une origine, avec sa source et son éventuel caractère approximatif ;
- les contraintes utilisateur, notamment le budget de déplacement, le nombre
  maximal d’arrêts et la préférence entre priorité et déplacement ;
- les observations terrain disponibles et éligibles pour une intervention ;
- les données contextuelles disponibles, par exemple les signaux urbains et
  les événements utilisables par le contrat courant ;
- les événements éventuellement associés à la demande, avec leurs données de
  localisation et de contexte lorsqu’elles sont disponibles ;
- les prédictions locales disponibles, avec leur zone, leur provenance, leur
  version de modèle, leur confiance et leurs risques distincts pour les
  déchets et les mégots ;
- l’état de santé et de complétude des sources nécessaires au parcours.

Une donnée absente, partielle ou approximative reste identifiée comme telle
dans les contrats et dans la trace. Elle n’est pas silencieusement remplacée
par une observation ou par une valeur équivalente.

## 3. Construction des candidats

### Candidats observés

Les candidats observés correspondent aux signalements terrain effectivement
disponibles dans le périmètre du planner. Leur preuve est portée par le contrat
`observed` et reste distincte des risques calculés par le modèle prédictif.

### Candidats prédits

Les candidats prédits représentent une zone ou une cellule à risque. Ils
référencent la source `urban-pressure-model`, la version du modèle, les
risques déchets et mégots, les contributions explicatives, la confiance, la
provenance et l’état de complétude associés.

Le centroïde d’une zone peut servir aux calculs de distance et de corridor ;
il ne crée pas un signalement observé ponctuel au centre de cette zone.
L’emprise et le rayon de la zone restent disponibles pour qualifier la
proximité et le détour.

### Exclusions

Un candidat peut être écarté parce qu’il n’est pas éligible pour une
intervention bénévole, parce qu’il ne respecte pas une contrainte de sécurité,
parce qu’il est hors du corridor admissible ou parce qu’il ne peut pas être
rejoint dans le budget disponible. Une exclusion est une décision du pipeline,
pas une conclusion sur l’état réel du lieu.

### Déduplication

Les candidats prédits voisins sont dédupliqués avant leur transmission au
planner. Cette étape évite qu’une même opportunité spatiale augmente
artificiellement sa priorité parce qu’elle est représentée par plusieurs
zones proches. Les identifiants de zones dédupliquées et les avertissements
associés restent auditables.

Les candidats observés et prédits ne sont pas fusionnés en un seul type de
preuve. À admissibilité et faisabilité égales, les observations passent avant
les prédictions, même si le score prédit est supérieur ; priorité, déplacement
et départages déterministes ordonnent ensuite les candidats d’une même famille.
La famille reste conservée jusqu’à l’interface et à l’explication finales.

## 4. Priorisation

La priorité de pollution est construite à partir de plusieurs signaux
disponibles, dans le respect de leur provenance et de leur état de confiance.
Elle peut tenir compte du contexte urbain, de la proximité du trajet, des
événements, de l’historique disponible et du coût de déplacement. Le planner
conserve séparément `pollutionPriority`, `volunteerAdditionality` et
`finalPlannerContribution` : l’additionnalité modifie le classement dans une
pondération bornée, mais ne remplace ni la pression déchets/mégots, ni les
événements, ni le budget, ni la sécurité.

Les déchets diffus et les mégots ne sont pas obligés de produire la même
priorité. Le planner peut exploiter le risque correspondant au contexte
demandé, tout en conservant les deux risques dans l’évidence prédite lorsque
la couche les fournit.

Une forte priorité ne suffit pas à imposer un arrêt : elle est évaluée avec le
budget, la sécurité, l’origine, le nombre maximal d’arrêts et les possibilités
de routage.

Les prédictions restent des risques ou des pressions estimées. Elles ne
remplacent jamais l’historique terrain et ne sont pas présentées comme une
mesure réelle de pollution.

`volunteerAdditionality` estime la valeur complémentaire d’une action bénévole
à partir du besoin probable, de la couverture municipale relative et de
l’aptitude bénévole. Le calcul reste borné et dépendant de la confiance : une
donnée municipale documentée prévaut sur une inférence, tandis qu’une donnée
absente rapproche le facteur de son neutre et réduit la confiance globale.
Une difficulté mécanique peut contribuer à l’additionnalité, mais ne constitue
jamais à elle seule une preuve de faible couverture municipale.

Une intervention municipale forte ou imminente, lorsqu’elle est documentée,
réduit l’additionnalité. La surface et les obstacles décrivent des indices de
nettoyabilité ; ils ne constituent pas une observation de tournée.

## 5. Contraintes du planner

Le planner applique les contraintes suivantes :

- le budget de déplacement demandé ;
- `maxStops`, qui borne le nombre d’arrêts proposés ;
- les règles d’éligibilité et de sécurité ;
- l’origine et sa précision déclarée ;
- le mode de planification, notamment le mode libre, le mode centré sur un
  événement ou le mode territorial guidé (`planningMode: "free"`,
  `"event-centered"` ou `"territorial-guided"`) ;
- les contraintes du réseau et les informations effectivement fournies par
  le routage ;
- les états de disponibilité, de complétude et de dégradation des sources.

En mode event-centered, le contexte événementiel et l’ancrage sont conservés
dans la trace : événement, statut temporel, rayon, poids d’ancrage, candidats
favorisés et impacts par candidat. Cet ancrage reste soumis au budget et aux
contraintes de sécurité.
Le signal de pression utilise la date civile `community_events.event_date`
comme seule provenance temporelle : précision date-only, sans heure de début,
heure de fin ni récurrence disponible dans cette source. Une date du jour est
classée `today` et peut contribuer à la pression ; une date passée contribue
pendant une fenêtre récente de 16 jours, puis décroît jusqu’à l’horizon de 56
jours. Les événements futurs restent un signal d’anticipation distinct sur un
horizon de 21 jours, sans pression de collecte. Date absente ou invalide est
classée `date_unknown` et reste neutre pour le signal temporel. Le statut,
l’âge lorsqu’il est calculable, les fenêtres, les comptes et la provenance
sont exposés dans `trace.eventSignal.temporalAudit`.
L’identifiant de l’événement choisi comme ancre est exclu du calcul de pression
candidate pour qu’il n’y contribue pas une seconde fois ; son influence
spatiale explicite en mode event-centered reste visible séparément. Le contrat
expérimental des micro-localisations parisiennes demeure inactif pour le
classement. Sa validation d’intervalles `startsAt`/`endsAt` ne fournit donc pas
une précision horaire aux événements actifs.
Ces contraintes peuvent empêcher la sélection d’une zone pourtant prioritaire.
Le résultat doit alors conserver la décision et la raison de l’exclusion dans
la trace lorsque le contrat le permet.

En mode `territorial-guided`, le serveur reçoit la version courante
`route-territorial-guided-v2`, un secteur géographique borné et des points de
passage ordonnés pour chaque groupe. Le contrat porte aussi un budget choisi
par l’utilisateur : créneau total, marge d’organisation, durée minimale de
collecte réservée et plafond de déplacement. Ces durées sont des contraintes
de planification, pas une calibration scientifique ; par exemple le scénario
de référence est `90 = 15 + 30 + 45` minutes. La version v1 reste acceptée en
lecture avec un budget de compatibilité.

L’origine reste commune à toutes les boucles. Les points planifiés sont routés
comme des waypoints et restent distincts des cibles `observed` ou `predicted` :
ils ne reçoivent ni priorité scientifique, ni score, ni provenance de
pollution. Une requête guidée peut donc produire une boucle sans signalement
validé, tandis que les exclusions de sécurité continuent de s’appliquer aux
candidats lorsqu’un mode qui en sélectionne est utilisé. La réponse conserve
ces passages sous `plannedWaypoints`, séparément de ses `stops` scientifiques,
et expose l’audit `guidedRouting` ainsi que les `guidedSegments` pour vérifier
la fermeture, l’ordre, les écarts éventuels au secteur, le plafond de
déplacement et la collecte minimale. Les segments `origin-link` ne sont pas
confondus avec les portions `collection`.

Les demandes réseau de plusieurs groupes sont coordonnées séquentiellement
avec l’intervalle du quota distribué FOSSGIS/OSRM d’une requête par seconde et
une attente bornée ; aucun appel fournisseur supplémentaire n’est tenté en
cas de refus ou d’échec. Si le réseau est indisponible, la géométrie locale
reste une estimation fermée explicitement marquée comme fallback et ne devient
pas un parcours piéton réseau validé.

Le planner reste fail-closed sur les éléments qu’il ne peut pas établir de
manière fiable : une source indisponible est signalée comme indisponible, une
géométrie estimée est identifiée comme estimation et un candidat non sûr n’est
pas promu par défaut.

## 6. Construction du trajet

La construction sépare quatre responsabilités :

1. la sélection et la priorisation des candidats admissibles ;
2. l’ordre des arrêts selon la priorité, le déplacement incrémental et les
   critères déterministes de départage ;
3. le calcul de la géométrie et des mesures fournies par le routage réseau ;
4. l’application d’un fallback lorsque la géométrie réseau n’est pas
   disponible ou lorsqu’un préfixe compatible avec le budget doit être retenu.

Un résultat `network` est attribué au fournisseur de routage pour les choix de
tracé et les mesures qu’il fournit. Un résultat `fallback` ou `estimated` est
présenté comme tel ; il ne doit pas être confondu avec une mesure réseau.

### Géométrie de déplacement et corridor nettoyable

La géométrie de déplacement reste distincte du corridor réellement
nettoyable. Le contrat `StreetCleaningCorridor` (`street-cleaning-corridor-v1`)
ne peut publier `left` ou `right` qu’avec une orientation de référence
explicite, une source géographique versionnée et une preuve latérale. `single`
requiert lui aussi une preuve dédiée. Un nom de voie, une largeur supposée,
une intersection, un terre-plein ou une polyline/step OSRM/FOSSGIS ne suffit
pas ; aucune polyline réseau n’est artificiellement décalée.

Les traversées ne sont acceptées que lorsqu’elles sont prouvées et servent à
rester sur le même côté. Un changement `right` ↔ `left` n’est jamais introduit
par défaut. En l’absence d’orientation, de preuve latérale ou de source
suffisante, le handoff du planner reste `unknown`, avec des traversées
inconnues et sans appel Overpass live. Le snapshot municipal de serviceabilité
est préchargé et versionné, mais il n’a pas cette preuve latérale ; il éclaire
la serviceabilité sans produire un corridor. Le planner dispose néanmoins de
deux capacités opérationnelles abstraites `A` et `B` par rue routable par
défaut, afin de distinguer une couverture aller/retour ou multi-groupe. Cette
hypothèse n’est pas affichée comme un côté géographique : chaque affectation
porte `geographicSide: "unknown"`, et une exception documentée à un seul
corridor prévaut. `networkOverlap` décrit le déplacement partagé ou proche
seulement lorsqu’une référence de segment ou une géométrie de step permet de
l’identifier ; à défaut, sa valeur reste `null` (inconnue) plutôt que de
fabriquer un overlap nul ou positif. Le nom de voie reste un label et ne
constitue pas une identité spatiale. `cleaningCoverageOverlap` décrit
uniquement le nettoyage répété du même corridor opérationnel. Les changements
nécessitant une traversée non prouvée ou dangereuse sont bloqués.

En pratique terrain, un axe majeur peut être couvert par deux passages
opérationnels A et B affectés aux côtés opposés ; une rue ordinaire à double
sens peut être partagée entre groupes pour couvrir les deux sens. Ce sont des
consignes de répartition, pas une déduction de côté : `geographicSide` reste
`"unknown"` tant qu’aucune preuve latérale n’existe. Le planner n’applique
aucune pénalité de voirie selon le profil d’un groupe. Les distances finales
des jambes routées exposent séparément la collecte entre cibles et les
liaisons d’origine/arrivée ; le ratio collecte/liaison est absent lorsque la
liaison vaut zéro. Une géométrie sans jambes ne justifie pas une ventilation
inventée.

Le traitement multi-groupe conserve des coûts simples et déterministes pour
éviter la même cible, les mêmes zones prédites ou des corridors proches. Ces
coûts ne constituent pas une mesure de chevauchement du réseau : celle-ci reste
inconnue sans preuve géométrique ou référence de segment exploitable.

La séparation s’applique aussi aux distances utilisées pour admettre une zone
prédite : distance au corridor, détour estimé et résultat réseau sont des
informations différentes et sont conservés dans leurs champs respectifs.

### Repères logistiques de fin de parcours

Les repères d’évacuation des sacs sont une projection informative distincte
des arrêts scientifiques, passages planifiés et géométries routées. Le résolveur
pur `route-evacuation-reference` retient uniquement les références dont la
source atteste explicitement la remise autorisée de sacs issus d’une collecte,
dans un rayon maximal de 1 500 m autour de l’arrivée, puis les trie par distance.
Un point d’apport volontaire, une déchèterie ou un signalement de propreté ne
prouve pas à lui seul cette autorisation.

Les snapshots versionnés actuellement présents pour Paris décrivent des
infrastructures de tri/collecte par flux, des déchèteries ou des signalements,
sans attester un exutoire autorisé pour les sacs de cleanwalk. Le résultat Web
reste donc `unavailable` et l’interface invite à confirmer l’exutoire avant le
départ. Aucune couverture d’évacuation des sacs n’est actuellement attestée ;
aucun appel fournisseur n’est déclenché et aucun repère n’est ajouté au tracé,
aux `stops` ou aux `plannedWaypoints`.

### Charge de nettoyage estimée, sans durée calibrée

Le contrat versionné `route-cleanup-workload-v1` expose une charge vectorielle
séparée entre `ordinaryWaste` et `cigaretteButts`. Cette charge reste une
dérivation d’évidence, pas une mesure physique :

- pour un signalement observé éligible, les catégories prouvent uniquement une
  présence (`observedPresence`) ; elles ne représentent ni une quantité, ni un
  poids, ni un volume ;
- pour une zone prédite explicitement sûre, `relativePressure` conserve
  directement l’échelle native `0–100` de `wasteRisk` et
  `cigaretteButtRisk`, avec la confiance prédictive existante ; aucun score
  n’est converti en kilogrammes, en nombre de mégots ou en minutes ;
- la provenance, la confiance et la version du contrat restent exposées pour
  éviter de mélanger observation et prédiction ;
- une catégorie non ramassable par des bénévoles, une zone dangereuse ou une
  sécurité inconnue est exclue de la charge et ne devient jamais une cible de
  collecte.

Une présence observée n’est pas une quantité. Un risque prédit `0–100` n’est
pas une quantité physique. `cleanupWorkload` n’est pas une durée de collecte :
aucune durée de nettoyage n’est actuellement calibrée. Les mesures de trajet
restent des mesures de déplacement fournies ou estimées par le routage.

### Infrastructure de calibration temporelle

La durée de collecte est un contrat distinct de `cleanupWorkload` :
`route-cleanup-duration-v1`. Il expose `minutes`, `uncertaintyMinutes`, la
version du modèle, le statut `calibrated`, `data_insufficient`, `unavailable`
ou `excluded`, une raison et sa provenance. Tant qu’aucun artefact calibré
versionné n’est actif, `minutes` et `uncertaintyMinutes` restent `null`.
Aucun coefficient, conversion risque → poids, risque → mégots ou risque →
minutes n’est déduit des données courantes.

Lorsqu’une recommandation devient le point de départ d’une action, son contrat
transporte `calibrationContext` dans `preparationData.routeCalibrationContext`.
Le contexte de préparation est versionné `action-route-calibration-v2` ; lorsqu’il
porte une preuve serveur cohérente avec son snapshot, il est versionné
`action-route-calibration-v3`. Il conserve avant
l’action la date de génération, la version du moteur, la version de
`cleanupWorkload`, les bénévoles et groupes prévus, ainsi que chaque candidat
retenu avec sa famille (`observed` ou `predicted`) et le snapshot exact de sa
charge. Son `plannerSnapshot` conserve en plus les paramètres ayant influencé
la génération, les versions de modèles et de sources, la géométrie et les
distances recommandées, l’allocation prévue des groupes et la provenance de la
réponse. Les deux pressions restent individuelles : elles ne sont ni sommées
ni moyennées.

La version v3 conserve aussi l’attestation planner signée par le serveur ; le
hash du snapshot seul ne constitue pas une preuve d’origine. Les contextes
historiques sans attestation restent lisibles pour compatibilité, mais ne sont
pas réutilisables pour la duplication ou la calibration. Toute réutilisation
exige en outre que la géométrie `operationalRoute` corresponde exactement aux
géométries du snapshot de référence.

`preparation_data` demeure la source canonique. La création valide strictement
le contexte ; une édition ordinaire conserve le snapshot historique, les
métadonnées réseau et les versions de route gérées par le serveur. Un PATCH
utilisateur ne peut pas créer ou promouvoir ces champs, et une tentative
explicite de remplacer le snapshot historique est refusée. Le snapshot
`route-planner-snapshot-v1` est donc
immuable après la création de l’action : une modification ultérieure du
formulaire, de la localisation ou de l’itinéraire opérationnel ne le réécrit jamais.
Les contextes v1 et v2 déjà persistés restent lisibles pour compatibilité, mais ne
peuvent pas être complétés rétroactivement. Une ancienne action sans ce
contexte est exclue du dataset de calibration : son contexte n’est jamais
reconstruit depuis l’état courant.

### Parcours opérationnel après création

Le formulaire de création expose une sélection de source unique au-dessus de
ce parcours opérationnel : proposition automatique, parcours du générateur,
dessin manuel, import GPX ou localisation seule. La sélection est conservée
dans `preparation_data.geometryMethod` lorsqu'elle est explicite, sans créer un
second moteur de géométrie. Elle ne peut pas rétrograder une observation GPS ou
GPX acceptée ; la localisation seule conserve le point et ne fabrique pas de
ligne. L'aperçu mobile est en lecture seule, avec une emprise calculée depuis
le point ou les lignes réellement disponibles.

Le snapshot planner et le parcours opérationnel sont deux objets distincts.
Lorsqu’une action est créée depuis le planner, le client initialise
`preparationData.operationalRoute` avec une copie opérationnelle v1 de la ou
des boucles recommandées. Cette copie peut ensuite être ajustée (zones) ou
supprimée boucle par boucle sans toucher à
`routeCalibrationContext.plannerSnapshot`. Elle décrit le parcours prévu, pas
un trajet GPS observé : le futur contrat `executedRoute` est hors de ce lot.

`operationalRoute` conserve les deux géométries et les arrêts techniques du
planner sous `plannerTechnicalStops`, sans durée par arrêt. Pour une
planification `territorial-guided`, chaque boucle conserve en plus son nom,
son effectif, son secteur, ses `plannedWaypoints` dans leur ordre, son budget,
ses segments et l’audit de routage ; le budget global et les avertissements du
planner restent au niveau de l’objet. Ces données décrivent une intention
planifiée : elles ne sont ni des `stops`, ni des observations, ni des
prédictions et ne reçoivent aucun score, priorité scientifique ou provenance
de pollution.

#### Cool-down des parcours récents

Le planner applique `recent-cleaning-cooldown-v1` aux cibles situées à moins de
20 m d’une ligne GPS ou GPX exploitable d’une action publique approuvée,
terminée et datée. Une action dans les 30 jours opérationnels précédant le
calcul multiplie par 0,25 la contribution de priorité de la cible avant la
limitation du pool et la sélection. Cette fenêtre est une règle de priorisation
du planner ; elle ne prouve pas qu’une rue est durablement propre et ne modifie
ni `observed`, ni un snapshot ou une action historique. Les lignes
`operationalRoute` planifiées, les géométries absentes ou invalides et les
actions non validées ne créent aucune couverture.

`actionDate` ne porte pas d’heure canonique : une observation `observed` annule
le malus uniquement si son horodatage UTC tombe strictement après le jour
calendaire UTC de l’action : une observation le même jour ne suffit pas, et le
lendemain à 00:00 UTC constitue la première heure qui lève le malus. Le
multiplicateur réduit le score dans chaque famille et ne renverse pas la
priorité du planner pour `observed` sur `predicted`. La trace conserve, pour
chaque cible évaluée, la version de règle, la date d’action retenue, la
distance de correspondance et la décision `recently_cleaned_within_cooldown`
ou son motif de non-application.
Une source plafonnée ou contenant des lignes inexploitables est signalée
partielle ; une source indisponible ne produit aucun cool-down. Les snapshots
déjà générés restent immuables : cette règle ne s’applique qu’aux nouvelles
recommandations.

Le rendu public de la carte dessine les lignes des boucles avec leurs couleurs,
les secteurs et les passages planifiés explicitement marqués ; les arrêts
techniques du planner ne sont pas affichés comme étapes publiques. Une
géométrie de fallback reste visible mais porte son état estimé et son
avertissement fournisseur : elle ne devient pas un parcours piéton réseau
validé. Le nombre historique `plannerGroupCount` reste immuable, même après
suppression de toutes les boucles ; le nombre courant de boucles n’est jamais
présenté comme une répartition de bénévoles.

Le handoff et la création d’action transportent l’objet `operationalRoute`
avec le snapshot et la preuve serveur. Une modification partielle ou un
rafraîchissement qui ne fournit pas de nouveau parcours conserve les deux
boucles et leurs métadonnées ; seul un recalcul explicitement appliqué peut
remplacer la version active. La sélection ultérieure d’une trace GPS, GPX ou
manuelle reste une géométrie d’exécution distincte et n’efface pas le parcours
guidé planifié.

Dans le formulaire de pré-action, une recommandation valide est appliquée
directement au brouillon courant comme parcours prévu : elle ne crée pas une
action supplémentaire et ne déclenche pas de navigation. Le formulaire
conserve ensemble la géométrie opérationnelle, le contexte de calibration, la
preuve planner et les paramètres réellement soumis. Avant ce rattachement,
le client exige la correspondance exacte des géométries par groupe avec le
snapshot, selon le même contrat de provenance que le serveur ; un écart
laisse le brouillon inchangé. Les résultats d'une
requête invalidée ou d'un autre contexte ne sont pas appliqués. Une alternative
reste une comparaison jusqu'à son acceptation explicite. Les options et le
mode guidé du planner sont conservés dans le brouillon de l'action afin de
reprendre les réglages après rechargement; le stockage global des options du
planner est désactivé dans ce formulaire. La sauvegarde locale est signalée
séparément de l'application en mémoire, et la vérification cryptographique de
toute nouvelle preuve reste effectuée par le serveur.

La fixture d’intégration CI de référence utilise une origine commune au
Panthéon et au Jardin des Plantes, dix bénévoles répartis 5/5, aucun
signalement admissible et un budget utilisateur de 90 minutes (15 minutes
d’organisation, 30 minutes de déplacement maximal, 45 minutes de collecte
réservée). Elle vérifie les deux boucles lors de la génération, de l’affichage,
de l’export PDF, de la création et de la reprise d’action, puis lors d’un
recalcul explicitement appliqué. Cette fixture est déterministe et n’appelle
pas FOSSGIS/OSRM : toute validation du fournisseur réel reste une validation
réseau séparée, sans écriture dans les données de production.

L’export GPX de la surface itinéraire réutilise cette géométrie finale
`operationalRoute`, issue du handoff de `RouteRecommendationResponse`, et non
une proposition intermédiaire ou une ancienne prévisualisation. Le serializer
est pur et sans réseau : il conserve l’ordre exact des coordonnées, la
latitude/longitude et la topologie (boucle fermée ou parcours
`point_to_point` ouvert), tandis que les arrêts et repères sont ajoutés comme
waypoints sans modifier le track. Une géométrie `manual` reste exportable
lorsqu’elle est la géométrie finale disponible ; lorsqu'elle est planifiée et
exploitable, l'export ajoute au plus un waypoint `meetingPoint` projeté sur le
tracé si aucun point explicite n'est fourni, sans modifier les coordonnées du
track. Un import `gpx_import` conserve
ses coordonnées canoniques sans reroutage ni application de policy, mais son
export porte l’intention effective : un GPX marqué `planned` reste planifié et
ne peut pas devenir une observation par simple réimport ; un GPX non marqué
reste à qualifier. Une trace `observed` ne devient publique comme couverture
qu’après admissibilité et persistance de ses contributions indépendantes. Les
géométries estimées restent exportables et sont identifiées comme telles dans
le GPX.

Les nouvelles écritures utilisent exclusivement `operational-route-v1` dans le
champ JSONB existant `preparation_data`. Les anciennes valeurs
`preparationData.actualRoute` (`actual-route-v1`) restent lisibles et sont
normalisées à la lecture, avec priorité à `operationalRoute` si les deux clés
coexistent ; aucune migration destructive ni nouvelle table ou nouvel endpoint
n’est introduit.

### Version active et actualisation explicite

Pour une `pre_action` publiée et future qui possède un parcours, le même JSONB
porte aussi `routeVersioning` (`action-route-versioning-v1`). Sa version
`active` reprend la géométrie opérationnelle et la projection auditable du
snapshot : date et auteur d’application, paramètres effectivement utilisés,
groupes et bénévoles, préférence de collecte, versions moteur/modèles,
provenance et métriques disponibles. `history` ne contient que les versions
effectivement appliquées. Le contexte complet initial reste dans
`routeCalibrationContext` et n’est jamais remplacé par une actualisation.
Chaque version active porte une provenance serveur propre à cette application :
`server_verified` est réservé à une géométrie réseau non estimée, tandis qu’un
fallback reste `estimated`. La projection cartographique publique
`routeGeometryProvenance` n’est produite qu’à partir d’une version active
structurellement valide ; elle ne transporte ni la preuve HMAC ni un hash seul.
Une duplication peut reprendre la géométrie active comme hypothèse, mais ne
réutilise jamais la preuve de l’action source comme autorisation de création.

`Actualiser l’itinéraire` appelle exclusivement `POST /api/route/recommend`
avec les paramètres de la version active. Le résultat est une proposition
indépendante ; il n’écrit ni l’action ni sa géométrie avant la décision
`Conserver l’itinéraire actuel` ou `Utiliser le nouvel itinéraire`. Cette
dernière décision passe par la route d’application dédiée, conserve l’ancienne
version, garde le même `actionId` et met à jour la géométrie publique active.
Une proposition dont le snapshot est identique renvoie un état inchangé sans
créer de version artificielle. Le contrôle serveur limite ce mécanisme aux
actions futures publiées administrables ; les actions passées ne sont pas
modifiées.

Le panneau peut consulter `GET /api/actions/[actionId]/route-version` pour
produire une recommandation légère avant tout recalcul. Cette lecture compare
les participations `confirmed` aux bénévoles utilisés par la version active,
les horodatages des sources observées et le snapshot de prédiction réellement
retenu ; elle peut aussi signaler un budget incompatible avec le contexte
météo déjà capturé. Elle ne relance pas le planner et ne modifie jamais la
route. Un écart de participants ou une donnée plus récente devient seulement
une raison centralisée de recommandation. Le choix `Garder le groupe entier` /
`Diviser le groupe` fournit ensuite le `groupCount` au recalcul explicite,
sans partition côté interface. La version active reste inchangée jusqu’à
`Utiliser le nouvel itinéraire`. Un changement du nombre de participants
confirmés ou du découpage en groupes peut donc produire une nouvelle version,
mais les autres paramètres canoniques du planner restent stables pendant ce
refresh. Pour un parcours `territorial-guided`, l’application serveur autorise
uniquement la redistribution déterministe des `volunteerCount` des groupes
existants : type et version du mode, nombre et ordre des groupes, labels,
secteurs, passages ordonnés, budget et paramètres du planner restent strictement
identiques. Lorsqu’une redistribution est effective, les effectifs proposés
doivent être des entiers positifs, équilibrés selon le répartiteur canonique,
totaliser le nouvel effectif et correspondre au comptage `confirmed` lorsqu’il
est disponible. Toute modification effective de
l’effectif d’un groupe, y compris lors d’un total inchangé, exige ce comptage ;
une proposition guidée inchangée reste rejouable sans écriture artificielle.
Pour le mode guidé v1, qui peut omettre `volunteerCount` dans le mode, le serveur
utilise les effectifs fiables du snapshot ou de l’itinéraire actif ; sans preuve
exploitable d’une redistribution, il refuse conservativement la proposition.
Le mode guidé v1 conserve son absence de budget v2. L’application utilise une
concurrence optimiste sur `actions.published_at` et `actions.updated_at` et
refuse par `409` une proposition construite depuis un état devenu obsolète,
afin de ne pas écraser une modification concurrente de `preparation_data`.

**Limite de preuve R08 — `PARTIEL`.** Le test existant simule les écritures
concurrentes ; aucune preuve PostgreSQL réelle ne démontre encore le
compare-and-swap des deux horodatages. La réception complète de R09–R15 reste
également ouverte : les tests ciblés ne remplacent pas une réception intégrée
des parcours navigateur. Les campagnes E2E sont `SUSPENDED / NOT_RUN` selon la
gouvernance globale ; ce statut ne constitue pas un `PASS`.

Le flux de données est donc :

```text
cleanupWorkload → contexte historique → données terrain → readiness
→ artefact calibré versionné → estimation de durée
```

### Budget opérationnel

Le budget opérationnel est un contrat distinct et versionné :
`route-operational-budget-v3`. Il sépare toujours :

- `travelMinutes` : déplacement réseau ou estimation de fallback ;
- `actionMinutes` : durée estimée de l’action future, c’est-à-dire marche,
  ramassage, tri et pesée ; `serviceMinutes` reste un alias de lecture
  compatible ;
- `eventBudgetMinutes` : créneau utilisateur transporté par le champ historique
  `travelBudgetMinutes` tant que le contrat de requête n’est pas renommé ;
- `organizationMarginMinutes` : marge fixe de 15 minutes pour le dépôt des
  sacs, boire, le regroupement et les petites opérations de fin ; ce n’est pas
  une incertitude statistique ;
- `weather` : contexte météo opérationnel partagé, avec niveau de risque,
  raisons, règle/version, limite éventuelle, budget avant météo et budget
  limité ;
- `actionBudgetMinutes` : `eventBudgetMinutes - 15`, borné à zéro ; lorsque
  la règle météo canonique porte une limite, `eventBudgetMinutes` vaut
  `min(budget utilisateur, limite météo)` avant l’application de cette marge ;
- `totalMinutes` : `actionMinutes + 15`, uniquement lorsque la durée d’action
  est disponible ;
- `uncertaintyReserveMinutes` : diagnostic de l’estimateur, conservé pour la
  provenance mais jamais ajouté au budget ;
- `withinBudget` : conformité de la durée d’action au budget d’action, `null`
  lorsque l’une des deux valeurs est inconnue.

Le champ historique `travelBudgetMinutes` est donc interprété comme le créneau
total de l’événement dans le contrat v2. Le temps réseau reste une contrainte
interne et un diagnostic du trajet, retour au point de départ compris ; il ne
représente pas seul la durée réelle de l’action. Avec un estimateur calibré,
le planner compare le total `actionMinutes + 15` au créneau. Lorsque la
calibration est `data_insufficient`, le planner reste fonctionnel avec son
admission réseau historique : aucune route n’est supprimée uniquement parce
que la durée opérationnelle complète manque, et l’interface l’indique
explicitement.

Le planner et la partition multi-groupe reçoivent une dépendance explicite vers
l’estimateur de durée. Lorsqu’un artefact calibré est injecté, le coût
opérationnel incluant la branche de retour à l’origine peut devenir le coût
d’admission et d’équilibrage ; lorsqu’il est indisponible, le coût de
déplacement historique reste la seule contrainte. Chaque groupe porte son
propre contrat. Pour des groupes exécutés en parallèle, le créneau global est
`max(actionMinutes des groupes) + 15` : la marge organisationnelle n’est pas
répétée une fois par groupe. Le système ne fabrique pas de répartition de
bénévoles entre routes. Si seule la composition globale est disponible,
`balancedVolunteerCounts` conserve une allocation déterministe ; elle ne
prétend pas connaître la composition enfants/adultes/retraités de chaque
groupe. Une composition ou un effectif différent peut donc modifier la
proposition lorsque l’estimateur actif en tient compte.

La réponse serveur et la trace exposent séparément déplacement réseau, durée
d’action, marge, réserve diagnostique et créneau total. `trace.duration.totalMinutes`
reste `null` quand la durée d’action est inconnue ; le déplacement demeure dans
`networkMinutes` ou `estimatedMinutes`. Le frontend et l’export PDF affichent
les estimations utilisateur comme un intervalle au quart d’heure, sans
modifier la précision interne ni les calculs. La réserve d’incertitude n’est
jamais ajoutée ni fabriquée par le planner, l’API ou le client.
Le frontend affiche les budgets, durées, charges, allocations et états
`withinBudget` fournis par le serveur ; l’édition du brouillon local ne déclenche
aucune requête tant que l’utilisateur n’a pas demandé explicitement le calcul.

La readiness est structurelle, sans seuil statistique arbitraire. Elle vérifie
la couverture et la variation des déchets ordinaires et des mégots séparément,
la diversité des workloads, des types de lieu et des compositions bénévoles,
la couverture des snapshots planner, la dissociabilité de la charge et des
bénévoles, l’existence du bridge runtime historique et la possibilité d’une
validation indépendante. Ces indicateurs décrivent l’état du dataset ; ils ne
déclenchent pas à eux seuls l’activation d’un modèle.

### Dataset de calibration traçable

Le dataset de calibration est construit par action à partir de l’infrastructure
`route-calibration` existante. Une action approuvée et dotée d’un contexte
historique reste exploitable sur chaque axe disponible : `wasteKg = null`
n’exclut donc pas l’analyse des mégots, et l’inverse est également vrai. Les
valeurs absentes restent `null` et leur absence est portée par la qualité de la
ligne ; un zéro explicitement mesuré reste une observation disponible.

L’enveloppe produite porte `route-calibration-dataset-v1` pour versionner le
contrat de sélection, d’exclusion et de qualité du dataset. Cette version ne
désigne ni un jeu de données figé, ni une empreinte de dataset, ni un artefact
calibré : ces preuves ne sont disponibles qu’après constitution d’un jeu
admissible et validation indépendante.

REP-003 versionne ce contrat de dataset. La constitution de données
d’observation admissibles, leur comparaison à un protocole planner vs
organisateur indépendant et toute validation empirique relèvent de REP-004 ;
aucune campagne ni observation n’est créée par ce lot.

Chaque ligne conserve, lorsque ces éléments existent, le snapshot planner
original, le `operationalRoute` prévu et mutable, les distances recommandée et
opérationnelle prévue, le
type de lieu, la durée totale de l’action, les mesures ordinaires et mégots,
leurs méthodes/provenances, ainsi que les versions de contrat. La durée
`duration_minutes` est la durée réelle couvrant la marche, le ramassage, le
tri et la pesée. Les quatre composantes ne sont pas séparées dans le contrat
actuel : elles restent donc inconnues individuellement au lieu d’être
inventées.

Les bénévoles sont conservés sous leurs trois catégories sources
(`childrenCount`, `adultCount`, `retiredCount`). `participantsCount` reste le
nombre réel de personnes. `effectiveVolunteerUnits` est une dérivation
distincte, calculée par la règle versionnée `effective-volunteer-units-v1`
(`1 adulte`, `0,5 enfant`, `0,5 retraité`) ; elle ne remplace jamais les
catégories dans le dataset scientifique. Une action historique qui ne possède
que `volunteersCount` conserve ce nombre comme participation historique, avec
les catégories et les unités effectives à `null`.

La readiness reste `data_insufficient` tant que les données ne permettent pas
une calibration défendable. Le diagnostic expose le nombre d’échantillons, la
couverture de chaque axe, les diversités observées, la couverture des snapshots
et les raisons de l’insuffisance. Il n’invente ni seuil scientifique, ni
mesure, ni provenance. Tant qu’un artefact versionné n’a pas été validé
indépendamment et activé explicitement, aucune durée calibrée n’est produite.

Les états à distinguer sont :

- `CURRENT` : contrat, contexte historique et collecte future sont actifs ;
- `DATA_INSUFFICIENT` : les données actuelles ne permettent pas d’activer un
  modèle numérique ;
- `FUTURE CALIBRATED` : un artefact versionné pourra fournir minutes et
  incertitude après validation indépendante.

Avec `DATA_INSUFFICIENT`, cette infrastructure ne modifie ni le ranking ni le
planner existants et ne crée pas de migration : le champ JSONB
`preparation_data` existant suffit. Le chemin `CALIBRATED` est activé uniquement
par injection explicite d’un artefact versionné et validé.

À entrées identiques et à données snapshotées identiques, l’ordre de sélection
est déterministe. Le frontend affiche le résultat et sa trace ; il ne recalcule
pas la logique du planner.

## 7. Explicabilité

La trace d’itinéraire doit permettre de relier la proposition à ses données et
à ses décisions. Elle documente notamment :

- la version du moteur et le mode de planification ;
- l’origine, les paramètres demandés et les candidats considérés ;
- les arrêts retenus et leur ordre ;
- la distinction entre les sélections historiques du planner et les arrêts
  réellement routés après exclusion, budget ou réconciliation ; les arrêts
  observés ajoutés par enrichissement restent reliés à leur preuve validée et
  à l'audit d'enrichissement, sans sélection prédictive inventée ;
- les évaluations, le coût de déplacement et le budget consommé ou restant ;
- les exclusions et les candidats incompatibles avec les contraintes ;
- les risques déchets et mégots, leurs composantes, leur confiance, leur
  provenance et leurs éventuels gaps ;
- `pollutionPriority`, `volunteerAdditionality` et
  `finalPlannerContribution`, pour les candidats observés comme prédits ;
- la nature des surfaces et la complexité géométrique, la couverture
  municipale documentée ou estimée, la fréquence lorsqu’elle existe, la
  confiance des signaux et les éventuels malus d’intervention programmée ;
- l’aptitude bénévole et l’état de sécurité géographique ; une prédiction sans
  sécurité explicite n’est pas admise comme cible bénévole ;
- la distance au corridor, le détour et la contribution à l’admission d’une
  zone prédite ;
- `coverageGain` et les métriques `multiRoute` finales décrivent uniquement les
  candidats effectivement routés et utilisent `finalPlannerContribution`
  lorsqu'elle existe ; les métriques historiques de sélection restent
  distinctes ;
- le fournisseur de routage, le mode `network` ou `fallback`, les estimations,
  les avertissements et les approximations.

Pour un itinéraire multigroupe, la surface agrège la provenance de chaque
groupe : `network` pour un routage réseau intégral, `fallback` pour une
estimation intégrale, et un état mixte lorsque les groupes combinent les deux.
Les distances et durées cumulées ne sont jamais qualifiées de mesure réseau
intégrale lorsque l’un des groupes est en fallback.

Les libellés d’interface doivent respecter les statuts suivants :

- `observed` ou **observé** : preuve terrain disponible ;
- `predicted` ou **prédit** : risque ou pression estimée par le modèle ;
- **décision du planner** : sélection, ordre ou exclusion sous contraintes ;
- **résultat du fournisseur de routage** : géométrie et mesures réseau
  retournées ;
- **estimation/fallback** : résultat dégradé explicitement identifié.

La surface `Comprendre cet itinéraire` restitue cette trace. Elle ne fabrique
pas un texte justificatif séparé des calculs réels et ne convertit pas un score
de risque en probabilité de trouver des déchets sans calibration statistique
appropriée.

Le contrat versionné `route-cleanup-workload-v1` sépare la preuve de charge selon
deux axes : `ordinaryWaste` et `cigaretteButts`. Pour une cible observée, une
catégorie bénévole éligible prouve uniquement une présence (`presence_only`) ;
elle ne prouve ni une quantité ni un niveau de pression. Pour une cible
prédite explicitement sûre, les axes conservent les risques natifs 0–100 et la
confiance existante du modèle (`relative_estimate`). Une donnée absente est
`unavailable` et une cible non sûre est `excluded`.

Ainsi, `présence observée ≠ quantité`, `risque prédit 0–100 ≠ quantité
physique` et `cleanupWorkload ≠ durée de collecte`. La calibration temporelle
reste une évolution future : le workload n'est converti ni en kilogrammes, ni
en nombre d'objets, ni en minutes.

## 8. Dégradations et données manquantes

Les règles de lecture sont les suivantes :

- `null` n’est pas zéro ;
- l’absence d’une source n’est pas l’absence de pollution ;
- l’absence de couverture municipale documentée n’est pas l’absence de
  nettoyage ;
- une source partielle produit un état partiel, pas une certitude complète ;
- une origine approximative, une distance estimée et un trajet de fallback
  doivent être identifiables ;
- une prédiction ne devient jamais une observation ;
- l’absence de couche prédictive ne doit pas empêcher le planner observé de
  fonctionner ;
- une zone prédite obsolète, partielle ou indisponible doit dégrader
  explicitement l’état de la recommandation selon le contrat courant.
- une prédiction sans preuve explicite de sécurité géographique est exclue du
  planner bénévole ; une sécurité inconnue ne peut pas augmenter son
  additionnalité ;

Les distinctions suivantes sont contractuelles :

```text
geometry proxy ≠ municipal coverage
prediction ≠ observation
additionality ≠ preuve d’absence de nettoyage municipal
planner decision ≠ mesure terrain
```

Un fallback permet de continuer avec une information moins précise lorsque le
contrat le prévoit. Il n’autorise pas à inventer une source, une preuve terrain
ou une couverture réseau.

## 9. Capacités actuelles

Le socle actuellement présent sur `main` comprend :

- les candidats observés et les candidats prédits, conservés dans des familles
  distinctes ;
- le modèle `urban-pressure-model`, qui produit séparément un risque prédit de
  déchets diffus et un risque prédit de mégots, avec leur provenance,
  explicabilité et état de confiance lorsqu’ils sont disponibles ;
- l’intégration bornée de ces zones prédites au pool du planner, sans créer de
  signalement observé artificiel ;
- la pression événementielle et les modes `planningMode` libre,
  event-centered et `territorial-guided`, avec ancrage ou waypoints guidés et
  trace ; les passages guidés sont exposés comme `plannedWaypoints`, séparés
  des `stops` scientifiques ;
- le snapshot `municipal-cleaning-serviceability`, chargé hors requête et
  consommé par `volunteerAdditionality` ;
- le calcul de `volunteerAdditionality`, sa pondération bornée dépendante de la
  confiance et sa contribution distincte au classement du planner ;
- la séparation explicite de `pollutionPriority`,
  `volunteerAdditionality` et `finalPlannerContribution`, avec exclusion des
  prédictions sans sécurité explicite du planner bénévole ;
- la trace et la surface `Comprendre cet itinéraire`, qui exposent la
  pollution, l’additionnalité, la couverture, la complexité, la sécurité et la
  confiance sans recalcul côté frontend ;
- le routage réseau et les fallbacks explicitement identifiés.

Les risques et pressions restent des estimations. Ils ne sont ni des
observations de terrain ni des probabilités calibrées de trouver des déchets.
Le mode event-centered ne transforme pas un événement en observation de
pollution ; il ajoute un contexte d’ancrage traçable à la décision du planner.
Le mode territorial guidé ne transforme pas un waypoint en observation ou en
priorité scientifique : il trace uniquement un passage demandé, dans son
secteur déclaré, avec l’origine commune du groupe.

## 10. Fondations et intégrations en cours

### Contexte météo horaire du créneau

Le planner peut recevoir un contexte de prévision Open-Meteo pour un lieu et
un créneau local en heure de Paris. Le client partagé
`apps/web/src/lib/weather/open-meteo-client.ts` est la seule couche qui
construit et exécute les appels Open-Meteo : il applique un timeout de 8
secondes et un cache mémoire borné à 32 requêtes pendant 5 minutes. Une
génération logique du planner effectue au plus une récupération météo ; elle
ne déclenche jamais de lecture par arrêt ou par groupe. L’horizon utilisé par
le contexte planner est de 16 jours ; au-delà, la météo est explicitement
indisponible plutôt que remplacée par une valeur fictive.

Le contrat `planner-weather-snapshot-v1` conserve le provider, la date de
récupération, les coordonnées, la fenêtre couverte, les points horaires et
une synthèse déterministe. Pour la synthèse : température et température
ressentie sont des moyennes des valeurs connues, les précipitations sont
additionnées, la probabilité de pluie et le vent/les rafales prennent le
maximum, et le code météo est le mode (égalité départagée par le code le plus
bas). Une valeur absente reste absente ; elle n’est jamais remplacée par zéro.

Si le créneau est absent, invalide, hors de l’horizon de prévision ou si
Open-Meteo est indisponible, `weatherStatus` vaut `unavailable`. Ce statut est
fail-soft : la route est tout de même générée. La prévision est copiée dans
la trace et le snapshot planner au moment de la génération. Elle décrit ce
que CleanMyMap savait alors et ne constitue pas une observation météo de
l’action réalisée.

La source canonique des règles opérationnelles est
`apps/web/src/lib/weather/ops-weather.ts`, version
`weather-operational-rules-v1`. Elle conserve les seuils existants et les
durées indicatives déjà affichées : orange jusqu’à 90 minutes, rouge jusqu’à
45 minutes ; vert ne porte aucune limite opérationnelle. Le planner dérive un
niveau et des raisons sur la fenêtre horaire complète, sans remplacer une
valeur absente par zéro.

Lorsqu’une limite existe, elle ne touche qu’au temps opérationnel disponible :

```text
weatherLimitedEventMinutes = min(eventBudgetMinutes, weatherOperationalLimit)
actionBudget = weatherLimitedEventMinutes - 15 min
```

Le même contexte météo est transmis à tous les groupes simultanés, mais la
conformité du budget est recalculée séparément pour chaque route. La météo ne
modifie jamais `networkTravelMinutes`, la distance réseau,
`cleanupWorkload`, une vitesse de marche ou une vitesse de collecte. Aucun
coefficient météo n’est appliqué.

Si la météo est indisponible, hors horizon ou incomplète, le comportement reste
nominal : aucune limite fictive n’est appliquée et la trace porte explicitement
le statut `fallback`, la raison et le snapshot utilisé. La météo observée
pendant l’action relève d’un futur lot de calibration distinct.

Les fondations suivantes bornent la capacité actuelle sans devenir des
affirmations métier supplémentaires :

- le snapshot `municipal-cleaning-serviceability` est versionné et chargé
  localement ; il n’est pas rafraîchi en temps réel pendant chaque calcul et
  sa couverture reste partielle ;
- les fréquences municipales et les opérations programmées ne sont utilisées
  que lorsqu’elles sont documentées dans le snapshot ou le contexte fourni ;
- les proxies géométriques, la complexité de surface et l’accessibilité
  mécanisée ne mesurent pas une tournée municipale ;
- la disponibilité d’un événement, d’une preuve municipale ou d’une preuve de
  sécurité dépend de la complétude du snapshot et du contrat d’entrée.

Une difficulté d’accès mécanique ou une inférence géométrique ne peut donc pas
être lue comme une absence de nettoiement municipal.

## 11. Évolutions futures

Les extensions suivantes restent explicitement futures dans le périmètre
actuel :

- l’utilisation de la météo pour modifier le ranking, la durée estimée, la
  géométrie ou les vitesses ; la seule réduction disponible concerne la limite
  opérationnelle canonique décrite ci-dessus ;
- la durée d’intervention et l’estimation du temps de nettoyage, qui ne sont
  pas encore calibrées par `route-cleanup-workload-v1` ;
- une allocation détaillée des catégories de bénévoles par groupe, lorsque
  cette information n’a pas été fournie au planner.

Ces évolutions devront conserver la séparation entre observation, prédiction,
décision du planner et résultat du routage. Toute modification de contrat ou
de sémantique publique devra être documentée et versionnée avant d’être
exposée comme une capacité disponible.

Références détaillées : [modèle de risque parisien](paris-pressure-risk-model.md),
[intégration des risques prédits](route-predicted-risk-integration.md) et
[serviceabilité du nettoiement municipal](paris-municipal-cleaning-serviceability.md).

## Références de navigation

- [Créer un itinéraire](/sections/route)
- [Méthodologie de la carte d’actions](../product/methodologie-carte-actions.md)
- [Retour à la section de méthodologie](/methodologie#methodologie-itineraire)
