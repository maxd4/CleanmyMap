# Méthodologie

```capture-plan
{"sessionProfile":"anonymous","views":[
{"id":"legacy-indicateurs-impact-terrain","kind":"url-state","query":{},"anchor":"#indicateurs-impact-terrain","expectedRole":"anonymous","dom":{"selector":"#indicateurs-impact-terrain","attribute":{"attribute":"id","contains":"indicateurs-impact-terrain"},"text":"Indicateurs impact terrain","panel":{"selector":"#indicateurs-impact-terrain"}}},
{"id":"legacy-methodologie-itineraire","kind":"url-state","query":{},"anchor":"#methodologie-itineraire","expectedRole":"anonymous","dom":{"selector":"#methodologie-itineraire","attribute":{"attribute":"id","contains":"methodologie-itineraire"},"text":"Méthodologie itinéraire","panel":{"selector":"#methodologie-itineraire"}}},
{"id":"legacy-modes-affichage","kind":"url-state","query":{},"anchor":"#modes-affichage","expectedRole":"anonymous","dom":{"selector":"#modes-affichage","attribute":{"attribute":"id","contains":"modes-affichage"},"text":"Modes affichage","panel":{"selector":"#modes-affichage"}}}
]}
```

- **Route** : `/methodologie`
- **Accès runtime** : `public-visible`
- **Famille** : Cartographie & Impact
- **Exception page-family** : `methodologie-impact`
- **Palette runtime actuelle** : red
- **Revalidation** : `86400 s`
- **Source principale** : `apps/web/src/app/(app)/methodologie/page.tsx`
- **Source du contenu** : `apps/web/src/components/sections/rubriques/methodologie-page-client.tsx`

## Contenu public

La page publique présente :

- comment CleanMyMap mesure son impact ;
- quelles données sont utilisées ;
- quels coefficients et proxys sont appliqués ;
- comment les coûts techniques et quotas sont suivis ;
- quelles limites accompagnent les chiffres ;
- comment lire la carte d’actions, sa pollution constatée, sa pollution projetée et ses sources.
- comment CleanMyMap transforme ses données disponibles en itinéraire proposé, sans confondre observations, prédictions, décision du planner et résultat de routage.
- comment les modes d’affichage modifient la présentation sans modifier les fonctionnalités, permissions ou données.

La page ne présente pas de comparaison cartographique expérimentale, de fonctionnalité en cours
de développement ni de promesse de fonctionnalité future. Les textes affichés décrivent uniquement
les calculs, les sources, les limites et l’infrastructure effectivement suivis.

Le panneau de collecte V2 sépare le nombre entier de mégots collectés, leur
répartition hypothétique entre filières, le traitement conditionnel selon les
scénarios exploratoires 30/60/90 %, l'éventuel bénéfice carbone fournisseur,
le proxy de pollution hydrique potentielle et l'eau ACV. Le proxy et sa version
proviennent de `IMPACT_PROXY_CONFIG`; il ne représente ni eau consommée ni eau
dépolluée. Le facteur fournisseur de 0,0035 kg CO₂/mégot est visible seulement
après sélection explicite d'une filière spécialisée compatible et acceptation
de la comparaison CO₂/CO₂e. Les études toxicologiques pédagogiques sont
qualifiées par leur périmètre et ne produisent aucun score universel, ni
coefficient d'eau dépolluée; les valeurs ne s'appliquent pas aux sachets de
nicotine.

## Structure runtime par navigation

La page rend un onglet par bloc effectivement retourné par
`getNavigationSpacesForProfile`, dans l’ordre runtime (cinq familles courantes).
Seul l’onglet actif est visible ; Cartographie & Impact est sélectionné par défaut.
Le corpus reste exhaustif indépendamment du mode d’affichage et respecte le
profil courant, avec fallback anonyme `benevole`. Aucun bloc ou route hors
navigation primaire n’est ajouté artificiellement.

Un accordéon par rubrique reste fermé par défaut. La barre de commandes
persistante de l’onglet actif permet de tout ouvrir, tout fermer, revenir au
début de l’onglet ou atteindre sa fin. Les opérations groupées ne changent
que les accordéons principaux de la famille sélectionnée ; les divulgations
internes conservent leur fonctionnement propre. Les ouvertures individuelles
sont conservées au changement d’onglet. Les ancres historiques sélectionnent
automatiquement la famille et ouvrent la rubrique cible, puis la font défiler
à l’écran. Les onglets et commandes sont utilisables au clavier.

Les contenus existants restent associés à leur `routeId` :

- `map` : lecture cartographique, scores, couleurs, géométries et limites ;
- `new` : préparation, mesures et itinéraire, avec lien vers le contrat de création ;
- `reports` : KPI Impact terrain, proxys, historique et accès canoniques aux vues Rapports ;
- `methodologie` : règles transversales, modes, versionnement, transparence,
  explications et sources d'empreinte IA. Le calcul et l'import interactifs
  sont accessibles dans `/reports?tab=empreinte-ia`.

La lecture interactive des quotas est portée par `/reports?tab=quotas` ;
Méthodologie conserve la documentation, les sources et l'ancre historique
`#quota-services`, sans présenter de second tableau interactif.

Les rubriques qui n’avaient pas de contenu reçoivent une introduction
documentaire localisée (FR/EN) distinguant données utilisées, méthode et
limites, avec lien vers l’owner documentaire et la rubrique. Il ne s’agit pas
de nouveaux calculateurs, coefficients ni d’une certification. Toute méthode
spécifique non documentée est explicitement signalée. Les autorisations des
rubriques restent contrôlées par leurs propres contrats.
Le registre fournit 16 fondations FR/EN pour les rubriques ciblées, sans
remplacer les quatre sections riches déjà portées par leurs owners existants.

### Explications du formulaire d’action

La rubrique `new` expose en FR/EN les dix sujets d’explication transférés du
formulaire : mégots (mesures, lots, conversions et provenance), déchets et tri,
jauges et comparaisons, participants/école/présence, localisation GPS/GPX,
durée et créneau, préparation/matériel/sécurité, identité/accès/inscriptions,
puis relecture et confirmation. Les règles détaillées restent dans le protocole
scientifique, la méthodologie de la carte d’actions, le contrat d’action et la
fiche canonique du formulaire ; cette page ne recopie pas les formules.

Le transfert concerne uniquement les explications : labels, unités, valeurs,
statuts, validations, avertissements, alertes de sécurité, contrôles d’accès et
confirmations de saisie restent dans le formulaire. Aucun payload, calcul,
permission ni contrat de persistance n’est modifié.

La barre de quatre commandes reste limitée aux rubriques de l’onglet actif.
Elle est masquée tant que le bandeau de consentement cookies est affiché, puis
redevient disponible après le choix de consentement ; elle n’intercepte donc
pas la bannière. Les commandes restent bornées au contenu de la page et ne
recouvrent pas son pied de page.

La documentation de la page doit également orienter vers la méthodologie spécifique de la carte d'actions :

`documentation/product/methodologie-carte-actions.md`

## Section canonique — Indicateurs Impact terrain 2026

La page conserve l’ancre `/methodologie#indicateurs-impact-terrain` dans l’accordéon Rapports d’impact.
Cette section documente les six KPI présents sur la surface Impact terrain :

- Déchets récoltés ;
- Mégots retirés ;
- Bénévoles mobilisés ;
- CO₂e évité ;
- Eau préservée ;
- Économie de voirie.

Chaque bloc suit le même contrat pédagogique : donnée terrain mesurée ou
déclarée, agrégat, résultat ou proxy calculé, conversions pédagogiques,
formule runtime, hypothèses/références et limites. Une conversion pédagogique
ne modifie jamais la donnée source et un proxy ne doit pas être présenté comme
une mesure instrumentale.

Le contrat public des six KPI (structure, ordre, labels, unités, formatage et
classification terrain/proxy) est porté par
`apps/web/src/lib/impact/public-impact-kpis.ts`. Les calculs réutilisent la
source domaine
`apps/web/src/lib/impact/impact-terrain-2026.ts`, avec les références de
conversion centralisées dans
`apps/web/src/lib/impact/impact-terrain-2026-constants.ts`. Elle compose les
définitions et les formules affichées à partir des facteurs runtime de
`apps/web/src/lib/gamification/progression/impact-proxy-config.ts`. Le moteur d’impact, les
agrégats publics et les futurs consommateurs de méthode doivent réutiliser ce
domaine ; la page `/methodologie` ne devient pas une source de calcul.

### KPI 1 — Déchets récoltés

La donnée terrain est la masse de déchets récoltés en kilogrammes. Le runtime
retient, par action, la masse déclarée ou détaillée disponible ; lorsqu’il doit
recourir au signal mégots, il réutilise la masse canonique qualifiée décrite
ci-dessous. Les actions éligibles sont ensuite additionnées.

Les conversions pédagogiques sont :

```txt
sacs_50L = déchets_kg / 5
Vélib_mécaniques = déchets_kg / 20
```

Les valeurs `5 kg / sac de 50 L` et `20 kg / Vélib' mécanique` sont des
références méthodologiques CleanMyMap, centralisées dans le domaine Impact
terrain 2026. Elles servent uniquement à donner un ordre de grandeur : elles
ne mesurent ni le volume réellement utilisé, ni le poids d’un vélo particulier.

### KPI 2 — Mégots retirés

Le contrat conserve séparément le nombre, la masse et le volume des mégots :
`cigaretteButtsCount`, `cigaretteButtsMassKg` et
`cigaretteButtsVolumeLiters`. `NULL` signifie non mesuré et `0` signifie zéro
explicitement observé pour chaque mesure. Le runtime conserve exactement les
trois états disponibles : `propre`, `humide` et `mouille` (affichés « Propre »,
« Humide » et « Mouillé »). Aucun quatrième état n’est créé.

La masse ou le nombre dérivé réutilise `BUTTS_PER_KG_REFERENCE` et
`CONDITION_WEIGHT_FACTORS` :

```txt
masse_qualifiée_kg = somme(mégots_état × grammes_par_mégot_version / 1000)
masse_estimée_kg = masse_qualifiée_kg + masse_non_qualifiée_kg
```

La qualification est comptée uniquement lorsque l’état est réellement présent
dans les métadonnées de l’action. Les mégots historiques sans qualification ne
sont pas attribués arbitrairement à `propre`, `humide` ou `mouille` ; ils sont
signalés séparément comme non qualifiés. Chaque mesure porte une provenance
(`counted`, `measured`, `weight_converted`, `volume_converted`, `estimated` ou
`unknown`) et la conversion masse ↔ nombre porte sa version. La version courante
`impact-terrain-2026-butts-mass-v3` utilise `0,22 g/mégot` propre/sec et
`0,50 g/mégot` humide et `0,90 g/mégot` mouillé, ce dernier étant un proxy
théorique provisoire et non une mesure universelle ;
`cleanmymap-butts-volume-v1` reste à `600 mégots/L`. Les valeurs sont des ordres
de grandeur variables, non une densité universelle. Une mesure brute n'est jamais
remplacée par son dérivé et une mesure historique n'est jamais recalculée avec
la version courante. La conversion pédagogique de distance
reste : `distance_m = mégots × 0,025`, soit un repère de 2,5 cm par mégot. Ce
repère ne modifie ni le compteur ni la masse canonique.

Le résultat public structuré préparé pour les futurs consommateurs est exposé dans
`apps/web/src/lib/impact/impact-terrain-2026-results.ts` et comprend les
équivalences déchets, la répartition non nulle par état, la masse estimée
canonique, la part non qualifiée et la distance pédagogique. La RPC reste
bornée et transmet uniquement les compteurs qualifiés nécessaires ; elle ne
charge pas le corpus d’actions dans le runtime web.

Les effets environnementaux ou sanitaires des mégots ne sont pas enrichis par
des citations non vérifiées dans ce lot. Les références affichées restent les
références runtime et les références méthodologiques déjà présentes dans le
domaine.

### KPI 3 — Participants

Le résultat principal est `participantsTotal = somme(volunteersCount)` sur le
périmètre public canonique. La répartition `actionDistribution` classe chaque
action éligible une seule fois : une action spontanée est dérivée de son nombre
de participants (`Solo`, `Duo`, `Trio`, `Quatuor`, `Quintet`, `Sextet`, etc.) ;
les autres actions utilisent leur `organizerType` (`Entreprise`, `Association`,
`Association étudiante`, `Collectif`, `Autres`). Le nom d’une structure ne sert
jamais de catégorie statistique et une donnée legacy sans type exploitable tombe
dans `Autres` avec un warning administratif, sans modifier l’action d’origine.

L’agrégation d’accueil porte uniquement la répartition contextuelle et
`totalDurationMinutes`/`totalDurationHours`; le contrat KPI public reste dans
`apps/web/src/lib/impact/public-impact-kpis.ts`. La durée est additionnée par
action, sans multiplication par le nombre de participants.

### KPI 4 — CO₂e évité

Le terrain fournit une masse de déchets retenue ; le résultat CO₂e reste le
proxy runtime existant :

```txt
CO₂e_kg = totalWasteKg × co2KgPerWasteKg
CO₂_g = CO₂e_kg × 1000
km_voiture = CO₂_g / 142
part_vol_Paris_NY = CO₂_g / 1 000 000
part_Paris_Moscou_voiture = CO₂_g / (2 840 × 142)
```

Les distances et parts de trajet sont des conversions pédagogiques, non une
mesure d’émissions évitées. Les références `142 g/km`, `1 000 000 g` et
`2 840 km` sont centralisées dans le domaine Impact terrain 2026 et réutilisées
par les résultats publics.

### KPI 5 — Eau préservée

Le terrain fournit un nombre de mégots ; le résultat est explicitement un
proxy de potentiel, et non une mesure directe d’eau traitée ou économisée :

```txt
eau_L = totalButts × 500
piscines = eau_L / 2 500 000
années = eau_L / 55 000
```

Les références `500 L/mégot`, `2 500 000 L/piscine olympique` et
`55 000 L/an/personne` sont centralisées dans le même domaine. Les conversions
servent à lire un ordre de grandeur et ne modifient pas le résultat source.

L’agrégat public et le résultat méthodologique sont donc cohérents : les
participants, la répartition des actions, le CO₂e et l’eau sont calculés à
partir du même périmètre public borné. Les six KPI sont documentés ici sans
injection dans les bulles `i` de la homepage dans ce lot.

### KPI 6 — Économie de voirie

Ce KPI conserve deux approches méthodologiques distinctes, sans fallback
silencieux ni moyenne entre elles :

```txt
economie_dechets = wasteKg × 1,5 €
heures_action = somme(durationMinutes) / 60
economie_temps = heures_action × 12,31 €
economie_min = min(economie_dechets, economie_temps)
economie_max = max(economie_dechets, economie_temps)
```

La valorisation par le temps compare une heure d’action bénévole à une heure
de travail humain consacrée à une tâche équivalente. Elle utilise `12,31 €/h`,
référence méthodologique CleanMyMap. Cette valeur n’est pas qualifiée de SMIC
légal brut 2026, aucune source primaire vérifiable correspondante n’étant
déposée dans ce contrat.

La valorisation par la masse utilise `1,5 €/kg`, soit `1 500 €/tonne`. La masse
retirée est un proxy du service rendu en matière de collecte, logistique,
transport, traitement et orientation vers les filières. Les repères pédagogiques
peuvent situer l’ordre de grandeur autour de `900 €/tonne`, ou autour de
`1 000–1 500 €/tonne` pour certains déchets diffus ou nécessitant un traitement
spécifique. Ces chiffres ne sont attribués ni à l’ADEME ni à une autre
organisation dans ce contrat.

Le résultat public expose séparément l’estimation par la masse, l’estimation par
le temps, puis la borne basse et la borne haute : `entre X € et Y €`. Il s’agit
d’une estimation méthodologique, pas d’une dépense comptable réellement
économisée euro pour euro, d’une facture évitée ou d’une valorisation
contractuelle. La durée cumulée n’est jamais multipliée par `volunteersCount` :
le calcul porte sur des heures d’action, pas des personnes-heures.

La source domaine commune est réutilisée par l’agrégat public, les calculateurs
d’action, le portail sponsor, l’apprentissage et les rapports. La façade
legacy `euroSaved` reste explicitement une valeur par la masse pour les exports
et consommateurs historiques qui en dépendent ; elle ne remplace pas les
quatre valeurs détaillées du contrat `streetCleaningSavings`.

Les résultats dynamiques et les nouveaux agrégats homepage ne sont pas injectés
dans les bulles i dans ce lot. Le temps total des actions reste un agrégat
canonique séparé, disponible pour l’évolution de l’économie de voirie ; il ne
remplace pas la formule runtime actuelle dans cette section.

## Modes d’affichage

La page expose la section ancrée `/methodologie#modes-affichage`, qui reprend
la définition canonique des trois modes :

- **Exhaustif** : Expérience CleanMyMap complète.
- **Minimaliste** : Allez droit au but sans contenu superflu
- **Sobre** : Adaptez le rendu visuel pour réduire la fatigue visuelle et cognitive sans modification du contenu.

Dans les trois cas, le mode change la présentation, jamais les fonctionnalités,
permissions ou données. La source normative est
[`DISPLAY_MODES_CANONICAL.md`](../../../../design-system/DISPLAY_MODES_CANONICAL.md).

## Données chargées

La page tente de charger :

```txt
services d'infrastructure
snapshots d'impact
totaux CO2e proxy
statistiques GitHub du dépôt
dates de génération et de lancement
```

La page publique ne consomme que le dernier snapshot mensuel d’impact valide et
persisté ; un snapshot incompatible avec la version de la formule est traité
comme absent. Le snapshot du mois précédent reste servi si le cron du mois
courant échoue. La génération live des signaux opérationnels est séparée du
rendu public et reste réservée aux parcours serveur, admin ou cron prévus à cet
effet. Aucun KPI, graphique ou tooltip de la section Impact terrain ne recalcule
localement une équivalence.

Le cron mensuel Impact terrain publie ce snapshot depuis un état incrémental
maintenu par les mutations de `public.actions` : les insertions, modifications,
changements d’éligibilité et suppressions appliquent un delta à la projection
par action et aux compteurs décrémentables. Lorsque la fenêtre glissante avance,
les contributions sorties des 365 jours sont soustraites sans rescanner les
actions inchangées. Le paramètre `force` republie l’état incrémental du mois ;
il ne déclenche pas une reconstruction complète. Le paramètre exceptionnel
`rebuild=true` est réservé à la première initialisation, à une évolution de
méthodologie ou à une réparation contrôlée et peut réutiliser la RPC complète
comme oracle de vérification.

En l’absence de snapshot valide, ou si Supabase échoue sans snapshot relisible,
la page affiche « Données d’impact indisponibles » avec les valeurs vides
prévues ; cette indisponibilité ne doit pas rendre la page entière inutilisable
et aucun calcul de secours n'est lancé. Les chiffres publics peuvent donc avoir
jusqu'à environ un mois de décalage. `generatedAt` et la version méthodologique
du snapshot sont affichés avec les KPI lorsque disponibles. Le bloc d'empreinte
technique reste explicitement séparé des KPI d'impact terrain.

## Palette

Le runtime actuel résout explicitement la variante rouge :

```txt
METHODOLOGIE_FAMILY
backdropToneKey = red
hero = red
card = CARTO_IMPACT_RED_CARD
```

Le présent fichier suit le code actuel et le rendu rouge de la page.

## Point d'entrée

La page est accessible depuis les surfaces de Cartographie & Impact, notamment la carte.

## Référence carte d'actions

Le score affiché par défaut est l'historique de l'action. La coloration propose Maximum, Moyenne, Mégots et Déchets; la case optionnelle de projection du jour ne s'applique qu'à Maximum avec la référence globale. Une observation quantitative admissible plus récente remplace la projection et fournit son statut, sa date et sa provenance. La fiche documente aussi la séparation Actions / Trash Spotter, le fallback de modèle `S_post = 0`, les mesures post-action réelles, la calibration locale et la grammaire géométrique.

La fiche détaillée est [la méthodologie produit de la carte d'actions](../../../../product/methodologie-carte-actions.md).


## Méthodologie de création d’itinéraire

La page expose aussi la section ancrée
`/methodologie#methodologie-itineraire`, distincte de la méthodologie de la
carte d’actions. Elle présente les cinq étapes pédagogiques : données
d’entrée, candidats, priorisation, contraintes du planner, puis itinéraire
final et explicabilité.

La première documentation associée est
[la méthodologie de création d’itinéraire](../../../../product/methodologie-itineraire.md).
Elle ne détaille pas encore les formules, pondérations ou coefficients du
moteur.


## Empreinte IA et scénarios de collecte

Les méthodes EcoLogits et CleanMyMap sont séparées. Dans CleanMyMap, les données
par requête explicitement identifiée précèdent les imports agrégés; sessions,
tours et réponses avec outils ne valent pas une inférence physique. Le proxy
agrégé conserve les hypothèses de distribution. L'export individuel est local,
expurgé et non persisté; consulter le protocole scientifique pour la formule,
les champs et les limites.

Le registre de traitement annexe distingue ordures résiduelles additionnelles, autres flux non recyclés, refus potentiels avant traitement et pertes après traitement. Les scénarios Paris/France, émissions induites, valorisation énergétique et suivi avant/après des déchets sont indépendants du bénéfice BNR et du bilan net contre abandon (NA). Voir le protocole scientifique.

Les références territoriales distinguent recyclage global, captage, sortie du tri et part dirigée au recyclage, avec leurs périmètres et années. Le ratio d’ordures résiduelles additionnelles est modifiable et alimente les flux V2 et les graphiques, hors mégots; aucun crédit BNR ne provient de l’incinération. Voir le protocole scientifique pour les hypothèses et limites.

Le calculateur affiche les contributions climatiques indicatives et la référence
France à kWh site constants pour toute estimation cloud qualifiée, même si la
région attribuable reste inconnue. Le catalogue des offres cloud distingue
pays et région déclarés. Le graphique de recyclage réutilise les flux V2 et les
fractions éditables; son classement n'est pas un classement général de
pollution ni une preuve de recyclabilité. Les sources et limites relèvent du
protocole scientifique canonique.

Le scénario bas cloud affiche, si l'eau directe est inconnue et l'énergie IT
disponible, une référence hydrique séparée issue du rapport OpenAI de décembre
2026. Elle ne modifie ni les totaux de l'estimation ni la cible de collecte,
et aucune intensité universelle par token n'en est déduite.

La page affiche un scénario méthodologique distinct d'un million de tokens,
avec choix d'une hypothèse énergétique et d'une région. Le facteur France 2025
est explicitement opt-in; la valeur France 2024 reste la référence historique
du registre. Ce calcul ne décrit ni un fournisseur précis ni une collecte
réelle.

L'estimateur personnel qualifie une requête texte avec le DAG officiel
EcoLogits.js 3.1.0 lorsque le modèle est documenté et que la ventilation des
tokens est explicitement `PER_REQUEST`. Les paramètres des modèles publics
compatibles sont résolus depuis le référentiel versionné uniquement quand
l'identité et l'édition correspondent; une plage amont ou un avertissement
reste une estimation et ne devient pas une valeur scalaire. Les correspondances
de famille propriétaires ne sont pas utilisées pour dimensionner le calcul. Les
facteurs régionaux, leurs millésimes et leurs frontières restent ceux du registre CMM lorsqu'aucune
équivalence n'est démontrée; les régions inconnues et les composantes d'eau
incomplètes restent `NA`.

Le centre générique reste indépendant des bornes EcoLogits par défaut. La
case « simulation de sensibilité architecturale CMM » permet de choisir
explicitement les centres arithmétiques EcoLogits et hypothèses CMM quand ils
sont documentés; les traces les qualifient `CMM_HYPOTHESIS`, sans les appeler
médianes statistiques ou architectures fournisseur. Ce choix du simulateur
n'est pas transmis aux déclarations persistées ni aux recalculs historiques.
Le référentiel amont Python EcoLogits 0.12.0 est distinct du paquet JS 3.1.0.

Le scénario hybride CleanMyMap utilise séparément les équations 13–22 de
Vartziotis; l'équation 23 décrit le carbone incorporé et n'entre pas dans le
moteur énergétique. Les hypothèses agentiques réglables (contexte 32k/128k/256k,
batch 4/16/64, PUE 1,10/1,20/1,40 et KV 8/16 bits) sont propres à CleanMyMap et
ne sont activées que pour un agrégat sans contexte mesuré après choix explicite.
Les requêtes connues restent calculées individuellement. Les limites de contexte
et la capacité mémoire des poids et du cache KV sont contrôlées sans changer
l'allocation GPU de référence GH200. Les sensibilités d'architecture,
contexte et infrastructure sont distinctes; le centre des bornes d'énergie est
une moyenne géométrique, non une médiane observée. Le vecteur synthétique d'un
milliard de tokens est un test CleanMyMap séparé du workload réel de l'étude.

Le solveur de collecte **V2.1** est l'unique moteur actif, successeur de 0+08.
Son curseur explore 101 positions et conserve trois objectifs indépendants :
bénéfice carbone comparatif lié à la matière BNR effectivement incorporée,
eau nette ACV seulement si un facteur compatible est disponible, et quantité
entière de mégots. Le proxy 500 L/mégot décrit un risque potentiel de pollution,
jamais une économie ou une cible d'eau. Les scénarios de rendement, composition,
récupération et incorporation sont des hypothèses non calibrées, non des
observations; l'optimum signifie uniquement le meilleur parmi les positions
explorées. Le bilan BNR est par kg de MPR incorporée. Le carbone papier-carton
reste `NA`; le fossile négatif éventuel est distinct de l'électricité IA.

Le panneau V2 réutilise la simulation locale sans sauvegarde et propose les
liens volontaires vers `/sections/rejoindre-une-action` (lecture publique,
inscription protégée), `/actions/map` et `/actions/new`, ainsi que les
ressources `/learn/comprendre`. Le calculateur de déclaration reste dans
`/reports?tab=empreinte-ia`; aucun objectif IA ou résultat du solveur n'est
persisté par ces liens.

La résolution des matières passe par le registre scientifique et l'adaptateur
du catalogue terrain. Les 19 catégories terrain et neuf lignes de
caractérisation massique restent celles des owners existants. Une composition
massique est saisie séparément des catégories simplement observées; aucune
catégorie terrain n'est précochée. Les parts totalisent au plus 100 %, et le
reliquat est non caractérisé. Les destinations
sont fractionnées par matériau avec fractions orientées, traitées et
incorporées distinctes. Les catégories dangereuses refusent le calcul ordinaire
selon le catalogue; le verre cassé reste exclu et une confirmation de sécurité
est demandée pour le verre caractérisé. Un métal générique ne détermine pas sa
composition: le choix acier/aluminium est déclaré par l'utilisateur. Les
contributions ADEME connues sont distinguées du bilan complet et de sa
couverture; une observation ne prouve ni collecte, ni composition, ni
recyclabilité. Les destinations sans crédit restent sans bénéfice attribué et
les émissions de traitement inconnues restent `NA`.

Le panneau propose quatre modes fondés sur les moteurs intégrés : minimiser
l'effort nécessaire pour les objectifs actifs; maximiser le bénéfice carbone
comparatif connu sous plafond horaire; préparer une priorité écologique locale
selon les catégories observées, leur ordre déclaré et les règles de sécurité;
ou personnaliser la répartition mégots/autres déchets. La priorité locale ne
crée aucun score de toxicité et ne modifie pas les équations. Sans plafond saisi,
le mode carbone ne calcule pas. La meilleure position affichée est limitée aux
101 positions explorées, jamais un optimum global démontré. Les impacts humains,
sociaux, géopolitiques et territoriaux non commensurables sont accessibles dans
les ressources pédagogiques `/learn/comprendre`, sans les agréger aux résultats.

Le même panneau est raccordé à `/reports?tab=empreinte-ia`. Dans cette page,
une estimation courante ou un seul snapshot actif privé owner-scoped est choisi
à la fois; ils ne sont ni cumulés ni mélangés au scénario du million de tokens.
L'estimateur de collecte ne sauvegarde aucune sélection, ne modifie ni les
déclarations et leurs historiques, ni les KPI terrain et la gamification, et
ne revendique aucune compensation.

## Blocs fonctionnels

Conserver séparés :

```txt
infrastructure / quotas
rapport d'impact
```

Ne pas mélanger :

```txt
consommation technique du service
impact environnemental des actions terrain
```

## États

- données complètes ;
- statistiques GitHub indisponibles ;
- dashboard d'impact indisponible ;
- snapshots absents ;
- valeurs proxy partielles.

## Statut

```txt
Page publique fonctionnelle.
Contenu des méthodes, sources, limites, carte d’actions, quotas, empreinte IA
scénarisée et empreinte technique. Les scénarios IA restent non persistés et
distincts des KPI terrain.
```

## Accès contextuel

Le bandeau propose Rapports (/reports) et conserve les liens spécifiques vers l'empreinte IA et les quotas.
