# Protocole scientifique

Les objectifs de collecte issus du solveur V2 restent des équivalences
conditionnelles. Seules les quotes-parts admissibles peuvent être affectées
volontairement en kg hors mégots ou en mégots. Les heures restent prévisionnelles
en l’absence de présence individuelle établie. Une affectation ne démontre
aucune compensation carbone, économie d’eau ou incorporation réelle. Les
facteurs scientifiques et les empreintes IA historiques restent inchangés.

Ce document definit la methode de calcul des indicateurs utilises par CleanMyMap.
Les indicateurs sont des proxys de lecture et de pilotage, pas une mesure scientifique absolue.

Les sources de contexte sur les rendements de collectes, les groupes et les
conditions de terrain sont regroupées dans l'[annexe de recherche non
normative](./ANNEXE_RECHERCHE_RENDEMENT_CLEANWALKS.md). Cette annexe conserve
les résultats publiés, les ratios calculés et leurs limites ; elle ne défini
aucun coefficient runtime, benchmark de production ou objectif de collecte.

## Comptabilité environnementale CleanMyMap

Le vocabulaire de statut est strictement limité à `OBSERVED`, `DERIVED`,
`DECLARED`, `ASSUMPTION`, `PROXY` et `NA`. Une activité observée ou dérivée ne
devient pas un impact physique sans mesure ou facteur audité : elle est alors
affichée comme activité + `NA`.

Le développement effectif couvre environ huit mois. La clôture prévisionnelle est fixée au 31 décembre 2026. La fenêtre historique auditée des services va du 18 mars au 18 septembre ; les périodes non couvertes restent inconnues.

Le scénario déclaratif 2027 retient 150 Md de tokens, dont 141,8 Md de lectures de cache, 6,88 Md d'entrées fraîches et 1,32 Md de sorties. Les 8 Md ChatGPT et 2 Md Claude sont hypothétiques. La télémétrie locale de juillet à septembre couvre tous les projets et indique 97,36 % de cache sur les entrées observées. Elle ne s'ajoute pas au scénario.

Le modèle GH200 avec séquence de 16 000 tokens, batch 4, KV 16 bits, PUE 1,20 et GQA hypothétique donne 11,83 / 19,25 / 31,33 MWh. Les proxys correspondants sont 4,14 / 6,74 / 10,96 tCO₂e US, 385 kgCO₂e FR au centre et 87,0 m³ d'eau indirecte US au centre. La référence EcoLogits Gemini 3.8 cite des pages 3.6 ; sa géométrie reste hypothétique. Les bilans de 15, 20 et 35 Md restent HISTORY. Les facteurs génériques et snapshots restent inchangés.

Voir la [méthode et les sensibilités](../plans/rapport_impact/impact_IA/annexes/B-methodologie-calcul-incertitudes.md) et le [script reproductible](../../scripts/reports/cleanmymap-impact-2027.mjs). Les impacts des images, PDF, ZIP, recherches et outils restent NA. Les 100 EUR d'API ne permettent aucune déduction de tokens.

## Schema de travail

```mermaid
flowchart LR
  A["Donnees terrain"] --> B["Hypothese"]
  B --> C["Coefficient"]
  C --> D["Indicateur"]
  D --> E["Revue humaine"]
```

## Principes

- chaque coefficient doit avoir une source ou une justification explicite ;
- les formules doivent rester simples, reproductibles et auditable ;
- une hypothese doit etre marquee comme hypothese ;
- un changement de coefficient doit etre trace dans la documentation technique partagee ;
- les indicateurs doivent aider a comparer des actions, pas a pretendre mesurer tout l'impact environnemental du monde.

### Extension Q5 — comparaisons contextualisées (`CURRENT`)

Les comparaisons de l'analyse détaillée Rapports et du workspace Organisations
restent sous leurs owners `CURRENT` ; elles ne sont pas remplacées ni
dupliquées par Q5. Le détail Rapports est décrit dans la
[fiche canonique Rapports](../pages_site/routes/03-cartographie-impact/reports/reports-README.md)
et les comparaisons organisationnelles dans le
[contrat Organisations](../features/enterprise-organizations-CURRENT.md). Q5
ne décide ni d'une nouvelle vue, ni d'un moteur, ni d'une persistance.

Les comparaisons existantes de `/reports?tab=analysis&detail=1` et du workspace
Organisations appliquent le contrôle pur partagé avant d'afficher toute valeur
comparée. L'identité de l'indicateur, l'unité, la méthode/version, le statut de
mesure, la granularité et la durée de période, le scope, la catégorie et
l'agrégation doivent correspondre. Les dénominateurs doivent être connus et
positifs, la couverture complète et la valeur ainsi que sa provenance
disponibles. Toute incompatibilité rend la comparaison indisponible et fournit
sa raison explicite. Une comparaison disponible expose valeurs, périmètres,
échantillons, couverture, provenance et limites d'interprétation. Les KPI
individuels et leurs règles existantes restent inchangés.

Pesées, estimations, comptages, conversions et proxys ne sont pas
interchangeables. Ne pas inventer de benchmark externe, publier de taux sans
dénominateur, classer les résultats ou suggérer une causalité. `NULL` et `NA`
restent inconnus, jamais zéro. Toute extension doit conserver les accès,
l'historique, les quotas et KPI existants, sans persistance supplémentaire.

## Indicateurs retenus

### Convention de lecture des proxys terrain

Les valeurs de terrain (masse de déchets, nombre de mégots, unités de
bénévoles et durée) sont des observations ou des déclarations seulemen
lorsqu'elles sont effectivement renseignées et conservées. Une valeur absente
reste inconnue (`NA`) : elle ne devient pas `0` par conversion numérique. Un
zéro explicite reste en revanche une mesure ou une déclaration nulle.
Lorsqu'une métrique est un ratio, un zéro observé au numérateur et au
dénominateur ne constitue pas un ratio nul : le résultat reste indéfini (`NA`)
sans ajout d'un epsilon ou d'une constante de remplacement.

Les résultats ci-dessous sont des valeurs dérivées à partir de ces données e
de facteurs de configuration. Ils sont qualifiés de `PROXY` : ils donnent un
ordre de grandeur reproductible et une équivalence pédagogique, mais ne
constituent pas une mesure instrumentale de l'eau, des émissions évitées ou de
la surface effectivement nettoyée.

### Eau potentiellement préservée (proxy)

Observation : nombre de mégots retirés, séparé des mesures de masse et de
volume. Le runtime ne mesure pas directement la qualité de l'eau ni un volume
traité. Le facteur `500 L/mégot` est une hypothèse de risque hydrique et sa
validation empirique comme effet causal propre à chaque action n'est pas
établie dans le dépôt.

Formule runtime :

`eau_L = nombre_megots x facteur_eau_L_par_megot`

Le facteur par défaut est `500 L/mégot`. Les conversions en piscines
(`2 500 000 L`) ou en années de consommation (`55 000 L/an/personne`) sont des
équivalences pédagogiques et ne signifient pas qu'un volume équivalent d'eau a
été dépollué ou économisé.

### Repères annuels par habitant en France

Le domaine `apps/web/src/lib/impact/impact-terrain-2026-constants.ts` conserve
les trois références annuelles affichées pour comparer l'échelle d'un résulta
environnemental. Les conversions et rapports sont exposés par
`compareFrenchAnnualEnvironmentalAmounts` dans
`apps/web/src/lib/impact/impact-terrain-2026.ts`. Ce sont des repères de lecture,
pas des facteurs d'estimation ni une preuve que les frontières de l'activité
comparée et de la référence sont identiques.

| Indicateur | Valeur, unité et période | Périmètre, source, version | Limites |
| --- | --- | --- | --- |
| Eau domestique | 55 000 L/personne/an; année statistique d'origine inconnue | Proxy pédagogique historique CleanMyMap `cleanmymap-historical-water-reference-v1`, conservé dans `FRENCH_PERSON_ANNUAL_WATER_LITERS`; source externe d'origine non enregistrée | Pas une consommation mesurée ou une estimation officielle actuelle; ne représente pas un volume réellement dépollué ou économisé. |
| Empreinte carbone de consommation | 8 300 kg CO₂e/personne/an, 2025 | France; estimation SDES/Insee, publication 2026, `sdes-insee-consumption-carbon-footprint-2025/2026`; [SDES, empreinte carbone de 1990 à 2025](https://www.statistiques.developpement-durable.gouv.fr/lempreinte-carbone-de-la-france-de-1990-2025) | 2025 est provisoire et arrondi. Cette empreinte associée à la demande finale inclut des émissions importées; elle n'est pas l'inventaire territorial ni les seules émissions des unités résidentes. |
| Électricité résidentielle | 2 218,5267 kWh/personne/an, 2025 | France; 152,75 TWh réels résidentiels SDES divisés par 68 852 000 personnes au 1er janvier 2025 selon l'Insee, `sdes-energy-2026-residential-electricity-2025-insee-population-2025`; [SDES, électricité](https://www.statistiques.developpement-durable.gouv.fr/edition-numerique/chiffres-cles-energie/15-electricite), [bilan physique 2025 par secteur](https://www.statistiques.developpement-durable.gouv.fr/edition-numerique/chiffres-cles-energie/20-bilans-de-lenergie-en-france), [Insee, population au 1er janvier](https://www.insee.fr/fr/statistiques/5225246) | Données 2025 provisoires; consommation réelle non corrigée du climat; population au 1er janvier plutôt qu'une moyenne annuelle. Ce n'est ni l'électricité tous secteurs ni la consommation énergétique totale. |

Les ratios sont calculés dans la même unité que leur référence et resten
`NA` si l'indicateur source est inconnu ou non fini. Ils comparent une quantité
à une référence annuelle sans annualiser l'activité IA. L'électricité est un
repère résidentiel français même lorsqu'une estimation IA porte sur un centre
de données d'une autre région; l'empreinte carbone de consommation ne doit pas
être assimilée aux émissions territoriales.

### Collectes de mégots multi-lots — `cleanmymap-butts-volume-v3`

Le bilan peut conserver plusieurs lots distincts. Chaque lot possède un
identifiant stable, une seule source (`count`, `mass_kg` ou `volume_l`), une
valeur non négative et un état (`propre`, `humide` ou `mouille`). Les unités ne
sont donc additionnées qu'entre lots différents ; un même lot n'est jamais
recompté à partir de ses équivalents.

Le proxy historique `cleanmymap-butts-volume-v1` utilise `600 mégots/L` et la
version historique `cleanmymap-butts-volume-v2` utilise `700 mégots/L`. La
version courante `cleanmymap-butts-volume-v3` suit l'ordre de grandeur publié
par le mode opératoire World Cleanup Day France 2025 : `600 mégots/L`,
indépendamment de l'état. Les versions v1 et v2 restent disponibles pour
recalculer explicitement les lots qui les ont enregistrées. La version courante du proxy
masse/nombre est `impact-terrain-2026-butts-mass-v3` : `0,22 g/mégot` pour
`propre`, `0,50 g/mégot` pour `humide` et `0,90 g/mégot` pour `mouille`.
Cette dernière valeur est un proxy théorique provisoire, pas une mesure
universelle. Aucune différence volumique selon l'état n'est démontrée. Les
versions historiques `impact-terrain-2026-butts-mass-v1` e
`impact-terrain-2026-butts-mass-v2` et leurs facteurs enregistrés resten
disponibles pour les mesures anciennes. Les valeurs sont des ordres de grandeur
variables, pas une densité ni une masse physique universelle ; les références
sont le [mode opératoire World Cleanup Day France](https://www.worldcleanupday.fr/wp-content/uploads/2025/03/Mode-operatoire-dune-collecte-megots-2025.pdf)
et le [guide Mégothon](https://trash-spotter.green/wp-content/uploads/2025/01/Guide_Megothon_COLLECTIVITE.pdf).
Un lot est calculé une seule fois ; le nombre dérivé est arrondi au niveau du
lot avant toute agrégation, tandis que la masse mesurée conserve sa précision.
Après cet arrondi par lot, le total canonique de la collection reste borné à
`5 000 000` mégots. Cette limite est contrôlée par le même owner de domaine
dans le formulaire, le schéma serveur, les créations et les PATCH ; un volume
qui produit un total supérieur est refusé avant toute écriture et n'est jamais
tronqué. Une collection `[]` ne constitue pas une mesure ; un lot explicite de
valeur `0` reste une déclaration valide. Un lot `mass_kg` nouvellement saisi
enregistre toujours la version de masse effectivement utilisée, tandis qu'un
snapshot historique versionné conserve son résultat et sa version propres.
Une évolution de proxy suit une procédure unique : conserver l'ancienne version,
modifier l'identité effective de méthode, recalculer seulement les dérivés don
la source est conservée, puis converger les références SQL, moyennes
contextuelles, KPI, état public, snapshots et attributions individuelles dans
cet ordre. Une reprise ou une seconde exécution est idempotente ; les valeurs
legacy ambiguës et les PDF publiés restent inchangés.

Le contrat conserve la mesure source brute et qualifie chaque équivalent : un
compte est `counted`, une conversion de masse est `weight_converted` et une
conversion de volume est `volume_converted`. Les masses issues d'un compte ou
d'un volume restent estimées ; une masse saisie reste mesurée. Les récapitulatifs,
KPI et exports peuvent ainsi signaler les parts comptée et estimée sans changer
les formules environnementales existantes. Une valeur `0` explicite es
distincte de `null`, y compris pour un lot de volume nul.

La projection `actions.cigarette_butts` est recalculée côté serveur depuis les
lots validés. Elle n'est jamais un total client de confiance. Les créations e
PATCH qui omettent les lots d'une action déjà persistée avec des lots son
refusés comme ambigus ; les historiques sans source reconstructible resten
lisibles sans leur inventer une composition. Lors d'une convergence publique,
le moteur TypeScript réévalue les lots conservés et transmet leurs résultats à
la projection SQL de service ; cette projection dérivée ne modifie ni
`actions`, ni les snapshots historiques, et ne constitue pas une table de
collecte parallèle.

### CO2e potentiellement évité (proxy)

Observation : masse de déchets retenue en kilogrammes. Le CO2e n'est pas
mesuré directement sur le terrain. Le facteur `1,2 kgCO2e/kg` est un proxy
moyen de mix de déchets ; sa validation empirique comme quantité effectivemen
évitée par chaque collecte n'est pas établie dans le dépôt.

Formule runtime :

`CO2e_kg = masse_dechets_kg x facteur_CO2e_kg_par_kg`

Les kilomètres voiture et parts de trajet calculés à partir du CO2e sont des
équivalences pédagogiques. Ils ne constituent ni un bilan carbone complet ni
une preuve qu'une émission a réellement été évitée.

### Surface opérationnelle couverte (proxy)

Observations : masse de déchets en kilogrammes, unités de bénévoles et durée
en minutes. Si une donnée requise est inconnue, le proxy de surface es
indisponible. La surface obtenue est une approximation opérationnelle, pas une
mesure géométrique de la zone effectivement nettoyée. Les coefficients son
configurables et leur validation empirique générale n'est pas établie dans le
dépôt.

Formule runtime canonique :

`surface_m2 = masse_dechets_kg x facteur_surface_m2_par_kg + unités_bénévoles x durée_min x facteur_surface_m2_par_unité_bénévole_minute`

Les facteurs par défaut sont `2,5 m2/kg` et `0,12 m2/(unité bénévole x
minute)`. La formule historique `15 x masse_kg + 2 x durée_min` est conservée
uniquement comme référence historique non applicable : elle n'est ni exécutée
par le runtime actuel ni une formule à utiliser pour de nouveaux résultats.

### Version et configuration des proxys

La version configurée par défaut est `impact-proxy-2026.04-v1`. Le runtime
expose une empreinte effective calculée à partir de la version configurée et de
tous les facteurs effectivement chargés (`IMPACT_PROXY_CONFIG.version`, aussi
disponible sous `effectiveVersion`). Deux jeux de facteurs différents ne
peuvent donc pas partager une identité de calcul, même si
`IMPACT_PROXY_VERSION` reste inchangé. La version configurée reste disponible
pour les lectures de compatibilité historiques. Les identités sans empreinte
déjà émises sont conservées dans le registre explicite du module de configuration,
indépendamment de la version actuellement configurée ; les identités fingerprintées
ne sont reconnues que lorsqu'elles reposent sur une version de base connue. Une
lecture historique ne modifie jamais les données scientifiques du snapshot. La
réutilisation comme résultat courant exige en revanche l'égalité stricte avec
`effectiveVersion` et la version courante de projection publique.
Les valeurs par défaut sont :

| Facteur | Valeur par défaut | Unité |
| --- | ---: | --- |
| Eau par mégot | 500 | L/mégot |
| CO2e par masse | 1,2 | kgCO2e/kg |
| Surface par masse | 2,5 | m2/kg |
| Surface par unité bénévole et minute | 0,12 | m2/(unité bénévole x minute) |

Les surcharges d'environnement reconnues sont `IMPACT_PROXY_VERSION`,
`IMPACT_PROXY_WATER_LITERS_PER_CIGARETTE_BUTT`,
`IMPACT_PROXY_CO2_KG_PER_WASTE_KG`,
`IMPACT_PROXY_SURFACE_M2_PER_WASTE_KG` e
`IMPACT_PROXY_SURFACE_M2_PER_VOLUNTEER_MINUTE`. Une valeur absente, non finie,
négative ou supérieure à `1 000 000` reprend le défaut correspondant ; `0`
reste une valeur de configuration valide. La version est utilisée telle
quelle après trim, avec retour à la version par défaut si elle est vide.

Ces surcharges modifient la méthode exécutée au démarrage du runtime et doiven
donc être conservées avec la preuve et le contexte de génération. Elles ne
transforment pas une hypothèse en observation et ne permettent pas à elles
seules d'affirmer un impact physique réel.

### Score de pollution

Le score sert a comparer des zones entre elles et a prioriser des actions.

Sur la carte d'actions, ce score reste un score historique constaté avant l'action. Il ne doit pas être présenté comme une mesure actuelle ni être augmenté par un malus temporel additif. La carte applique une projection non linéaire de re-pollution documentée dans [`methodologie-carte-actions.md`](./methodologie-carte-actions.md), sans modifier le score historique.

Formule de travail, pour une action dont le total est explicitement renseigné
comme entier de 1 à 500 :

Pour chaque mesure renseignée, chaque composante est normalisée par le total
de participants valide de l'action :

`intensite_dechets = masse_dechets_kg / nombre_benevoles`

`intensite_megots = nombre_megots / nombre_benevoles`

Chaque intensité est rapportée à la référence maximale de sa composante puis
bornée entre 0 et 100. Le score historique est le maximum des composantes
disponibles ; une métrique absente n'est pas assimilée à zéro et, si aucune
composante n'est exploitable ou si le total d'action est absent/invalide, le
score est indisponible. Les contrats des spots, `clean_place`, des prévisions
de participants et des compositions restent distincts et ne reçoivent pas de
participant imputé.

La provenance de la masse de déchets hors mégots est portée par
`wasteMeasurementMethod`. `balance_suspendue` et `balance_au_sol` indiquent une
masse pesée ; `estimation_visuelle` indique une estimation visuelle et doit être
présentée avec « Valeur estimée, non pesée ». Une méthode absente ou
`inconnue` reste inconnue : elle ne permet pas de qualifier rétroactivement la
masse d'observation pesée. Cette provenance qualifie la masse et la composante
déchets qui l'utilise, pas le score normalisé en général. La composante mégots
reste indépendante lorsqu'elle est calculée sans cette masse. Les mégots
acceptent les sources brutes comptage, masse pesée et volume mesuré selon leurs
contrats ; les conversions scientifiques versionnées sont des dérivés de ces
sources, jamais des estimations visuelles ou IA. Le pilote photo IA ACT-004
reste PLAN et ne renseigne aucune valeur automatiquement. Cette règle ne
modifie ni les données brutes, ni les formules, références ou critères
d'éligibilité scientifique.

La population de référence historique correspond au contrat de la carte
versionné avant `77e72b0b` : actions `approved`, sans filtre positif de durée.
La population CURRENT conserve les versions statistiques approuvées et
admissibles (`approved_published` ou `legacy_approved_unpublished`) pour les
actions visibles, publiques, non futures, non test et en phase
`post_action_complete`, avec revue `not_required` ou `approved`. Une provenance
`unknown` reste admissible. Une action courante en correction `pending` conserve
sa dernière version approuvée admissible ; une action privée, masquée, rejetée,
test ou une version non admissible est exclue. Ces règles historiques et les
conditions actuelles de publication sont séparées ; aucune durée positive
n'est requise pour entrer dans la référence. Le calcul du score n'applique
aucun filtre de population par statut, phase ou durée, mais refuse un total
d'action absent ou invalide.

La recherche menée dans le dépôt ne trouve aucune décision canonique autorisant
une normalisation par bénévole-heure ; cette formule n'est donc pas consacrée.
La migration append-only
`20260913000009_restore_pre77_pollution_reference_population.sql` a restauré la
population historique. La correction CURRENT utilise les snapshots statistiques
admissibles pour la référence globale et les maxima régionaux français de la
V3. Les maxima régionaux sont calculés séparément par code COG officiel, sans
minimum d'échantillon et sans modifier le quotient par bénévole. La V1/V2
historique reste conservée ; les références régionales ne sont pas définies
hors France.

## Rendement des cleanwalks — recherche non normative

Le contrat `CURRENT` des unités opérationnelles reste
`effective-volunteer-units-v1` :
`A + 0,50 E + 0,50 R`, pour les déchets comme pour les mégots. Le simulateur
privé A/B/C documenté dans
[`methodologie-carte-actions.md`](./methodologie-carte-actions.md) est une
capacité de recherche déterministe. Il ne remplace ni les indicateurs publiés,
ni `participantsCount`/`volunteersCount`, ni les mesures de terrain, et il
n'est pas exposé par une route ou une persistance.

Les modèles B (`0,60` enfant et `0,80` retraité pour les déchets ; `0,40` e
`0,50` pour les mégots) et C (`0,45` enfant pour les déchets ; adultes
explicitement affectés aux mégots) sont des hypothèses non calibrées.
Le contexte métier persistant reste distinct de la configuration scientifique :
il utilise `citizen`, `company` ou `school`, sans catégorie familiale séparée.
Une finalisation valide active automatiquement `school` uniquement lorsque
`3 * childrenCount > 2 * volunteersCount`; l’égalité reste `citizen`. Un choix
explicite autorisé prime sur cette règle et la provenance est conservée. Cette
classification ne constitue ni une preuve d’organisation scolaire ni une
preuve pédagogique, et ne déclenche pas à elle seule une récompense.

La configuration ordinaire, familiale ou scolaire du simulateur doit être déclarée. Le modèle C
est non applicable en présence de retraités et ne déduit jamais les collecteurs
de mégots de la seule présence des adultes. Les coefficients historiques
`0,60/0,70` et `0,25/0,40` restent conservés séparément dans la méthodologie :
leur présence documentaire n'en fait pas une validation scientifique.

Dans ce module de recherche, la provenance des affectations de mégots es
également validée : `OBSERVED` exige un entier fini de `0` à `A` sans
`hypothesis`, `HYPOTHESIS / ALL_ADULTS` exige exactement `A`, e
`HYPOTHESIS / EXPLICIT` autorise un sous-ensemble explicite. Une affectation
incohérente est marquée `INVALID_INPUT` avec un motif déterministe ; aucune
capacité ni projection de mégots n'est calculée depuis cette affectation. Une
affectation absente reste indisponible et un zéro explicite valide reste zéro.
La sensibilité des coefficients retraités réutilise par ailleurs le statu
d'applicabilité du simulateur principal : elle ne produit aucune valeur pour
un modèle `NOT_APPLICABLE` ou une composition `INVALID_INPUT`.

La distinction de preuve est obligatoire :

| Objet | Lecture | Unité / règle |
| --- | --- | --- |
| personnes présentes | `OBSERVED` ou `DECLARED` | nombre réel, conservé séparément des unités |
| unités `CURRENT` | `DERIVED` / `PROXY` | formule versionnée, inchangée par la recherche |
| unités A/B/C | `ASSUMPTION` / `PROXY` | capacité relative hypothétique, non performance individuelle |
| quantité collectée | `OBSERVED` ou `DECLARED` | kg hors mégots et mégots comptés séparément |
| rendement horaire fourni | `DECLARED` ou `OBSERVED` | kg par unité opérationnelle et heure, ou mégots par unité et heure |
| projection | `DERIVED` / `PROXY` | seulement avec taux et durée effectifs explicitement fournis |
| donnée absente | `NA` | jamais convertie en zéro |

Les projections suivent `Q_D = R_D × T_eff × U_D` en kilogrammes e
`Q_M = R_M × T_eff × U_M` en mégots. Aucune moyenne de
`action_collection_reference_averages_v1()` ne sert de rendement adulte par
heure. Il n'existe pas de conversion entre kg et nombre d'objets. Les
coefficients enfant ne sont pas automatiquement applicables aux très jeunes
enfants, aux participants passifs ou aux enfants simplement présents. Le
statut de retraité ne mesure ni capacité physique ni productivité individuelle.
La collecte des mégots par des mineurs doit respecter l'âge, la sécurité, les
équipements et les tâches réellement affectées; une participation à l'action
ne signifie pas une manipulation de mégots.

Les mécanismes de supervision, familiarité, équipements, répartition spatiale,
disponibilité initiale des déchets et saturation restent non quantifiés. Une
ville, la taille du groupe, la proximité familiale, la discussion, l'âge exac
ou le statut de retraité ne fournissent aucun facteur automatique.

### Références contextuelles de collecte — `contextual-effective-units-v1`

Le formulaire peut afficher une référence descriptive par contexte métier,
uniquement lorsque `action_context` est connu : `citizen`, `company` ou
`school`. Les familles restent dans `citizen` et les actions d’entreprise ne
sont jamais mélangées aux actions citoyennes. La référence est une moyenne
arithmétique de ratios par action individuelle, et non un ratio de sommes :

`M_D(C) = moyenne(waste_kg / U_D)` et `M_M(C) = moyenne(cigarette_butts / U_M)`.

Pour `citizen` et `company`, `U_D = U_M = A + 0,50 E + 0,50 R`. Pour `school`,
`U_D = A + 0,45 E` et `U_M = A`. Une action scolaire avec des retraités es
exclue de cette référence faute d'hypothèse documentée ; avec zéro adulte,
son ratio mégots est `NA`, tandis que son ratio déchets peut rester calculable.
Les unités opérationnelles sont des dénominateurs positifs qui peuvent être
fractionnaires (`0,45`, `0,50` ou `1`) ; elles ne remplacent jamais le nombre
réel de personnes. Les personnes physiques et les unités opérationnelles
estimées restent deux mesures distinctes. La RPC ne retient que les actions
approuvées, visibles et publiques, terminées et datées ; les actions privées
ou à visibilité non publique ne sont jamais une source de référence publique.
Les zéros déclarés sont valides, y compris une moyenne de référence nulle.
Les valeurs absentes sont exclues métrique par métrique et chaque moyenne
exige au moins deux actions sources indépendantes. Avec une seule source, la
moyenne reste `NA` même si la mesure est valide ; avec deux sources nulles,
elle vaut zéro. Lorsque la référence vaut zéro, l'interface conserve les
valeurs mais n'affiche aucun pourcentage de variation, car la division serai
indéfinie. La petite taille minimale de deux sources limite fortement la
portée descriptive : ce seuil ne constitue ni une calibration scientifique ni
une preuve de représentativité. Cette règle ne modifie ni le score
cartographique, ni la collecte brute, ni la RPC globale historique
`action_collection_reference_averages_v1()`.

La référence utilisée par le formulaire est figée mensuellement dans le snapsho
public `action-collection-context-references-monthly`, publié par le registre de
maintenance le premier jour du mois. La RPC contextuelle reçoit la date de fin du
mois précédent : les actions admissibles ajoutées ou corrigées pendant la période
en cours attendent la publication suivante. Le snapshot conserve la période, la
version de formule, la date de génération et les comptes de sources séparés pour
chaque contexte et indicateur. La capture est atomique et rejouable ; si un
indicateur n'atteint plus le minimum de deux sources, sa dernière référence
valide est conservée plutôt que remplacée par `NA`. En l'absence de référence
valide antérieure, l'indicateur reste `NA`. Le payload ne contient que des
agrégats publics et aucune donnée individuelle.

La composition connue est stockée dans `children_count`, `adult_count` e
`retired_count`, avec cohérence atomique avec `volunteers_count`. Ces colonnes
typées sont la source canonique de lecture lorsqu'elles sont complètes e
cohérentes ; l'ancien `[cmm-meta]` n'est utilisé que comme compatibilité de
lecture pour les lignes historiques dont les trois colonnes sont réellemen
absentes. Une ligne typée incomplète ou incohérente reste inconnue et ne peu
pas être masquée par des métadonnées historiques divergentes. Aucune valeur
adulte n'est déduite du seul total.

Une revue de contexte supplémentaire est : Cook, E., Cano, N. S. de S. L. e
Velis, C. A. (2024), « Informal recycling sector contribution to plastic
pollution mitigation: A systematic scoping review and quantitative analysis of
prevalence and productivity », *Resources, Conservation and Recycling*, 206,
107588, [doi:10.1016/j.resconrec.2024.107588](https://doi.org/10.1016/j.resconrec.2024.107588).
Elle rapporte seulement trois observations comparables situant la collecte
d'enfants autour de la moitié aux deux tiers de celle d'adultes dans le secteur
du recyclage informel. Ce contexte est différent d'une cleanwalk bénévole;
les auteurs soulignent les limites de méthode et de généralisabilité. Cette
revue ne valide donc aucune valeur `0,60`, `0,45` ou `0,80` de CleanMyMap.

## Préparation d'une future calibration

Une étude pilote devrait recueillir, pour chaque session, les participants
réellement présents et leur composition connue, la configuration, la durée
totale et effective, l'affectation des tâches déchets/mégots, la masse réelle
hors mégots, le nombre réel de mégots, l'équipement, les encadrants et la
supervision observée, le type et l'emprise du secteur, la disponibilité initiale
mesurée, les nettoyages antérieurs connus et des répétitions sur plusieurs
sites. Les secteurs devraient être comparables, la durée homogène et les
conditions observées; l'analyse devrait expliciter sélection, saturation,
répartition spatiale et autres biais.

Ce protocole ne demande aucun nouveau champ persistant dans le formulaire
actuel, aucune donnée de santé ou profil individuel sensible, aucun âge précis
de mineur et aucune attribution de performance individuelle selon l'âge ou le
statut de retraité. Les données manquantes restent inconnues. Une éventuelle
adoption runtime exigerait des échantillons comparables, une analyse des biais,
une version de méthode nouvelle et une décision scientifique documentée.

## Gouvernance

- revoir les coefficients a intervalle fixe ;
- documenter la source de chaque changement ;
- garder une trace des hypothèses dans un seul endroit ;
- refuser toute presentation qui ferait croire a une precision artificielle.

### Fiabilité et auditabilité des indicateurs

- effectuer périodiquement une revue des métriques et de leurs coefficients ;
- réaliser des contrôles de cohérence entre les données déclaratives, les
  preuves disponibles et les indicateurs consolidés ;
- distinguer explicitement les sources terrain, numériques, mesurées, dérivées
  et proxy avant toute interprétation ;
- conserver des exports auditables (notamment CSV ou JSON) des métriques
  consolidées ;
- tracer les coefficients, hypothèses, changements et anomalies qui influencen
  un indicateur ou une alerte d'intégrité.

Le runtime calcule actuellement `dataIntegrityPriority` à partir de
`anomaliesCount`. Ce protocole ne définit donc pas de seuil implémenté de
« 10 tonnes pour un individu ».

### Empreinte numérique et électricité

Le moteur d'empreinte numérique conserve la séparation entre valeur mesurée, valeur dérivée et proxy. La conversion électrique ne s'effectue que dans le sens `kWh réel × facteur électrique`; en l'absence de kWh, l'interface utilise le libellé `équivalent électrique estimé` et conserve le CO₂e proxy sans reconstruire de kWh par division. Une donnée absente reste `à compléter`.

Le facteur par défaut configurable est `0,35 kgCO₂e/kWh` pour des serveurs majoritairement américains (`electricity-us-egrid-2024`), avec [EPA eGRID](https://www.epa.gov/egrid) et [EIA](https://www.eia.gov/tools/faqs/faq.php?id=74&t=11) comme références de cadrage. Il doit être remplacé par un facteur régional lorsque la localisation électrique réelle est connue (ex. `0,0217 kgCO₂e/kWh`, soit `21,7 gCO₂e/kWh`, pour la France via [RTE Bilan électrique 2024](https://analysesetdonnees.rte-france.com/bilan-electrique-2024/emissions), `electricity-fr-rte-2024`, correspondant à l'intensité moyenne des émissions directes de production — distincte de `30,2 gCO₂e/kWh` en ACV — et utilisé comme proxy régional d'analyse de sensibilité). La ventilation du refroidissement reste prudente: environ 7 % dans certains hyperscalers efficaces à plus de 30 % dans des installations moins efficaces selon [IEA Energy and AI](https://www.iea.org/reports/energy-and-ai/energy-demand-from-ai). Les serveurs accélérés principalement associés à l'IA sont décrits comme un moteur de croissance, sans attribuer de part IA inconnue à CleanMyMap.

### Convergence scientifique des estimateurs (CleanMyMap et « Mon empreinte IA »)

#### Parcours commun de saisie

Les routes `/estimateur-token-ia` et `/reports?tab=empreinte-ia` partagent un
sélecteur de données : estimation à partir de l’usage sans tokens, compteurs
connus, ou fichier de consommation. Les formulaires correspondants restent
ceux des owners existants; les modes sont conservés montés afin qu’une
transition ne supprime pas une saisie locale. Ce sélecteur d’entrée n’est pas
une preuve d’éligibilité scientifique. Les méthodes, frontières, consentements,
qualifications, couverture et valeurs `NA` proviennent toujours du calculateur
et de l’importeur effectifs. Les résultats des moteurs indépendants ne sont
pas additionnés.

L’import d’inférences expurgé évalue la capacité mémoire et l’énergie
individuellement. Une limite de contexte ou une contradiction de précision KV
écarte uniquement la contribution énergétique de la requête concernée; les
autres requêtes calculables restent agrégées. Les taux de couverture énergétique
sont fondés sur les requêtes effectivement calculées. Les compteurs et
qualifications mémoire restent indépendants de cette couverture. La précision
KV déclarée est comparée aux métadonnées architecturales documentées; une
contradiction donne une capacité indéterminée et une qualification explicite.
Le maximum KV reste `NA` si aucune capacité n’est calculable, jamais zéro par
défaut. L’import reste local au navigateur et n’envoie pas le contenu du
fichier. Les équations et les huit termes énergétiques restent inchangés.

#### Veille des modèles populaires — politique de qualification

Le workflow [`ai-model-catalog-watch.yml`](../../.github/workflows/ai-model-catalog-watch.yml)
lit chaque lundi le classement journalier OpenRouter des sept derniers jours
UTC complets. Ce classement compte les tokens acheminés par OpenRouter; il
décrit les usages mondiaux sur cette plateforme et ne représente pas les usages
de la France ni l'ensemble des usages mondiaux. Les lignes `other` agrégées sont
exclues. Une présence, même un seul jour, peut ouvrir une issue de revue; elle
ne constitue ni une preuve de qualité, ni une validation scientifique, ni une
instruction d'intégration.

Avant toute intégration, vérifier l'identifiant exact, la version, les alias,
le créateur et l'hébergeur séparément. Qualifier les affirmations avec une
source officielle du créateur, versionnée si possible, et consigner licence,
modalités, niveaux de raisonnement, statut des poids, paramètres publiés et
limites. Un identifiant de service OpenRouter ne prouve pas à lui seul
l'identité du créateur ou de l'hébergeur. Rechercher une référence EcoLogits
exacte; n'en transférer aucune valeur entre versions sans identité établie.
Une absence de documentation reste `NA`. La sélection d'une identité peut être
ajoutée sans activer de capacité numérique propre au modèle; les moteurs ne
reçoivent que les références et hypothèses explicitement qualifiées suivant
leurs méthodes existantes. Aucune architecture dense, sparse, hybride, GQA ou
valeur énergétique ne peut être extrapolée par la veille.

L'issue est un signal de travail. La revue vérifie les sources et l'état du
catalogue; le lot d'intégration met à jour le catalogue canonique, les contrats
documentaires et les tests comportementaux avant publication. L'issue est
clôturée après intégration qualifiée ou décision de non-intégration consignée.

#### Preuves publiques d'entraînement et d'inférence IA

`training-impact.ts` est l'unique owner des preuves publiques par modèle, version
et phase; `model-catalog.ts` reste l'owner des identités stables e
`scientific-registry.ts` celui des facteurs physiques utilisés par le calcul
personnel. Une preuve garde sa frontière, sa provenance métrique, sa version de
source et sa couverture. `PUE`, carbone location-based/market-based, eau
consommée/prélevée, sémantique des tokens, filiation et benchmarks resten
distincts; toute information absente vaut `NA`, jamais zéro ni estimation
implicite. Une énergie issue de GPU-heures × puissance de pointe est dérivée;
les fiches Meta indiquent un ajustement PUE dans leur méthode, sans exposer un
ratio PUE individuel. Aucun facteur PUE additionnel ne s'y applique.

La preuve BLOOM de pré-entraînement (433 196 kWh dynamiques, 24,69 tCO₂e dans
cette frontière) et l'observation d'inférence expérimentale (914 kWh en 18
jours, environ 340 kgCO₂e pour une instance) sont séparées; leurs frontières
ne donnent ni ratio d'amortissement validé ni coût par requête universel. Le
tableau fournisseur Llama 3/3.1 montre HumanEval 0-shot pass@1 de 60,4 % puis
72,6 % et 390 t puis 420 tCO₂e déclarées sur deux entraînements distincts; la
différence n'est pas le coût incrémental d'une mise à jour. Pour Llama 3.2,
QLoRA est un post-entraînement d'adaptateur distinct du pré-entraînement. Meta
rapporte 460 000 GPU-heures pour le Llama 3.2 3B et 1 600 pour QLoRA, à 700 W
de pointe ajustés PUE : le checkpoint BF16 après SFT passe par un cycle SFT
QAT, puis le backbone QAT gelé reçoit les adaptateurs LoRA avant le DPO. Les
énergies nominales dérivées sont respectivemen
322 000 et 1 120 kWh (`DERIVED`), pas des mesures instrumentées; le ratio PUE
reste `NA`. Voir les [cartes Meta Llama 3.2](https://github.com/meta-llama/llama-models/blob/main/models/llama3_2/MODEL_CARD.md)
et [Llama 3.1](https://github.com/meta-llama/llama-models/blob/main/models/llama3_1/MODEL_CARD.md).
La publication Google sur Gemini Apps (requête texte
médiane, mai 2025) donne 0,24 Wh, 0,03 gCO₂e et 0,26 mL d'eau consommée; elle
ne s'étend pas aux autres modèles ou à l'entraînement. DeepSeek-R1-Distill-
Qwen-7B garde énergie, carbone et eau à `NA`; les 800 000 exemples de
distillation et le modèle enseignant ne déterminent pas un coût énergétique.

Les ratios énergie/énergie exigent des identifiants et versions non vides, une
phase d'entraînement compatible avec l'inférence, des résultats positifs,
finis, et des frontières/méthodes qualifiées identiques. Les exemples
d'allocation, d'amortissement et d'équivalence restent personnalisables,
éphémères et explicitement fictifs; ils n'ajoutent aucune énergie au bilan
personnel, aux quotas, objectifs, historiques ou XP. Un gain par tâche e
l'effet rebond sont présentés séparément. Aucun ratio de tokens ne représente
un rapport de pollution.

L'estimateur d'impact du site (`constants-core.ts` dérivant directement les valeurs de référence US depuis le registre) et le module d'usage individuel « Mon empreinte IA » partagent le registre canonique unique de facteurs versionnés (`SCIENTIFIC_FACTOR_REGISTRY` dans `apps/web/src/lib/environmental-impact-estimator/scientific-registry.ts`) tout en maintenant une séparation hermétique de leurs périmètres comptables :

1. **Cloisonnement des périmètres comptables** :
   - `CLEANMYMAP_PRODUCTION` : consommation et infrastructure du service public en production ;
   - `CLEANMYMAP_DEVELOPMENT` : fabrication et maintenance du projet (ex. outillage IA, CI/CD) ;
   - `PERSONAL_AI_USAGE` : utilisation déclarée par un utilisateur individuel (« Mon empreinte IA ») ;
   - `HYPOTHETICAL_SCENARIO` : variantes prospectives de sensibilité ;
   - `NOT_CALCULABLE` : modalités ou métriques sans méthode physique applicable.

2. **Garde-fous méthodologiques stricts** :
   - *Interdiction de conversion `aiCalls` en tokens* : le proxy applicatif `aiCalls` (détections photos, requêtes d'inférence) ne doit jamais être assimilé ou converti en tokens LLM.
   - *Refus de l'auto-application des facteurs américains sur infrastructure inconnue* : en l'absence de région avérée ou pour la région `UNKNOWN`, les coefficients américains (`0,35 kgCO₂e/kWh`, `4,52 L/kWh`) ne sont pas appliqués par défaut ; les émissions physiques correspondantes demeurent `null`.
   - *Multimodalité conditionnée et couverture explicite* : les quatre modalités (`text`, `image`, `audio`, `video`) sont modélisées, mais seule la modalité `text` produit des estimations physiques (`0,06`, `0,30` ou `0,60 kWh/M tokens`). Les modalités `image`, `audio` et `video` conservent leurs unités d'activité déclarées avec des impacts physiques `null` et statut `NOT_CALCULABLE` (`NA`). Lorsqu'une activité multimodale non calculable est déclarée, `modalityCoverage` indique explicitement `PARTIAL_MULTIMODAL` (ou `NONE`) et `dataQuality` global passe à `NOT_CALCULABLE`.
   - *Diagnostic de qualité déterministe et précision interne* : aucun pourcentage de confiance arbitraire ; qualification systématique en `MEASURED` (réservé aux mesures électriques directes, jamais attribué à un zéro déclaré), `DECLARED`, `DOCUMENTED_MODEL`, `PROXY_SCENARIO` ou `NOT_CALCULABLE`. Les calculs intermédiaires conservent la pleine précision flottante (arrondi appliqué uniquement en sortie) après validation stricte des entrées (quantités finies, non négatives, entières pour les compteurs discrets, PUE borné dans `[1,0 ; 5,0]`, cohérence des sous-totaux de tokens). L'arrondi physique refuse les intermédiaires non finis et ne met jamais un résultat non calculable à zéro.
   - *Résolution déterministe des ventilations partielles* : si `totalTokens` et une seule catégorie parmi `inputTokens` ou `outputTokens` sont fournis, déduire uniquement l'autre catégorie comme différence non négative. Un total accompagné seulement de `cachedTokens` ne permet pas d'inférer entrée/sortie : le cache reste un sous-ensemble non additionné, EcoLogits n'est pas appliqué faute de génération prouvée, et le calculateur utilise le proxy générique applicable ou `NA`.
   - *Traçabilité anti-double-comptage honnête* : chaque règle distingue explicitement les invariants effectivement appliqués (`verifiedRules`), les règles non applicables au cas courant (`notApplicableRules`) et les limites externes non vérifiables localement (`unverifiableLimits`, par exemple `NO_CROSS_SCOPE_DOUBLE_COUNT`). L'état global vaut `VERIFIED`, `PARTIAL` ou `UNPROVEN` ; une limite externe non vérifiable ne peut pas être déclarée conforme simplement parce qu'aucune violation locale n'est détectée.

3. **Garanties anti-double-comptage** :
   - Pas d'addition $E_{\text{IT}} + E_{\text{total}}$ (le PUE inclut déjà l'IT) ;
   - Pas d'addition d'eau indirecte si l'eau directe couvre déjà le cycle amont ;
   - Majoration ACV partielle (+30 %) appliquée au carbone opérationnel sans double imputation matérielle ;
   - Absence totale de porosité entre périmètres CleanMyMap et usage personnel ;
   - Pas de cumul tokens et durée pour une même charge ;
   - Unidirectionnalité stricte $\text{kWh} \to \text{CO₂e}$, interdisant toute division inverse.

4. **Catalogue des modèles et neutralité du raisonnement** :
   - Séparation stricte entre éditeur et opérateur hébergeur (`resolveHosterForModel`) ;
   - Prise en compte des architectures denses vs Mixture-of-Experts (paramètres actifs vs totaux) ;
   - Les tokens de réflexion des modèles de raisonnement (reasoning tokens) sont un sous-ensemble des tokens physiques générés (`outputTokens`), sans multiplicateur énergétique arbitraire ;
   - Les tokens en cache (`cachedTokens`) sont un sous-ensemble vérifié de `inputTokens` (`0 <= cachedTokens <= inputTokens`), jamais additionnés à `inputTokens`.

   - Les identités EcoLogits sont résolues par le paquet installé, sans recopier son catalogue. La réception canonique et ses sources versionnées sont centralisées dans `ecologits-reception.json`; le contrôle hebdomadaire `npm run ecologits:check` distingue la release GitHub de la version installable sur npm. Le tag `ecologits-v3.1.0` intègre le référentiel Python `0.12.0`, le SHA scientifique `ec1a73503616b83827305e2f89b9c5da0f65d177` et les vecteurs de spécification `0.3.0`. Les références historiques `openai/o1`, `openai/o3-mini`, `openai/o1-2024-12-17` et `openai/o3-mini-2025-01-31` restent dans le catalogue CMM; si elles sont absentes du paquet courant, le moteur conserve leur identité et suit son repli CMM explicite, sans rapprochement approximatif.
   - Rapport de réception 3.0.0 → 3.1.0, comparé depuis les tags officiels : le catalogue passe de 339 à 312 modèles (13 ajoutés, 40 retirés et 90 modifiés); les vecteurs estimateur passent de 596 à 563 cas. Parmi les 38 cas scalaires de même identité et comparables entre tags, 17 résultats numériques changent. Les 18 coefficients Python du DAG sont inchangés; les 215 mixes électriques restent 215, avec une seule valeur modifiée (CAF, GWP 0 → 0,024). La parité locale porte sur des cas extraits de `ecologits-v3.1.0`; les versions historiques des déclarations et leurs snapshots ne sont pas recalculés. Ces différences décrivent le changement du référentiel amont, pas une modification des facteurs régionaux CMM ni du moteur hybride indépendant.
   - Le résolveur de référence conserve les paramètres EcoLogits sous forme structurée : scalaire amont ou bornes estimées, type dense/MoE et codes d'avertissement. Les bornes sont des estimations EcoLogits, jamais des paramètres publiés ou observés du fournisseur. Un avertissement, une plage, une identité de famille ou une divergence empêche la qualification `EXACT_SCALAR` et toute substitution silencieuse. Les références récentes sont proposées depuis l'owner canonique de sélection, sans recopier les facteurs EcoLogits.
   - Les références EcoLogits absentes ou assorties d'avertissements ne sont pas utilisées comme paramètres physiques exacts; une famille similaire ou un alias ne prouve pas une édition identique. Les plages propriétaires EcoLogits restent des estimations architecturales de confiance basse, jamais des paramètres fournisseur confirmés. GPT-6.1 Terra est relié à sa référence EcoLogits 0.12.0; ses avertissements conservent la qualification d'estimation et les protections du moteur. Les configurations publiques gpt-oss, Llama, Mixtral, Qwen3, Phi, Gemma et DeepSeek sont rattachées à leurs sources de version; seules les géométries globales MHA/GQA/MQA validées entrent dans le moteur hybride. Le conflit GLM-5.3 (744 B / 40 B contre 753 B / environ 40 B) reste non réconcilié et sans chiffre activé. GLM-5.3 reste une identité créée par Z.ai même lorsqu'un service Mistral l'héberge. Le registre EcoLogits installé reste l'unique source de ses propres facteurs, indépendant des facteurs régionaux CMM.
   - Les références de modèles prioritaires ajoutées au catalogue gardent une identité stable, les alias, le créateur distinct de l'hébergeur, les modalités, la disponibilité des poids et la licence lorsqu'ils sont documentés. Les modèles propriétaires disponibles uniquement en cloud et les identités dont la disponibilité des poids est inconnue sont refusés pour une déclaration d'exécution locale canonique. GPT-6.3 Astra reste sélectionnable avec repli générique, sans architecture ni estimation modèle propre. Tencent Hy4 Flash, MiniMax M3.1 Flash, Meta Muse Spark Open et NVIDIA Nemotron 3 Ultra conservent les mécanismes d'attention sparse, hybrides ou LatentMoE documentés; aucune conversion en GQA globale n'est faite. Les configurations sans géométrie compatible gardent l'énergie hybride correspondante à NA. Les niveaux de raisonnement ne sont exposés que lorsqu'une fiche/API propre au modèle les documente; ils n'ajoutent aucun multiplicateur énergétique.
   - Les niveaux natifs d'effort sont des libellés propres au fournisseur et au modèle. Les contrôles confirmés retenus dans le owner canonique restent accompagnés de leur source; les autres contrôles des 147 lignes candidates (observés/API à vérifier ou non documentés) ne sont pas proposés comme capacité générale. L'effort affiché en simulation est temporaire, n'est pas persisté comme mesure et ne constitue ni un budget de tokens ni un multiplicateur physique.
   - Un profil de simulation par équivalence doit nommer le modèle source, le modèle comparé, ses éléments de preuve et son état `UNVALIDATED` ou `VALIDATED`. Une équivalence non validée n'autorise aucun calcul par substitution. Un scénario agrégé est soit une liste de requêtes observées, soit une distribution simulée qualifiée `ASSUMPTION` (nombre de requêtes et profils d'usage). Le calcul physique reste par requête; on somme les résultats de requêtes observées ou simulées sans convertir un total agrégé en requête unique.
   - Dans les deux formes, `reasoningTokens <= outputTokens` et le raisonnement est déjà inclus dans la sortie; `cachedInputTokens <= inputTokens` et le cache est déjà inclus dans l'entrée. Les profils candidats U1–U3 sont des sensibilités `ASSUMPTION`, non des distributions d'usage mesurées : chacun utilise 1 000 requêtes et 5 000 tokens d'entrée par requête; U1 prévoit 500 tokens sortants, 0 de raisonnement et 0 en cache; U2 prévoit 2 000 sortants, dont 1 000 de raisonnement, et 2 500 en cache; U3 prévoit 8 000 sortants, dont 6 000 de raisonnement, et 4 500 en cache. Ces exemples vérifient seulement les sous-totaux.
   - La réconciliation du relevé candidat (85 noms, 124 cas d'architecture, 147 lignes de contrôle) distingue l'identité de catalogue de la preuve d'architecture : les 29 paires fournisseur/modèle explicitement déclarées ont été confrontées à `models.findModel` du paquet réellement installé; les 56 autres lignes sans clé amont déclarée ne sont pas des échecs de résolution et ne reçoivent pas d'identité inventée. Les modèles déjà au catalogue conservent leurs identifiants historiques. Les plages EcoLogits restent des estimations amont avec leurs avertissements; les correspondances de version/famille non exactes ne deviennent pas des scalaires exacts.
   - Les configurations publiques incluent notamment [GPT-OSS](https://huggingface.co/openai/gpt-oss-20b), [Llama 3.3](https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct), [Mixtral](https://huggingface.co/mistralai/Mixtral-8x7B-Instruct-v0.1), [Qwen3](https://huggingface.co/Qwen/Qwen3-30B-A3B), [Phi-4](https://huggingface.co/microsoft/phi-4) et [Gemma 3](https://ai.google.dev/gemma/docs/core/model_card_3); les versions et limites de chaque entrée sont dans `model-catalog.ts`. Kimi, Mistral Large 4, Qwen3.8 et GLM-5.3-Flash restent disponibles comme références de modèle, mais sans géométrie d'attention exploitable leur énergie hybride demeure `NA`. MLA, attention compressée et combinaisons local/global ne sont jamais converties en GQA. Les paramètres propriétaires non publiés gardent le repli générique CleanMyMap; le simulateur Vartziotis ne reçoit pas automatiquement la reconstruction de forme propriétaire dans les déclarations persistées. Ces ajouts ne changent ni EcoLogits, ni ses facteurs, ni ses résultats historiques. Le contrôle de capacité matérielle est distinct des coefficients énergétiques GH200 et reste indéterminé lorsque la configuration, les précisions, le batch ou le nombre d'accélérateurs manquent.
   - Claude Fable 5.2 et Claude Haiku 5.5 conservent leurs scénarios hypothétiques bas/central/haut; ceux-ci ne sont évalués que dans la simulation architecturale CMM explicitement choisie. GPT-6.1 Terra reste `SELECTION_ONLY` avec repli générique; l'hypothèse obtenue par ratio tarifaire est conservée au dossier candidat, hors calcul actif. DeepSeek sépare les identités historiques `deepseek/deepseek-v4-pro` et `deepseek/deepseek-v4-flash` (version effective inconnue, donc repli générique), des identités versionnées V4-Pro-0813 et V4-Flash-0731 et des alias API mutables. L'alias `deepseek-v4-pro` sert actuellement V4-Pro-0813 (49 B actifs / 1 600 B totaux documentés); `deepseek-flash`, `deepseek-v4-flash` et `deepseek-v4-flash-vision-exp` servent actuellement V4.1-Flash-1017 (8 B actifs en entrée, 16 B en sortie, 552 B totaux). Ces valeurs effectives ne réécrivent pas les snapshots historiques. Les niveaux natifs référencés restent propres à la version et à l'API : V4-Pro-0813 low/high/max, V4.1 Flash low/high/max, sources API DeepSeek et dates de changement dans les owners du catalogue. Chaque contrôle natif doit référencer une identité sélectionnable.
   - Parmi les 147 contrôles candidats, 53 lignes sont marquées confirmées par leurs sources; seules les capacités vérifiées pour une identité et une API précises sont exposées. Les contrôles natifs retenus s'appuient notamment sur les pages modèles OpenAI [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra), [GPT-6 Sol](https://developers.openai.com/api/docs/models/gpt-6-sol) et [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra), et la documentation [Effort Claude](https://platform.claude.com/docs/en/build-with-claude/effort). L'effort est une métadonnée comportementale native, propre au fournisseur et au modèle; ce n'est ni l'architecture, ni un budget de tokens. Aucun multiplicateur énergétique n'en découle. Les lignes candidates observées mais dont l'API ou l'identité demeure à vérifier restent non proposées. Le dossier candidat est encore présent localement et non publié; il n'a pas été nettoyé, car ses sources de travail ne sont pas toutes reçues comme faits canoniques.

5. **Intégration de la méthodologie EcoLogits** : les calculs d'inférence textuelle qualifiés sont délégués à la version installée exacte de `@ecologits/ecologits.js` (licence MPL-2.0; réception 3.1.0, référentiel Python 0.12.0, SHA scientifique et vecteurs 0.3.0 consignés dans `ecologits-reception.json`). L'adaptateur CleanMyMap normalise les entrées, vérifie le contrat par requête, maintient la provenance des facteurs et projette les sorties du DAG officiel vers les unités et champs historiques nécessaires au produit. Il n'existe pas de second calcul GPU/latence officiel dans le runtime. Les références du port historique restent consultables au commit `bff6212fa0a6d2f1d39658b20fe41b4040f48fe7`.

   - La parité installée est couverte par huit vecteurs scalaires extraits du tag officiel courant, ainsi que par les tests de paramètres personnalisés et de contrat de l'adaptateur (`ecologits-parity.test.ts`, `ecologits-adapter.test.ts`). Ces tests vérifient la version installée contre les valeurs attendues ; ils ne constituent pas une mesure d'exécution d'un fournisseur.
   - La qualification EcoLogits exige une granularité explicite `PER_REQUEST`, un compte absent ou égal à 1, une architecture admissible avec preuve et des tokens de sortie explicites. Les tokens d'entrée et totaux ne sont pas assimilés aux tokens générés ; les compteurs en cache et de raisonnement ne sont pas doublement comptés. Le préfill isolé n'est pas extrapolé.
   - Une architecture estimée ou un intervalle ne devient pas une donnée publiée par le fournisseur. Les usages agrégés non ventilés restent des scénarios génériques ou `NA`. L'inférence locale sans mesure ou méthode compatible n'est pas extrapolée depuis le modèle cloud H100.
   - Les facteurs régionaux historiques FR et US restent prioritaires pour le carbone. Pour les autres pays physiques explicitement déclarés, le mix national installé dans EcoLogits fournit un proxy d’usage lorsqu’il existe. Son périmètre peut différer des émissions directes de production et sa trace conserve cette qualification. La conversion ISO alpha-2 vers alpha-3 suit [CLDR 48.0.0](https://github.com/unicode-org/cldr-json/blob/48.0.0/cldr-json/cldr-core/supplemental/codeMappings.json). Une région inconnue ou un mix absent ne reçoit aucun facteur mondial automatique. La résidence, la langue, le prix et le territoire de collecte ne déterminent jamais la région d’inférence.
   - L’eau indirecte est résolue indépendamment du carbone et du WUE direct sur site. Le facteur historique LBNL reste réservé aux États-Unis. Les autres facteurs hydriques proviennent des mix EcoLogits compatibles, à l’exclusion des valeurs signalées comme repli mondial. Le total hydrique exige les deux composantes. Les composantes IT et site restent distinctes et le PUE est appliqué une fois.
   - Une durée ou un débit explicitement renseigné prime sur les hypothèses de déploiement. Les valeurs de déploiement EcoLogits sont utilisables comme hypothèses pour une identité de version et un opérateur explicitement concordants. Elles ne prouvent ni le site ni la région du service. Les snapshots historiques ne sont pas recalculés.
   - Les résultats restent des estimations à couverture limitée, non des mesures du fournisseur et non des compensations physiques. Les émissions incorporées ne se cumulent pas avec une majoration ACV historique pour une même charge. Les modalités image, audio et vidéo ne sont pas couvertes par ce calcul textuel.
   - Sur le build de réception, le total des chunks client est de 227 fichiers, 13 664 275 octets bruts et 3 974 552 octets gzip, contre 13 539 725 bruts et 3 960 640 gzip dans la baseline mesurée sur le même checkout avant substitution : delta global **+124 550 octets bruts (+0,92 %) et +13 912 octets gzip (+0,35 %)**. Le manifeste client de `/methodologie` référence sept chunks d'amorçage totalisant 720 861 octets bruts / 223 342 gzip, chunks partagés inclus. La composition de chunks des routes ciblées peut évoluer entre builds ; la mesure comparative est le total navigateur de l'application, pas la seule part incrémentale du paquet.
   - Le build production s'est compilé et a généré 182 routes statiques ; l'envoi de sourcemaps Sentry a été sauté car la configuration est incomplète. Aucun déploiement n'est impliqué par cette mesure.
   - Herméticité absolue entre engagements contractuels market-based et inventaire physique location-based.

## Lecture correcte

Le protocole n'a pas pour but de sur-vendre l'impact. Il sert a rendre l'impact comparable, discutable et ameliorable.

## Attribution individuelle post-action

Les participations finales proviennent exclusivement de `action_participants`.
Une mesure individuelle saisie par l'organisateur autorisé de l'action ou par
un administrateur reste une observation brute attachée à la participation :
masse de déchets hors mégots, condition et méthode ; nombre de mégots et/ou
masse, condition et provenance. Une mesure `NULL` n'est pas un zéro, et une
valeur dérivée ne remplace jamais la valeur brute. Une version de conversion
inconnue ne produit jamais une masse estimée à `0` : le nombre de mégots peu
rester connu, mais la masse reste indisponible et sa provenance `unknown` es
conservée. Un `mass_kg` source égal à `0` garde au contraire la provenance
`measured`.

Pour les mégots individuels, une participation confirmée peut porter plusieurs
lots indépendants. Chaque lot conserve sa source, son état, sa provenance e
les versions de conversion ; les résultats par lot sont calculés une seule
fois puis additionnés pour produire le total comparable du participant. Ce
total est une attribution du bilan collectif : il n'est jamais ajouté une
seconde fois à `actions.cigarette_butts`. Les mesures individuelles comptées e
estimées restent distinguées dans le récapitulatif ; les participations non
mesurées continuent de recevoir le reliquat ou la quote-part selon le moteur
existant.

Un PATCH individuel partiel ne porte que sur les champs explicitement présents.
Les lots, résultats dérivés, versions et provenances omis sont repris comme
snapshots persistés, sans être repassés dans le proxy courant. Leur recalcul
nécessite un remplacement explicite des lots ou une réconciliation scientifique
autorisée. Les qualificatifs historiques absents restent `NULL` ; ils ne son
pas remplacés par `sec`, `propre` ou une méthode `inconnue`. Une version de
conversion inconnue conserve sa valeur historique et reste non recalculable.

La limite de stockage des lots individuels est celle de la projection
`action_participants` : `500 000 000` mégots après conversion et arrondi par
lot. Elle est distincte de la limite collective de `5 000 000` mégots ; elle
n'introduit aucun nouveau coefficient ni aucune addition au total de l'action.
Le serveur refuse un dépassement avant SQL. La persistance revalide dans une
RPC atomique que l'action est approuvée, que le participant est confirmé e
que l'organisateur ou l'administrateur conserve son droit au moment de la
mutation ; une perte d'éligibilité ne produit aucun effet secondaire de
succès.
La concurrence est contrôlée par le jeton `action_participants.updated_at`
capturé avec la lecture initiale. La RPC verrouille dans un ordre stable
action, participation, organisateurs puis rôle projeté ; une révision obsolète
retourne `revision_conflict` sans écrire. Le serveur relit l'état courant e
reprend au plus une fois le PATCH partiel depuis ses seuls champs explicites.
Un rejeu identique est traité comme un no-op et ne recrée pas d'audit, de
notification ou de progression.

Le moteur d'estimation photo du formulaire `/actions/new` est conservé pour
les itérations futures mais désactivé tant que sa maturité et sa validation ne
sont pas suffisantes. Une photo de bilan reste une pièce documentaire et ne
produit actuellement aucune masse, confiance ou intervalle affiché dans la
saisie ; les comparaisons visuelles déchets et mégots restent des repères
comparatifs fondés sur `action_collection_reference_averages_v1()`, séparés des
mesures déclarées et du score cartographique. Cette RPC calcule, pour chaque
métrique, la moyenne arithmétique des ratios par participant sur les actions
approuvées, publiques, terminées et datées, sans remplacer les valeurs
absentes par zéro. Chaque métrique conserve son propre nombre d'actions
sources ; l'interface masque la comparaison en dessous de deux sources. Le
dénominateur reste le nombre réel de participants :
`effective-volunteer-units-v1` n'est pas mélangé à cette population historique.
Les pictogrammes et la flèche indiquent un écart descriptif à la moyenne, pas
une performance environnementale démontrée.

La quote-part additive est conservatrice : les participations confirmées
mesurées utilisent leur mesure exacte ; les confirmés non mesurés se partagen
uniquement `totalAction - somme(mesures exactes)`. Si le total collectif es
inconnu, les mesures connues restent disponibles et les autres valeurs son
`NA`. Un dépassement du total connu est une incohérence, sans reliquat négatif,
et bloque l'éligibilité à de nouveaux crédits Mohs pour la métrique concernée.

Pour la gamification uniquement, la masse brute de déchets reçoit l'hypothèse
versionnée `impact-terrain-2026-waste-moisture-v1` : `sec = 1,0`, `humide =
0,7`, `mouille = 0,4`. L'équivalent sec est donc `masse_brute × facteur` ; il
ne modifie ni la masse collective ni les rapports. Le moteur canonique porte la
version `impact-terrain-2026-butts-mass-v3` pour les nouvelles saisies ou les
modifications explicites, tandis que chaque mesure historique conserve sa
version et sa valeur. Un nombre compté explicitement est prioritaire sur toute
conversion de masse ; une mesure historique sans version reconstructible n'es
jamais recalculée avec une version courante.
Une ancienne paire nombre/masse reste une mesure legacy unique et n'est jamais
interprétée comme deux lots.

Le total physique de présence reste séparé de cette attribution :
`participantsCount = childrenCount + adultCount + retiredCount` inclut les
enfants pour les statistiques de participation. Il ne constitue jamais le
dénominateur d'une quote-part personnelle. Celui-ci compte uniquement les
comptes `action_participants` confirmés, une ligne confirmée représentant une
unité d'attribution ; les enfants accompagnants, `volunteersCount`,
`effectiveVolunteerUnits`, `adultCount` et `retiredCount` en sont exclus. La
contribution d'un enfant est comprise dans celle du compte accompagnateur.

### Répartition publique des mégots par éta

La projection publique `impact-terrain-public-2026.09-v9` additionne les
résultats courants canoniques des lots persistés séparément pour `propre`, `humide` e
`mouille`. Elle transporte aussi, par état, les masses mesurées ou estimées,
leur provenance et leur version de conversion : elle ne reconvertit jamais les
unités en SQL et ne remplace pas le total d'action source. Le moteur TypeScrip
fournit les résultats courants des lots volumétriques à la reconstruction SQL.
Les actions
historiques sans résultats de lots utilisent encore leur qualification
`megotsCondition` lorsqu'elle est fiable ; une provenance absente ou ambiguë
n'est pas attribuée artificiellement à un état ni à un facteur de masse.
Les compteurs incrémentaux et le RPC de reconstruction sont remplacés
atomiquement sous le verrou existant ; les snapshots historiques resten
inchangés et un snapshot CURRENT incompatible n'est pas servi.

La couverture publique des déchets (`waste_source_count`) est calculée sur la
même population que la projection incrémentale : contributions canoniques
éligibles, dans la fenêtre active, jointes à la mesure brute
`actions.waste_kg`. Une valeur non nulle et valide, y compris `0`, est comptée ;
`NULL` ne l'est pas. Les marqueurs techniques des métadonnées ne sont pas
réévalués par la RPC de synthèse et ne peuvent donc pas exclure une action déjà
classée éligible par la contribution canonique.

## Effectifs, collecte et attribution individuelle — CURRENT

`volunteers_count` décrit l'effectif physiquement présent, sans prouver que
chaque personne a participé au ramassage. Le bilan peut enregistrer
`collectors_count`, nombre de personnes ayant effectivement ramassé ; `NULL`
signifie que l'information manque. Pour un compte à présence confirmée,
`action_participants.collection_status` distingue `collected`, `not_collected`
et `NULL` (inconnu).

Au bilan, `volunteers_count` est saisi comme un entier de 1 à 500. Les nombres
d'enfants et de retraités sont facultatifs et restent `NULL` lorsqu'ils son
inconnus ; leur somme ne peut dépasser le total. `adult_count` est dérivé
uniquement lorsque ces deux catégories sont connues. Une seule catégorie connue
est conservée telle quelle, sans adulte calculé ni unité opérationnelle
imputée. Le défaut de `collectors_count` égal au total est identifié comme une
hypothèse proposée et suivie jusqu'à modification ; une saisie confirmée e
l'acceptation explicite d'un défaut historique ont des provenances distinctes.
La simple réouverture d'une action historique conserve ses valeurs et ses
`NULL`, sans réappliquer ce défaut.

La référence globale `action-collection-reference-averages-v2` divise les
mesures collectives admissibles par le `collectors_count` connu et strictemen
positif conservé dans le snapshot courant admissible. Les edits en attente ne
remplacent ni ces mesures ni ce dénominateur ; une révocation courante retire
immédiatement la source. Le formulaire applique ce ratio au décompte des collecteurs déclaré
pour l'action courante ; faute de ce décompte, il ne calcule pas la comparaison
globale. Les références contextuelles gardent leur formule distincte
`effective-volunteer-units-v1`. La RPC v1 et ses observations restent des
éléments historiques utilisant l'effectif antérieur ; elles ne sont pas
fusionnées avec la nouvelle population.

Dans l'attribution individuelle `collectors-v1`, une mesure personnelle exacte
reste attachée au compte qui l'a fournie. Le reliquat collectif connu se
répartit uniquement entre les comptes confirmés explicitement marqués
`collected` qui n'ont pas de mesure exacte, et seulement si leur nombre
correspond au `collectors_count` agrégé connu. Si le décompte est inconnu, nul,
ou si l'identification des ramasseurs est partielle, les quotes-parts son
indisponibles. Les mesures exactes restent conservées comme telles.
`not_collected` et `NULL` ne reçoivent pas de part automatique. Une mesure
individuelle positive sous `not_collected` ou plus de statuts `collected`
confirmés que le décompte agrégé est refusé par la persistance. Les écritures
liées à une même action sont sérialisées en base pour vérifier ces invariants
au commit. Ce contrat n'altère pas `effective-volunteer-units-v1` et ne
transforme pas une absence de statut ou de décompte en zéro.

Les rapports distinguent l'effectif présent (`volunteers_count`), le nombre
agrégé connu de ramasseurs (`collectors_count`) et les unités bénévoles
pondérées de `effective-volunteer-units-v1`. Les moyennes par ramasseur son
des ratios calculés à partir des mesures collectives et des seuls décomptes
connus et strictement positifs ; elles ne sont pas des mesures individuelles.
Les rapports ne projettent pas les mesures personnelles des participants.

## Mon empreinte IA et objectifs de collecte — CURRENT

Le [plan volontaire 2027 de CleanMyMap](../plans/rapport_impact/impact_IA/09-plan-reduction-impacts.md#engagement-volontaire-2027--collecte-et-contribution-climatique) applique le solveur V2 aux cibles illustratives de 4,14, 6,74 et 10,96 tCO₂e. Les projections de collecte et la contribution envisagée restent distinctes des réalisations et de l'empreinte IA.


Le registre scientifique partagé conserve le facteur France 2024 comme valeur
par défaut historique. `electricity-fr-rte-consumption-2025` (20,0 gCO₂e/kWh)
est une variante régionale opt-in; elle ne prouve pas le lieu d'inférence d'un
fournisseur. En l'absence de région physique connue, le carbone reste `NA`.

Les mesures d'énergie distinguent `IT_FULL`, `FACILITY` et `LOCAL_WALL`. Une
mesure `FACILITY` comprend déjà le PUE; une mesure `IT_FULL` ne produit pas de
total de site sans PUE. L'énergie locale à la prise murale reste distincte de
l'IT et de l'énergie de datacenter; la part incrémentale n'est calculée que si
une puissance à vide est déclarée. `pueApplied` indique explicitement si le
PUE a été appliqué aux kWh IT du calcul. Les scénarios textuels bas/central/hau
restent des hypothèses versionnées et ne sont pas des mesures fournisseur.
Pour une requête éligible, l'adaptateur utilise le DAG officiel de la version
installée exacte de `@ecologits/ecologits.js` (MPL-2.0; réception courante
décrite dans `ecologits-reception.json`). Les paramètres proviennent du
référentiel installé uniquement pour les identités exactes dont les valeurs
concordent avec le catalogue historique à la précision publiée. Les valeurs
historiques non couvertes restent disponibles; les plages et avertissements
EcoLogits sont des estimations documentées, non des observations et non des
scalaires de calcul. La version JavaScript, le référentiel amont et le SHA
scientifique restent distincts et sont consignés dans les métadonnées de
réception. Le facteur électrique RTE et le facteur hydrique indirec
LBNL restent inchangés : les mixes EcoLogits n'ont pas une équivalence de
frontière et de millésime démontrée avec eux.
L'entrée historique `measuredEnergyKwh` conserve son interprétation IT pour
`cloud_api`; avec `local_device`, faute de frontière physique, ses résultats
énergétiques et dérivés restent `NA`. La conformité EcoLogits demande aussi
une qualification `PER_REQUEST` explicite et `requestCount` absent ou égal à
1; les agrégats non ventilés restent des scénarios proxy ou `NA`.

La composition commune privilégie le DAG officiel EcoLogits pour les données
compatibles. Une mesure énergétique qualifiée reste prioritaire. La matrice
reconstruit les agrégats en profils de requêtes en conservant les compteurs et
qualifie les répartitions non observées. Lorsqu’une référence EcoLogits fournit
une plage sans scalaire central, les bornes sont calculées par le DAG. Le point
affiché est la moyenne géométrique des deux résultats par indicateur, avec les
bornes conservées dans le snapshot. Cette sensibilité CleanMyMap ne constitue
ni un paramètre architectural publié ni un intervalle de confiance statistique.
Le point géométrique porte la méthode `ECOLOGITS_GEOMETRIC_SENSITIVITY`.
Ses paramètres architecturaux centraux restent inconnus. Les traces des bornes
conservent leurs méthodes, architectures et facteurs par indicateur. Seuls les
facteurs communs aux deux bornes figurent directement dans la trace centrale.
Les replis génériques restent qualifiés lorsque les données nécessaires manquent.

« Affiner l’estimation » est fermé par défaut. Son ouverture, les métadonnées
et le prix API ne modifient pas la méthode. L’activation de l’extension physique
entrées/cache/attention KV appelle le modèle analytique CleanMyMap versionné
dans `cleanmymap-cache-energy.ts`. Il remplace l’énergie physique de référence
pour cette charge. Le serveur, le GPU et le PUE sont comptés une seule fois.
Les facteurs régionaux existants projettent le carbone et l’eau, selon leur
périmètre. Les impacts incorporés et l’ACV non modélisés restent NA. Cette
extension ne constitue pas un calcul officiel EcoLogits.
La couverture est recalculée sur les quantités effectivement produites par
l’extension. Les modalités déclarées sans méthode restent signalées `NA`, même
lorsque le texte est calculable. Les snapshots enregistrés et les objectifs qui
en dérivent conservent leur méthode et leurs valeurs historiques.

Les compteurs entrée, cache lu et sortie sont requis pour l’extension. Les
géométries documentées sont privilégiées. Une géométrie GQA de référence pour
un modèle propriétaire et une distribution uniforme des requêtes exigent
chacune un consentement explicite. Les limites de contexte et les conflits de
précision KV sont contrôlés par les owners existants. Une capacité mémoire
indéterminée reste qualifiée comme telle. Une extension incompatible reste
indisponible avec sa raison et conserve les indicateurs calculables de la
référence EcoLogits. L’affichage, la collecte V2, le plan d’action et le snapshot serveur
consomment la même estimation retenue. Les simulations indépendantes restent
accessibles dans les espaces pédagogiques dédiés.

L'hébergement se teste séparément; une région inconnue ne reçoit aucun facteur
américain par défaut.
Le formulaire peut conserver un total agrégé sans fabriquer de comptes d'entrée
ou de sortie; sa reconstruction est étiquetée `ASSUMPTION`. Une ventilation
détaillée, un nombre de requêtes, le cache, les compteurs de raisonnement,
l'infrastructure et l'énergie mesurée restent facultatifs. Les résultats
présentent les indicateurs calculables du DAG et conservent les autres à `NA`.
La saisie simple utilise trois catégories exclusives du total, entrée traitée
hors cache lu (écritures cache incluses), cache lu et sortie (raisonnement
inclus). Les trois catégories partagent le mode pourcentage ou volume absolu.
Deux catégories et le total déterminent le reste, et trois volumes absolus
déterminent le total. Les volumes acceptent tokens, milliers, millions et
milliards avec décimales converties en tokens entiers. Une valeur vide reste
inconnue. Une contradiction bloque le calcul de cette ventilation sans effacer
les saisies. Les détails facultatifs de cache écrit et de raisonnement sont
réconciliés avec ces catégories. Les pourcentages sont des hypothèses et les
restes sont dérivés. Pour un total seul, chaque scénario sélectionné fournit la
même ventilation hypothétique aux calculs physiques et au prix API. Un cache
écrit inconnu peut être supposé nul pour le prix indicatif avec cette hypothèse
explicitement tracée. La saisie simple n’active pas l’extension CleanMyMap.
Les aperçus se mettent à jour après saisie et conservent les indicateurs
indisponibles distincts de zéro. Les snapshots historiques ne sont pas recalculés.
Les identités de modèle, fournisseur/version et niveaux natifs disponibles
viennent du référentiel canonique; l'effort natif affiché en simulation es
une métadonnée temporaire et n'est jamais un multiplicateur ni un budget de
tokens.

Le niveau « Données par requête » n'est activé que pour un enregistremen
portant un identifiant explicite d'appel d'inférence et des compteurs disjoints
suffisants; sa date est conservée lorsqu'elle est valide et disponible. Les termes préfill, attention et génération sont calculés
pour chaque appel admissible puis sommés; une agrégation préalable des volumes
ne remplace pas cette somme. Un identifiant de session, un tour Codex, un
message ou une réponse API incluant un appel d'outil ne suffit pas à déduire un
appel physique. Les journaux Codex ordinaires à compteurs cumulés gardent leur
reconstruction et restent agrégés lorsque l'identité d'inférence manque. Les
relevés qui n'exposent que des totaux gardent le proxy agrégé, ses hypothèses
de nombre/distribution de requêtes et ses avertissements. La couverture
individuelle, la part estimée à partir d'agrégats et la part non calculable
restent séparées. Les compteurs absents restent `null`; un zéro n'est conservé
que s'il est explicitement rapporté.

Le moteur énergétique cache-aware CleanMyMap suit les équations 13–22 et les tableaux
IX–XI de Vartziotis et al. ([arXiv:2611.20873v1](https://arxiv.org/html/2611.20873v1)). Pour chaque inférence,
`T_fresh = entrée traitée (cache écrit inclus)`, `T_cached = cache lu`,
`T_ctx = T_fresh + T_cached` e
`A = T_sortie × T_ctx + T_sortie × (T_sortie − 1) / 2`. Les contextes lus en
cache participent donc à l'attention complète. Leurs lectures sont comptées
une fois dans ce terme d'attention; aucun coût fixe par token caché ni seconde
lecture séparée ne leur est imputé.
L'équation 23 porte sur le carbone incorporé; elle est hors de ce moteur
énergétique et n'est pas comprise dans les huit contributions ci-dessous.

La décomposition est conservée en huit postes, en joules : (1) calcul dense de
prétraitement `α K N T_fresh`, (2) attention du prétraitemen
`α 2 L d T_fresh T_ctx`, (3) calcul dense de génération
`α K N T_sortie`, (4) attention de génération `α 4 L d A`, (5) lectures KV
`e_mem η(N) s_attention(N) b_KV A`, (6) écritures KV
`e_mem η(N) b_KV (T_fresh + T_sortie)`, (7) accès paramètres
`e_mem η(N) b_w N γ(N)` par requête et (8) serveurs hors GPU. Les constantes
de référence sont GH200/Hopper : `α=0,52 pJ/op`, `e_mem=11,68 pJ/bit`,
`K=6`, poids et KV à 16 bits, `N0=24 B`,
`γ(N)=0,1 (N/N0)^0,8`, `η(N)=1+0,8 (N/N0)^0,8` e
`s_attention(N)=1+1,5 (N/N0)^0,9`. N est le nombre de paramètres actifs;
les paramètres totaux ne servent qu'à l'allocation de capacité GPU selon
l'équation 20 (80 GB par GPU, arrondi à la puissance de deux supérieure).
Le terme GPU analytique représente déjà le modèle entier et n'est jamais
multiplié par le nombre de GPU.

Quand des dimensions documentées et liées à la version existent, le moteur les
utilise avec leur mécanisme d'attention et leur source. La compatibilité des
têtes MHA/GQA/MQA est vérifiée indépendamment des nombres de paramètres. MLA,
attention sparse, locale ou hybride ne sont pas ramenées à une GQA globale.
Les dimensions sont distinguées : `modelDimension` est le hidden size `d_model`,
`queryProjectionDimension = query_heads × head_dim`, et `kvDimension = kv_heads ×
head_dim`. Les équations de calcul d'attention Vartziotis utilisent explicitemen
`d_model`; leur transfert n'est retenu que si la projection Q documentée égale
`d_model` et que les dimensions par tête Q/KV sont compatibles. La [configuration
officielle Qwen3-30B-A3B](https://huggingface.co/Qwen/Qwen3-30B-A3B/raw/main/config.json)
documente hidden size 2 048, projection Q 4 096 et KV 512. La géométrie es
conservée, mais la compatibilité des équations n'est pas démontrée : énergie
hybride `NA`, avec qualification dédiée. Les architectures canoniques primen
sur les métadonnées importées; une URL et un objet d'import ne vérifient pas
scientifiquement ces valeurs. Toute métadonnée importée utilisable hors d'une
configuration canonique reste qualifiée comme non vérifiée.
Quand la forme n'est pas documentée, seul un scénario explicite
`EXPLICIT_LLAMA_REFERENCE_SHAPE` peut utiliser `L` et `d` dérivés de N par
`N ≈ 12 L d²`, le rapport d'aspect Llama‑3 70B et `d_KV=1 024`; ce scénario
reste une extrapolation d'architecture, jamais une architecture observée.
Les dimensions documentées n'annulent pas les limites de calibration: la taille
du modèle, la longueur du contexte, l'architecture et le matériel sont qualifiés
séparément. Les coefficients publiés restent ceux du scénario GH200; un autre
accélérateur importé entraîne une substitution GH200 explicitement signalée.
La capacité du scénario de référence reste contrôlée pour les poids et le cache
KV au batch 16, en conservant l'allocation GPU de l'équation 20 fondée sur les
poids seuls; ce contrôle n'augmente ni ne réduit silencieusement le nombre de
GPU. En complément, un matériel importé peut être comparé à un profil mémoire
physique versionné (A100, H100, H200, GH200, B200 ou TPU) uniquement si le
nombre d'accélérateurs, le batch, les précisions poids/KV, les compteurs et une
architecture compatible sont connus. Le contrôle utilise poids + cache KV,
signale un dépassement ou reste indéterminé; un ajustement théorique inférieur
à la mémoire physique ne prouve pas l'exécutabilité, car activations, espaces de
travail et allocations du runtime sont omis. Ces profils ne fournissent aucun
coefficient énergétique et ne remplacent pas le matériel de référence GH200.
Une ventilation non calculable, une capacité dépassée ou une contribution hors
périmètre produit un résultat partiel/NA et garde ses compteurs connus visibles.

Dans l'interface CleanMyMap, les agrégats sans contexte mesuré ne reçoivent pas
automatiquement une distribution de requêtes. L'utilisateur peut activer un
scénario agentique explicite avec 32k, 128k ou 256k tokens de contexte, batch
4/16/64, PUE 1,10/1,20/1,40 et cache KV 8/16 bits lorsqu'ils sont compatibles.
Ce sont des hypothèses CleanMyMap modifiables, non des statistiques fournisseur;
elles ne s'appliquent pas aux requêtes conversationnelles par défaut. Les limites
de contexte et la mémoire poids + cache KV sont contrôlées sans redimensionner
l'allocation GPU de référence. Les requêtes disponibles sont estimées
individuellement; les agrégats indiquent le nombre et la distribution uniforme
hypothétique retenue, avec leurs limites de reconstruction. Les sensibilités
architecturales (bornes de modèle), au contexte, au batch, à la précision KV e
au PUE restent séparées. Pour une plage de paramètres, le centre énergétique
est la moyenne géométrique des énergies calculées aux deux bornes; ce n'est pas
une médiane observée.

Les limites de contexte sont des contraintes, jamais des observations d'usage.
Le catalogue canonique distingue l'identité/version du modèle, l'API ou le
déploiement documenté, l'application cliente et sa configuration effective.
Chaque plafond exploité porte une source officielle, un identifiant/version de
source, une date de revue et ses limites; une fenêtre d'un déploiement tiers
n'est pas transférée à l'API du fournisseur ni à une application cliente.
Pour une requête, le moteur privilégie les longueurs observées d'entrée/sortie,
puis les distributions observées; si seuls volume d'entrée et requêtes sont
connus, leur quotient est une moyenne reconstruite qualifiée comme proxy
agrégé uniforme, qui ne révèle pas la distribution réelle ni son maximum.
Quand seule la fenêtre effective est connue, les sensibilités 25 %, 50 % et
90 % sont des hypothèses modifiables de remplissage, jamais une statistique
observée. Le plafond combiné entrée + sortie, les limites d'entrée/sortie
distinctes et la mémoire poids + cache KV sont contrôlés lorsqu'ils sont
documentés; la mémoire théorique ne prouve pas l'exécutabilité. Sans contexte
effectif documenté, aucune sensibilité propre au modèle n'est calculée. Un
scénario générique explicitement choisi reste générique.

Les politiques Codex/Work, Claude Code et Antigravity sont séparées des
capacités API. Les fenêtres d'application ne sont renseignées que si une source
officielle les associe à une version et à un modèle précis. Claude Code expose
une compaction automatique configurable et Antigravity indique un avertissement
à 80 %; ni l'un ni l'autre ne fournit ici un seuil universel de compaction
transposable à tous les modèles. Les budgets des règles Antigravity sont des
sous-budgets, pas la fenêtre du modèle. Les profils Code, Économie, Art et
Bibliographie personnalisent uniquement les conseils pédagogiques; ils ne
modifient jamais la longueur de contexte, les paramètres physiques ni les
coefficients énergétiques. Les architectures sparse, hybrides ou spécifiques
gardent leurs propres limites et mécanismes; elles ne sont jamais ramenées à
une GQA globale.

Le tableau II donne, pour l'appel typique Claude Sonnet 4.6, 804 tokens nouveaux,
153 355 tokens lus en cache et 389 tokens générés, avec un résultat hybride
cache-aware de 11,5 Wh. Ce nombre publié n'est pas reproduit comme vecteur
validé: le tableau ne rend pas identifiables les paramètres actifs/total exacts,
la latence effective de cet appel ni la convention exacte de scénario/allocation
incorporée utilisée pour cette ligne. Le test numérique indépendant conserve les
trois compteurs et calcule les huit postes sous une architecture Llama‑3.1‑70B
documentée et le scénario GH200 explicite; il vérifie les équations, sans
prétendre reproduire les 11,5 Wh de Claude.

Pour le workload réel agrégé de 3 829 appels API du tableau IV, l'étude rapporte
environ 9,89 kWh EcoLogits, 36,8 kWh pour le scénario sans coût de cache explicite,
248 kWh cache-aware et 456 kWh sans réutilisation. Ces valeurs publiées
caractérisent leurs traces et leur distribution; elles ne sont pas imposées au
scénario synthétique CleanMyMap et ne sont pas déclarées reproduites sans les
traces, paramètres, latences et conventions d'allocation correspondants. Le
vecteur synthétique CleanMyMap de 1 milliard de tokens (980 M lus en cache,
17 M traités et 3 M générés) est testé séparément sur architectures compatibles
et contextes 32k/128k/256k; les contextes incompatibles avec une limite
documentée produisent `NA`.

La référence OpenAI [*Inference Water and Energy Use*](https://cdn.openai.com/pdf/inference-energy-and-water-use.pdf)
décrit une cohorte échantillonnée d'interactions ChatGPT/Codex et ses résultats
par interaction. Elle sert uniquement de comparaison de périmètre par
interaction, jamais à déduire un facteur universel par token.

Une architecture scalaire contradictoire, asymétrique, seulement hypothétique,
ou inconnue ne reçoit pas de résultat hybride. Batch par
défaut 16; le temps de génération alloué aux serveurs est limité par la latence
mesurée lorsqu'elle est disponible, sinon estimé par l'équation 21. Le poste
serveur suit l'équation 22 (`1 200 W` pour 8 GPU), puis le PUE par défaut `1,20`
est appliqué une seule fois après addition GPU + serveur. Les paramètres PUE
déclarés modifient seulement cette dernière projection. Les transferts distants,
stockage prolongé du cache, capacité inactive, entraînement et outils externes
restent hors frontière ou `NA`.

Les agrégats sans traces de requête gardent la qualification de proxy : la
ventilation uniforme et indépendante par classe de compteurs, le nombre de
requêtes et le contexte moyen supposé sont visibles et ne prétendent pas
reconstituer leur distribution réelle. Le moteur calcule ces profils puis les
somme; il ne remplace jamais `Σ(T_ctx × T_sortie)` par le produit de totaux.
Les cas sans paramètres scalaires documentés restent non calculables; ils ne
reçoivent ni architecture centrale inventée ni hypothèse `CMM_HYPOTHESIS`
automatique. EcoLogits et son DAG physique restent inchangés.

SIMPLE reste un comparateur expérimental indépendan
([arXiv:2611.03330v2](https://arxiv.org/html/2611.03330v2), équation 22 et tableau 9),
avec les coefficients publiés `θ0=-1,866×10⁻³`, `θ1=3,308×10⁻¹¹`,
`θ2=1,041×10⁻⁹`, `θ3=2,020×10⁻⁷`. Son résultat est calculable seulemen
pour une configuration compatible dense MHA/GQA, H100 et TensorRT‑LLM; il ne
remplace pas l'estimation hybride GH200. Le contrôle numérique indépendan
Llama‑3.1‑8B reproduit les exemples cache nul/intégral du tableau 8 :
138,1 J (5 k entrées, 247 sorties), 1 787,7 J (68 k entrées non cachées) e
668,7 J (5 k entrées nouvelles + 63 k cache lu). Les coefficients SIMPLE
sont ajustés à des traces H100/TensorRT‑LLM et n'établissent ni une mesure du
service courant ni une équivalence avec l'inférence GH200.

L'export local du parcours par requête est une allowlist de métadonnées e
compteurs normalisés; il exclut prompts, réponses, contenu d'outils, code,
payloads bruts et secrets. Le fichier est analysé dans le navigateur et n'es
pas envoyé ni persisté. Les traces source sans appel individuel explicite ne
sont pas converties en appels par heuristique. Le contrat structuré Codex
`InferenceCall` distingue `inference_call_id`, modèle, fournisseur et `usage`
des IDs de tour/session; seuls des exports qui conservent cette identité
peuvent alimenter le calcul individuel
([source Codex](https://github.com/openai/codex/blob/main/codex-rs/rollout-trace/src/model/conversation.rs)).

Les métadonnées optionnelles d'infrastructure incluent le nombre d'accélérateurs,
la taille de batch et les précisions poids/KV. Une qualification mémoire
distincte estime seulement le minimum théorique « poids + cache KV » pour une
requête, sa taille de contexte et les équipements explicitement déclarés. Elle
compare ce minimum à la capacité physique totale du profil versionné; elle ne
prouve ni le partitionnement possible du modèle, ni la mémoire libre, ni la
configuration réellement déployée. Activations, buffers, fragmentation e
surcoûts du runtime sont omis, donc « tient » n'est qu'une borne basse. Si le
profil, l'identité/version du modèle, le batch, les compteurs ou une précision
manquent, l'état reste indéterminé. Les profils GPU/TPU, leur unité et leurs
sources sont des références de capacité seulement: ils n'ajoutent ni ne
transfèrent de coefficient d'énergie. Les coefficients analytiques restent ceux
du scénario GH200 canonique, sans ajustement d'après le matériel importé.

Les configurations architecturales publiées sont versionnées avec leurs
limitations. Le calcul du cache ne consomme que les dimensions globales MHA,
GQA ou MQA compatibles; configurations locales/hybrides, MLA, sparse,
compressées et autres formes non prises en charge restent non calculables. Les
intervalles et avertissements EcoLogits conservent une faible confiance et leur
provenance de registre; ils ne deviennent pas des paramètres confirmés par le
fournisseur. Une hypothèse CMM remplacée reste une trace historique et ne pilote
pas le calcul courant.

Le CLI `ccusage` est épinglé à la version `20.1.3`; ses rapports JSON
quotidiens sont des agrégats locaux et restent dans le niveau agrégé. Le
fixture `fixtures/ccusage-20.1.3/codex-daily.json` est la sortie du CLI épinglé
obtenue depuis un journal de test synthétique, sans donnée personnelle; il
qualifie le contrat JSON exporté, pas l'exhaustivité d'un journal utilisateur.
Les commandes utilisent UTC, une fenêtre `--since`/`--until` et `--no-cost` afin
de ne pas transformer un prix en énergie.

Chaque sortie de l'estimateur porte `scientificTrace` (`ai-footprint-calculation-trace-v1`).
La trace est construite au moment du calcul et expose, par indicateur, sa méthode
effective et sa qualification; l'identité/version du modèle, les paramètres
d'architecture disponibles séparément de ceux effectivement utilisés et leurs
sources; les tokens d'entrée, de sortie, cache et raisonnement,
la granularité, les profils de requêtes; l'hébergement, la région, le PUE, les
mesures et paramètres GPU réellement transmis; les facteurs résolus du registre
(valeur, version, unité, source) et l'équation applicable. Seuls les facteurs
effectivement appliqués à un résultat sont liés à cet indicateur; une référence
disponible mais inutilisée n'est pas une contribution. Une ventilation de cache
inconnue reste `null`, tout comme la quantité non cachée qui en dépend; elle ne
devient pas implicitement zéro ou l'intégralité des entrées. Pour EcoLogits, le
traceur de l'adaptateur conserve aussi le DAG/version/commit installé, les
paramètres de déploiement effectifs et ses sorties intermédiaires pertinentes.
Pour le repli générique, il désigne séparément les coefficients CleanMyMap;
ceux-ci ne sont jamais présentés comme des coefficients EcoLogits.
Chaque indicateur NA porte `method: UNAVAILABLE`, garde sa méthode tentée e
reste nul au sens informatique seulement (`null`), jamais zéro physique. Les
scénarios agrégés incluent leurs profils et traces de requête exacts; une méthode
mixte est déclarée si leurs chaînes diffèrent. Les métadonnées propres à chaque
profil (méthode, qualification, architecture disponible/utilisée, infrastructure,
facteurs appliqués et indicateurs) restent attachées au profil; les champs du
résumé ne reprennent pas silencieusement le premier profil lorsqu'ils divergent.
Les compteurs de la déclaration
restent distincts des ventilations synthétiques qualifiées; les champs inconnus
restent `null`. Les impacts dérivés et le `marketBasedDisclosure` sont recalculés
depuis les totaux agrégés, et la couverture partielle multimodale est conservée.
La matrice de scénarios es
versionnée (`ai-footprint-scenario-matrix-trace-v1`) et réfère toutes ses cases,
profils, architectures, hypothèses d'hébergement et comparables individuels.

### Couverture des usages IA absents des compteurs

Le protocole distingue l'activité physique (toute activité de calcul réellemen
exécutée, généralement non observable par l'utilisateur), l'usage comptabilisé
par un compteur ou export fournisseur, le volume facturé (montant commercial,
qui ne se convertit pas en tokens sans donnée fournisseur), les déclarations de
l'utilisateur et les estimations. Une limite commerciale, un compteur de quota,
un relevé de facturation ou un export partiel ne prouve jamais l'exhaustivité de
l'activité physique.

Pour OpenAI, l'unification progressive des allocations ChatGPT/Codex annoncée
comme démarrant en décembre 2026 concerne l'usage de ces produits qui consomme
l'allocation partagée; la documentation officielle indique explicitement que
les chats Instant n'en consomment pas. L'unification des allocations n'est donc
pas une couverture exhaustive de l'activité physique, même après son déploiemen
([OpenAI Help Center, Understanding ChatGPT and Codex usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits)).
La portée de la fonction et de la période d'observation doit rester associée à
chaque relevé. La même limite de couverture s'applique par méthode aux chats,
agents, tâches automatiques, activités gratuites ou dites illimitées, e
opérations absentes des exports de tous les fournisseurs/plateformes.

Une estimation de couverture peut ajouter au relevé des profils distincts,
qualifiés par fournisseur/produit, modèle ou identité inconnue, profil
d'utilisation, période, provenance et incertitude. Les données importées e
leurs empreintes restent inchangées; les compléments sont séparés et ne son
pas persistés comme compteurs fournisseur. Un complément chevauchant un scope
importé ne s'ajoute pas sans confirmation explicite d'un périmètre disjoint.
Les coûts facturés ne servent pas à reconstituer des tokens. Chaque profil es
envoyé séparément à l'estimateur existant; seuls les indicateurs calculables e
compatibles peuvent ensuite être additionnés. Les champs inconnus restent NA.
Le volume consolidé des profils connus ne constitue pas un plafond de l'usage
physique. Le volume potentiellement manquant est donc affiché comme inconnu,
jamais comme zéro.

Cas historique illustratif propre à CleanMyMap : 15 milliards de tokens Codex
déclarés, complétés par 5 milliards ChatGPT estimés sous l'hypothèse GPT-6.2
Sol en raisonnement élevé du 4 décembre 2026, soit 20 milliards consolidés e
une correction de 33,3 % par rapport aux 15 milliards initiaux. Les 5 milliards
sont une hypothèse, non une mesure; le ratio n'est pas généralisable à d'autres
personnes. Les modèles et périodes exacts de l'historique ne sont pas établis;
aucun modèle unique n'est attribué à toute la période. Les profils Codex e
ChatGPT sont simulés séparément avec le moteur existant.

Le solveur de collecte retourne une trace indépendante
`collection-solver-trace-v1`. Elle photographie l'entrée réellement remise au
solveur, la version de science et d'hypothèses, les objectifs, plafonds, taux,
parts de composition, filières, fractions traitées, rendements, facteurs e
leurs provenances, ainsi que le profil mixte retenu et les équations/limites du
mode cible ou budget. Les profils courants portent l'origine « GPT-6.2 Sol en
raisonnement élevé | 2026-12-14 », sans calibration expérimentale. Cette origine
décrit les hypothèses, pas les facteurs ADEME ou
autres facteurs externes, dont la source, unité et version restent distinctes.
EcoLogits ne calcule, ne valide ni ne compense les objectifs de collecte.

Le solveur de collecte **V2.2** conserve le moteur V2 et remplace son balayage
de 101 allocations par trois profils mixtes fixes. Les hypothèses versionnées
`collection-mixed-profiles-v3.0` sont élaborées par GPT-6.2 Sol en raisonnemen
élevé le 14 décembre 2026 et ne sont pas calibrées expérimentalement. Chaque
profil associe 5 kg/h hors mégots à 300, 200 ou 100 mégots/h. Pour 1,5 heure
par participant, cela donne 7,5 kg et respectivement 450, 300 ou 150 mégots.
Pour H heures-personnes, M = 5 × H et N = floor(M × ratio), avec ratio 60, 40
ou 20 mégots/kg. Les deux flux sont simultanés : les durées ne s'additionnen
pas. Les anciens taux v2.0 et traces historiques restent préservés et ne son
pas réinterprétés comme profils courants.

La durée effective des deux flux est H = max(M / 5, N / R), où R est le taux
de mégots du profil. Le solveur discrétise N à l'entier inférieur et vérifie
ensuite les objectifs avec cette valeur entière; si l'arrondi fait manquer un
objectif connu, il avance à la prochaine frontière entière de mégots, sous
réserve des plafonds déclarés. La trace conserve séparément les objectifs
théoriques, les projections conditionnelles du profil et les quantités
réalisables. Une disponibilité cumulée inconnue laisse la réalisation et
l'écart à NA, sans effacer l'objectif théorique.

Les sensibilités de composition, de recyclage, de traitement et de rendemen
restent indépendantes des trois profils. La résolution temporelle distingue
période de consommation IA, horizon de réalisation, disponibilité individuelle,
durée d'une cleanwalk, effectifs, événements et préparation (hors collecte).
Le nombre d'événements ne multiplie pas automatiquement la disponibilité :
les heures-personnes cumulées de plusieurs événements nécessitent une
disponibilité cumulée explicitement fournie. Les budgets individuels indicatifs
sont modifiables (jour 1 h, semaine 2 h, mois 4 h, trimestre 6 h, semestre 8 h,
année 10 h). Le seuil de diversification 10 heures-personnes est indicatif e
modifiable, pas un plafond collectif.

Le solveur distingue objectif théorique, scénario réalisable et écarts par
indicateur. Les plafonds de matériaux, mégots, temps, filières et sécurité
restent applicables sans modifier le profil sélectionné. Quand les quantités
accessibles ne sont pas déclarées, la faisabilité reste `UNKNOWN`; leur absence
ne constitue ni zéro ni une preuve de disponibilité. Les bénéfices inconnus
restent `NA` et un objectif partiellement documenté n'est pas déclaré atteint.
Les trois profils gardent les objectifs indépendants : bénéfice carbone
comparatif conditionnel, eau nette ACV seulement si un facteur compatible
existe, et nombre entier de mégots. Le risque
proxy historique de risque hydrique est lu depuis `IMPACT_PROXY_CONFIG` et sa
version effective est tracée; ce volume potentiellement exposé n'est ni une
quantité d'eau consommée ACV, ni une eau réellement dépolluée. Il ne constitue
pas une cible d'économie d'eau. Les hypothèses de rendement, composition, récupération e
incorporation sont versionnées mais non calibrées (« Inventé par GPT 6.2 sol
élevé ») ; l'optimum est limité aux positions explorées. Le bilan comparatif
BNR 2021 est porté par kg de matière secondaire effectivement incorporée, pas
par kg collecté. La méthode ajoute acier/fonte et textiles compatibles au
carbone, ainsi que l'énergie fossile pour plastique, aluminium, verre, acier,
textile et papier-carton et l'énergie totale pour papier-carton. Le carbone
papier-carton reste `NA` faute de signe suffisamment établi ; son indicateur
fossile peut être négatif et n'est pas l'énergie électrique IA. L'incinération
et le stockage n'obtiennent aucun crédit matière ; leurs émissions de
traitement restent `NA`.

Une masse caractérisée comme métal ne reçoit un facteur carbone ou énergie
qu'après sélection explicite de l'identité acier/fonte ou aluminium. La
sélection du panneau est vide au départ. Sans choix, la masse et la filière
restent visibles sous `METAL_UNQUALIFIED`, mais ses facteurs sont `NA` et ne
contribuent pas comme s'il s'agissait d'aluminium.

Le dossier [`19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md`](../specs/empreinte-ia/SPECIFICATIONS_PLAN/19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md)
est une référence `PLAN/HISTORY` des calculs IA et collecte V1, pas une fixture
numérique du solveur V2. La seule reprise explicite des rendements terrain
`9,9 kg/person-hour` et `380 butts/person-hour` reste historique et ne pilote
plus le solveur courant. Le panneau propose initialement un
mix synthétique `50/10/40`, modifiable par l'utilisateur dans les neuf lignes
de caractérisation massique canoniques. Aucune catégorie terrain n'es
précochée comme observée. Les parts saisies totalisent au plus
100 %; le reliquat est conservé comme masse non caractérisée, sans facteur.
Pour chaque matériau, la part orientée vers le recyclage, la fraction traitée
et le rendement d'incorporation sont des entrées distinctes. Les sorties
distinguent les masses collectées, orientées, traitées et réincorporées. Le
rendement d'incorporation central (`0,75`)
et sa part orientée vers le recyclage (`0,60`) sont deux paramètres distincts,
pas une reprise du `0,70` d'incorporation unique de V1. Les scénarios IA de
15 milliards de tokens, leurs facteurs d'énergie et les heures, pourcentages
et résultats V1 ne paramètrent pas V2. Les facteurs ADEME V2 proviennent du
registre avec leurs unités par kg MPR; le facteur fournisseur mégo
`0,0035 kgCO2/butt` garde la qualification de déclaration fournisseur, distincte
de `kgCO2e`, et n'est pris en compte qu'après sélection explicite d'une par
orientée vers la filière spécialisée compatible et acceptation explicite de la
comparabilité CO₂/CO₂e. La répartition des destinations et le traitemen
conditionnel sont affichés séparément; les fractions exploratoires 30 %, 60 %
et 90 % proviennent des hypothèses versionnées `collection-mixed-profiles-v3.0`.
Le nombre collecté, le traitement conditionnel, le bénéfice comparatif éventuel,
le risque de pollution potentielle et l'eau nette ACV (NA en l'absence de
facteur compatible) restent des restitutions distinctes. Les connaissances
toxicologiques citées pour nicotine, métaux, écotoxicité, transfert au sol e
microplastiques décrivent des études délimitées; elles ne définissent aucun
coefficient universel de toxicité ou d'eau dépolluée, ni un effet général
quantifié sur la biodiversité. Ces facteurs ne s'appliquent pas aux sachets de
nicotine. Les tests
de référence V2 vérifient ces provenances, unités et bilans de matière sans
attendre les sorties numériques des tableaux V1.

Le panneau interactif est accessible dans `/methodologie` et depuis
`/reports?tab=empreinte-ia`. Le scénario méthodologique d'un million de tokens
reste distinct de l'estimation personnelle. Dans Rapports, une seule estimation
courante ou un seul snapshot actif owner-scoped est sélectionné ; aucune
addition, écriture d'historique ou persistance de scénario n'est ajoutée par le
solveur. Les protections terrain restent canoniques : catégories e
`collectionAllowed` viennent du catalogue/adaptateur de sécurité, le verre
cassé est exclu et aucune filière, matière ou facteur métallique n'est dédui
d'une catégorie générique.
Le résultat est comparatif et pédagogique, jamais une compensation.

Une destination inconnue, un facteur absent, une cible inconnue ou une limite
de mesure requise produit `UNKNOWN`; un mécanisme nul face à une cible positive
produit `INFEASIBLE`; un plafond d'heures-personne choisi par l'utilisateur
peut produire `OVER_BUDGET`. Les sorties décrivent des scénarios et des
analogies, jamais une neutralisation, un crédit carbone ou une économie d'eau
physique. La projection retourne aussi la version des règles de collecte e
les versions effectives des facteurs BNR, fournisseur et proxy terrain.
L'ancien ratio de « cleanwalks équivalentes » n'est pas utilisé.

**Périmètre non exhaustif et non-compensabilité.** Les indicateurs d'empreinte
IA ne couvrent pas intégralement le travail humain d'annotation/modération, la
captation des gestes pour la robotisation, les transformations du travail, les
enjeux de création et de droits, de souveraineté, de gouvernance et de conflits,
l'emprise au sol et les nuisances territoriales, l'extraction et les déchets
électroniques, ainsi que les effets cognitifs et sociaux. Des indicateurs
peuvent être mesurés à l'échelle d'un site, d'un secteur ou d'une population ;
leur attribution à un utilisateur exige une méthode indépendante et démontrée.
Les effets non attribuables, incertains ou non commensurables sont documentés
séparément. Aucun nombre de mégots, kg de déchets, volume d'eau, crédit carbone
ou score de gamification ne neutralise ces impacts. Les collectes ont une valeur
locale indépendante et leurs bénéfices comparatifs sont conditionnels. Les
résultats numériques ne constituent jamais une évaluation exhaustive ou une
compensation de l'IA. Les sources et limites sont tenues dans le registre de
preuves du document `20` de `documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/`.

Les déclarations personnelles facultativement enregistrées sous
`/reports?tab=empreinte-ia`
sont des données privées owner-scoped, distinctes des mesures du site, des KPI
terrain, de la gamification et des snapshots environnementaux du projet. Leur
normalisation est versionnée (`personal-ai-declaration-v1`) et le snapsho
conserve séparément la version méthodologique et la provenance des facteurs :
`methodology_version` identifie la méthode, tandis que `factor_version` liste
les identifiants/versions du registre effectivement appliqués ou la raison
explicite de leur indisponibilité. Une région d'inférence normalisée vau
`null`, `UNKNOWN` ou un code ISO 3166-1 alpha-2 valide; un facteur régional
compatible absent laisse le résultat carbone en `NA`. Les champs inconnus resten
`null`; les comptes et catégories
de tokens explicites à zéro restent `0`. EcoLogits n'est consommé que par une
requête explicitement qualifiée et non par un agrégat de période. Aucun prompt,
contenu de conversation, facture, credential ou identifiant brut de compte
fournisseur n'est stocké. L'utilisateur peut modifier, exclure, réactiver e
supprimer chaque déclaration; aucune compensation carbone ou hydrique n'es
revendiquée.

Lorsqu'une déclaration est simulée par la matrice, son contrat conserve
`scenarioSelection` (version, profil U1/U2/U3 ou reconstruction observée,
qualification du profil, PUE et qualification, niveau natif de raisonnement e
qualification documentaire). Le serveur reconstruit la matrice depuis les
compteurs de la déclaration et ces choix, vérifie les qualifications, puis
produit le snapshot central du profil sélectionné; les impacts fournis par le
client ne sont jamais une entrée de calcul. Le snapshot enregistré et la cible
transmise au solveur V2 proviennent ainsi du même résultat serveur. Une
déclaration historique sans sélection garde son snapshot et son chemin de
recalcul historique. Les simulations interactives de `/methodologie` signalen
explicitement les saisies intermédiaires invalides, les ventilations de tokens
incohérentes et les PUE hors de `[1, 5]`, en français comme en anglais.

Le parcours « Estimation rapide » est une déclaration qualitative d'usage de
chatbot, pas une mesure de tokens. Les longueurs saisies sont des caractères;
aucun ratio universel caractères→tokens n'est appliqué, car il dépend au moins
de la langue et du modèle/tokenizer. Sans conversion empirique documentée,
l'énergie, le CO₂e et l'eau attribués à l'usage personnel restent `NA`. Les
scénarios bas/central/haut affichés à part décrivent uniquement une référence
hypothétique d'un million de tokens selon les facteurs versionnés. Une région
choisie pour cette simulation est explicitement hypothétique. Le statut gratui
ou abonnement, son prix et ses quotas ne sont pas des entrées énergétiques.
Les usages image/audio sont conservés séparément sans impact quantifié. Cette
voie ne peut jamais revendiquer de conformité EcoLogits.

**Référence hydrique OpenAI 2026 (scénario distinct).** Le [rapport du 9 décembre
2026](https://cdn.openai.com/pdf/inference-energy-and-water-use.pdf), section 4
et tableau 1, estime l'eau consommée par interaction ChatGPT/Codex entière en
juillet 2026. Le registre conserve médiane, moyenne et P90, respectivemen
0,002 / 0,97 / 1 mL sur site et 0,91 / 11 / 11 mL pour l'électricité des sites
américains. La variante américaine sans allocation hydroélectrique es
0,55 / 5,7 / 4,9 mL. La médiane sert de référence basse illustrative, pas de
borne statistique ou physique. Le nombre d'interactions déclaré peut être
multiplié par ces facteurs; aucun compteur API, profil hypothétique de requêtes
ou total de tokens n'est converti en interactions OpenAI.
La référence indirecte est affichée uniquement pour le scénario américain
explicite. Les médianes et percentiles de composantes distinctes ne sont pas
additionnés. Les valeurs sont indépendantes des totaux personnels.

Lorsque l'énergie IT du scénario bas cloud est connue et l'eau directe
inconnue, une seconde référence utilise le rapport des moyennes globales
arrondies de la même étude (0,97 mL / 2,5 Wh IT = 0,388 L/kWh IT).
Il s'agit d'une intensité agrégée approximative, pas d'une WUE médiane ou
minimale. Le scénario bas qualifie l'énergie utilisée; la WUE est une référence
moyenne. Aucun PUE supplémentaire. Ce calcul ne remplace ni une WUE documentée
ni un zéro connu, ne s'applique pas au local, ne complète pas le total d'eau
personnel et ne modifie aucun snapshot, facteur LBNL ou objectif de collecte.
Les références sont des proxys explicites, non des résultats EcoLogits.
Les scopes `ai_query_reference_water` et `ai_query_reference_energy`
maintiennent les dimensions par interaction hors des trois facteurs historiques
par million de tokens. Les infrastructures mixtes ne reçoivent pas le proxy
cloud. La comparaison France/USA du parcours rapide porte exclusivement sur
son million de tokens hypothétique, jamais sur les échanges personnels.

Le tableau 1 publie aussi l'énergie totale allouée par interaction : médiane
0,33 Wh, moyenne 2,9 Wh et P90 2,7 Wh. Le corpus comprend des interactions
utilisateur ChatGPT/Codex de juillet 2026 avec des modalités texte, image e
audio; le périmètre inclut serveurs, mémoire, réseau, refroidissement e
capacité inactive. Ces repères indépendants sont montrés à côté de l'eau, sans
les convertir en facteur par token ni les attribuer à un usage personnel ou à
un autre fournisseur. Ils peuvent diverger d'une simulation hybride de longs
contextes lorsque les compteurs d'entrée omettent les tokens de cache lus :
EcoLogits reste inchangé et conserve ses propres facteurs et résultats.

Un scénario sauvegardé porte le type `SELF_REPORTED_CHAT_USAGE` dans la table
privée existante, avec provenance utilisateur, et conserve les tokens e
l'énergie à `null`. La période est requise pour sa sauvegarde. Une contrainte
owner-scoped empêche son double comptage avec une déclaration/import actif
chevauchant de même fournisseur; la résolution passe par exclusion e
rapprochement explicites.

**Comparaisons climatiques cloud et contributions volontaires.** Le panneau
utilise une seule estimation qualifiée et les kWh site déjà calculés (aucune
nouvelle application du PUE). À énergie site constante, la référence France
2025 multiplie ces kWh par le facteur de consommation RTE 2025, et la référence
USA par le proxy historique américain versionné du registre. Aucune région
inconnue ne reçoit un facteur par défaut; ses émissions attribuables resten
`NA`. Les usages locaux, mixtes ou sans environnement cloud établi sont hors
périmètre. Il s'agit d'une comparaison de réseau, non de modèles de qualité
équivalente, d'une mesure d'infrastructure ou d'une ACV complète. L'ACV
partielle courante, si disponible, reste distincte et n'est pas recalculée
arbitrairement pour la France. Le catalogue des offres cloud distingue pays
d'inférence déclaré et région large; aucune promesse de performance, de
localisation future ou d'empreinte fournisseur n'en est déduite.

Les références de prix, dates, devises, méthodes et liens sont possédées par
`ai-climate-contributions.ts` (prix commerciaux, pas des facteurs physiques).
Montant indicatif = cible kgCO₂e / 1000 × prix par tonne; devises séparées,
minimums et disponibilité à vérifier. Les contributions à des projets, les
émissions évitées, les retraits certifiés et leur livraison effective son
séparés. Le Label bas-carbone n'a pas de tarif universel. Le bénévolat, le
réemploi et la restauration de milieux n'ont pas d'attribution carbone sans
preuve spécifique. La distance automobile est une comparaison pédagogique
avec le proxy ADEME historique, non un crédit automatique. Aucun achat,
stockage, cumul, nouveau score, neutralisation ni compensation n'est réalisé.

**Visualisation des flux recyclables.** Les exemples plastique, acier,
aluminium et verre intact réutilisent l'adaptateur BNR existant et la fonction
`materialFactor` du solveur V2; ils ne créent pas de facteur par objet. Le taux
national Citeo 2024 (source :
https://bo.citeo.com/sites/default/files/2025-09/250827_SC_RA_CITEO_2025_WEB.pdf#page=55) est une
statistique de recyclage d'emballages, non un taux de recyclabilité intrinsèque
ou une probabilité applicable aux déchets trouvés. Le classement illustratif
est par kg collecté selon la part orientée, la part traitée, le rendemen
d'incorporation et le facteur BNR par kg MPR; les objets d'une même matière
partagent le facteur. Les consignes de tri locales et règles de sécurité
restent prioritaires. Le graphique comparatif des masses relit les flux
validés du solveur V2, y compris les inconnues, sans les requalifier. Il divise
la cible opérationnelle sélectionnée et la référence France par le seul
bénéfice de recyclage connu par kg de mélange. Les masses sont illustratives,
hors mégots et contraintes; elles ne constituent pas une faisabilité V2 ni
un bilan complet, surtout si des flux inconnus sont présents. `NA`, zéro,
recyclage désactivé et résidu non caractérisé restent distincts. Aucune
modification des équations, décisions, traces ou snapshots du solveur V2.

**Taux territoriaux et composition résiduelle additionnelle.** Les statistiques
`collection-territorial-references.ts` sont des repères massiques datés e
sourcés, jamais des facteurs physiques ni des paramètres automatiques du
solveur. Le recyclage global (recyclage matière et organique / tous déchets du
périmètre), le captage (collecte séparée / gisement de la filière), la sortie
du tri (masse dirigée au recyclage / collecte entrante), la part dirigée au
recyclage rapportée au gisement, les taux REP emballages/papiers et le rendemen
de réincorporation (MPR / masse traitée) restent distincts. Aucune multiplication
aveugle de ces taux, aucune imputation nationale à une commune. Les taux de
captage Paris sont bruts selon le RPQS; MODECOM France métropolitaine cible
les flux conformes, hors déchèteries. Les périmètres et millésimes des taux
globaux diffèrent; le RPQS Paris 2025 est publié mais non vérifié dans ce lot.
Le potentiel de valorisation du bac gris n'est pas la composition des déchets
de rue et ne mesure pas leur recyclabilité. Les sources et dénominateurs son
portés par le référentiel contextuel, pas dupliqués en coefficients BNR.

La composition additionnelle `residual-composition-2026.12-v1` est une
hypothèse utilisateur non calibrée : r = masse d'ordures résiduelles ajoutées /
masse hors flux résiduel additionnel et hors mégots. Par défaut r = 0,5, soi
1/3 de la masse totale hors mégots; 50 % du total correspond à r = 1. Les parts
existantes (y compris les refus et le reliquat non caractérisé) sont multipliées
par 1/(1+r), le flux `mixed-residual-extra` reçoit r/(1+r). Les fractions
orientées, traitées et incorporées demeurent conditionnelles à leurs matières.
Ce flux utilise la catégorie terrain `mixed_residual`, uniquement après
confirmation de son admissibilité par le catalogue de sécurité. Il n'est pas
une nouvelle catégorie de pesée ou de caractérisation persistée, et ne
s'ajoute pas à un `householdWasteKg` déjà inclus. Les observations et le
contrat de mesure des Actions ne changent pas. Les déchets ménagers qui son
identifiés comme recyclables restent dans les flux matière; aucun tri de sac
fermé ni manipulation de contenu inconnu n'est autorisé. Le ratio peut être
nul, ou changé par l'utilisateur; la productivité est en kg total hors mégots.

Le flux résiduel supplémentaire est représenté par un `MaterialFlow` V2 sans
facteur BNR. L'option par défaut `NO_RECYCLING_CREDIT` signifie uniquement zéro
bénéfice de recyclage comptable, pas zéro émission; l'option `UNKNOWN` conserve
un total incomplet si applicable. Les options incinération avec/sans
récupération et stockage ne donnent aucun crédit BNR. Le diagramme parisien
2024 (RPQS p. 15) documente 692 463 t sur 711 142 t de flux résiduels incinérées
avec récupération d'énergie; il ne constitue pas une preuve de destination
pour un ramassage. Les émissions induites du flux résiduel supplémentaire sont estimables par
proxy (registre `waste_treatment`), séparément du solveur. Les crédits réels
de substitution énergétique et le bénéfice net contre abandon restent `NA`. Une comparaison climatique nette exigerait composition (notammen
carbone fossile), transport marginal, émissions de traitement, énergie
substituée et scénario sans ramassage sur frontière et horizon compatibles.
Aucun de ces postes n'est déduit des taux territoriaux ni ajouté au BNR.

**Registre de masses résiduelles et refus potentiels.** `collection-treatment-ledger.ts`
relit les flux d'entrée et la position V2 par identifiant unique; toute
incohérence de masse ou de flux rend le registre indisponible. Pour une masse
collectée C, orientée et traitée T, réincorporée I (avec 0 <= I <= T <= C),
C - T est la fraction non traitée, de destination non démontrée, et T - I
est une perte après traitement. Les pertes après traitement ne sont pas
facturées une seconde fois via un proxy OMR, car le périmètre du BNR e
leur devenir doivent être vérifiés. Les autres flux non recyclés et le
résidu additionnel sont comptés une seule fois; le réemploi et les filières
spécialisées restent distincts. La masse résiduelle identifiée (hors mégots)
comprend le résidu additionnel, les autres flux non recyclés et C - T.
Les émissions induites connues = somme des masses explicitement orientées
vers l'incinération ou le stockage × leurs proxys OMR. Un total résiduel
n'est disponible que si toutes les fractions de traitement et destinations
concernées sont qualifiées. Les scénarios Paris/France appliquent ces proxys
uniquement à la masse résiduelle identifiée, sans déduire un crédit du BNR,
sans inventer un facteur spécifique aux refus de tri et sans prouver un
bénéfice net par rapport à l'abandon. L'énergie est une projection moyenne.
Les taux Citeo du rapport 2024, p. 55, sont 92 % acier, 40 % aluminium,
26 % plastiques et 84 % verre (périmètre Citeo/Adelphe); ne pas les confondre
avec les données révisées ou les millésimes des autres publications.

**Traitement résiduel, énergie et biodiversité.** Le panneau annexe distingue le flux `mixed-residual-extra`, les autres flux
non orientés au recyclage et la fraction orientée mais non traitée de la
position choisie (elle peut ne pas satisfaire les contraintes). Les facteurs ADEME repris par la Banque de
France (rapport 2024, publié 2025) sont des impacts induits de collecte e
traitement OMR : 0,374 kgCO₂e/kg pour incinération, 0,412 pour stockage. Ils
ne sont ni des émissions directes de cheminée ni des mesures des déchets de
rue. Les deux scénarios de filière et leur différence ne prouvent aucun
bénéfice net contre abandon. Destination non qualifiée : `NA`. Le scénario
Paris utilise le flux OMR du RPQS 2024 (692463/711142 incinéré, 18679/711142
enfoui). Le scénario France métropolitaine et La Réunion utilise l’enquête
Collecte 2021 (67,9 % incinération avec récupération, 0,3 % sans, 23,1 %
stockage, 8,7 % autres). La contribution connue de 91,3 % ne devient pas un
total; aucune renormalisation des parts. Ces scénarios ne déterminent pas
la destination réelle.

Le rapport Syctom 2024, p. 72, décrit 1710753 t incinérées dans ses trois
installations, 2425517 MWh de vapeur et 155251 MWh électriques vendus.
MWh/t = kWh/kg; extrapolation moyenne à la masse hypothétiquement entièremen
incinérée avec récupération, pas rendement marginal. La substitution brute
illustrative combine cette énergie et les anciens facteurs ADEME chaleur
0,279 et électricité 0,084 kgCO₂e/kWh. Ces facteurs historiques non datés ne
décrivent pas la substitution actuelle, et le résultat n’est pas dédui
automatiquement des émissions induites ni du bilan IA. Le seuil chaleur
seule est le rapport facteur incinération / kWh chaleur par kg; le
contrefactuel sans ramassage n’est pas établi.

Les services écosystémiques (régulation, approvisionnement, culturels) son
présentés séparément. Le suivi OSPAR peut quantifier objets/100 m, objets/m²
et masses par matière avant/après avec même protocole. Le module facultatif
`collection-ecosystem-monitoring.ts` utilise deux comptages entiers sur un
même périmètre et un même protocole explicitement confirmés, et une surface
ou longueur positive si disponible. Différence signée avant - après, taux
relatif seulement si avant > 0, densités sans conversion en carbone ou
valeur monétaire. Les observations restent locales à l'interface et ne son
pas enregistrées. Les effets sur les
fonctions écologiques et leur valeur monétaire nécessitent une étude locale.
La valeur de l’action pour le climat (France Stratégie 2025, 256 €2023/tCO₂e)
sert uniquement de repère socioéconomique des émissions induites du scénario
Paris, sans conversion de services écosystémiques en CO₂, prix de crédit ou
estimation des dommages. Les cinq pressions IPBES sont documentées :
changements d’usage des terres et mers (pas d’action directe), exploitation
directe des organismes (effet indirect possible), climat (conditionnel),
pollution (action directe), espèces exotiques envahissantes (pas d’action
directe). La diversité génétique est une dimension de la biodiversité, pas
une sixième pression. Aucun score, aucune récompense ni compensation
climatique ou écologique revendiquée.

À composition et rendements constants, pour une cible de bénéfice de recyclage
connu hors mégots, la masse totale et le temps associé sont multipliés par
1+r; la présence d'inconnues et les contraintes V2 restent déterminantes.
Les figures lisent les flux V2, y compris le résidu additionnel; aucune
nouvelle équation du solveur, compensation carbone, récompense ou persistance.

## Repères de traçabilité des transformations scientifiques

Ce tableau est un index de découverte du code et des preuves, non un second
registre de facteurs. Les coefficients, unités, versions, hypothèses e
limitations restent dans les sections propriétaires et les registres runtime.
Les chemins ci-dessous sont relatifs à `apps/web/src/lib/`.

| Chaîne | Entrées et propriétaires de transformation | Projection / sortie et points de preuve |
|---|---|---|
| Mesures de collecte et mégots | `actions/action-update-measurements.ts`, `waste/cigarette-butts`, `actions/impact-calculators.ts` | `computeActionImpactKpis`, tests de provenance des mesures et `impact-calculators.mass-provenance.test.ts` ; conserver les lots et versions |
| Impact terrain et agrégats publics | `impact/impact-terrain-2026.ts`, `impact/scientific-projection-versions.ts`, `impact/public-impact-snapshot.ts` | `buildPublicImpactSnapshotPayload`, génération persistée et job périodique ; `public-impact-snapshot.test.ts`, `scientific-formula-change.integration.test.ts` |
| Références statistiques et pollution | `actions/action-collection-reference-averages.ts`, `actions/pollution/`, `impact/scientific-projection-versions.ts` | RPC V3 partagée pour maxima global/région; audit admin borné des records admissibles et de leurs ratios; correction versionnée avec provenance historique, motif et invalidation ciblée du snapshot; vérifier période, population et version |
| Rapports et export scientifique | `reports/report-generation-snapshot.ts`, `reports/report-generation-derivation.ts`, `reports/report-scientific-export.ts` | métadonnées de provenance et versions, cellules avec unité/statut, distinction absence/zéro ; `report-scientific-export.test.ts` |
| Empreinte IA personnelle et scénarios | `environmental-impact-estimator/personal-ai-usage-normalization.ts`, `ai-personal-import.ts`, `personal-ai-estimator.ts`, `personal-ai-quick-scenario.ts` dans le même domaine | `estimatePersonalAiFootprint`, `estimateQuickChatScenario`, `scientific-registry.ts` ; tests estimator, registry, scientific-coherence |
| Comptabilité environnementale du projet | `environmental-impact-estimator/canonical-accounting.ts`, `scientific-registry.ts`, `services/` dans le même domaine | vérifier les scopes séparés, les sources de mesures et proxys ; ne pas assimiler l'activité à un impact physique |
| Itinéraires, charge et priorité de revisite | `route/route-cleanup-workload.ts`, `route/route-additionality.ts`, `actions/pollution/revisit-priority.ts`, `actions/pollution/local-repollution-projection.ts` | `route-cleanup-workload.test.ts`, `route-additionality.test.ts`, `revisit-priority.test.ts`, `local-repollution-calibration.test.ts` |
| Missions GPS, trigger serveur et réconciliation gamification | `apps/mobile/features/tracking/tracking-service.ts` (mutation Mobile vers `missions.status = 'completed'`), trigger PostgreSQL `finalize_completed_mission_metrics` (`20260827100000_clerk_mission_completion_metrics_trigger.sql`), `apps/web/src/app/api/missions/[missionId]/reconcile/route.ts` | Trigger `finalize_completed_mission_metrics` sur transition `completed` (`distance_m` serveur autoritaire), puis route `POST .../missions/[missionId]/reconcile` (`reconcileUserGamification`) pour les missions liées ; suite Vitest mobile et contrat SQL |

Le couplage entre versions TypeScript et migrations SQL est contrôlé par `npm run check:scientific-formulas` (`scripts/checks/check-scientific-formula-version.mjs`).

La chaîne scientifique doit conserver une identité de source, la distinction
mesuré/déclaré/dérivé/proxy/NA, la version effectivement utilisée, le périmètre,
les unités et la politique d'arrondi. Une projection de rapport n'est pas une
nouvelle mesure. Une projection publique ne doit pas recalculer silencieusemen
une version historique. Pour un changement de formule, suivre les consommateurs
et les migrations, ainsi que `scripts/checks/check-scientific-formula-version.mjs`
et les tests de versionnement concernés. Un test nommé integration n'est pas
à lui seul une preuve de PostgreSQL exécuté.

### Scénarios de collecte, personnalisation et sensibilité

Le simulateur de collecte V2 expose les scénarios bas, central et haut de
`collection-scenario-parameters.ts` et accepte des paramètres personnalisés
dans le parcours. Les valeurs, unités, notes, sources, version et provenance
portées par ce registre restent la référence; un scénario choisi ou personnalisé
ne constitue jamais une observation. L’analyse réutilise le solveur V2 intégré
et ne change aucune équation ni aucun facteur physique. Les variations son
univariées autour de l'entrée courante et gardent sa composition, ses objectifs,
ses destinations, ses facteurs et son contexte. Une variation de recyclage es
marquée incompatible si aucune filière de recyclage n'est présente.

Pour chaque indicateur, la solidité S/10 est la note documentaire de
l'hypothèse; l'influence I/10 est `10 × min(1, déviation relative maximale)`
entre bas/haut et central; la priorité P/10 est `(10 − S) × I / 10`. La
solidité pondérée par indicateur pondère les notes S par ces déviations
relatives. Les hypothèses dominantes sont celles de priorité la plus élevée
pour chaque indicateur. Ces notes sont des heuristiques méthodologiques locales,
non des probabilités, intervalles de confiance, classements de personnes ou
scores de profil. Une valeur inconnue, un dénominateur central nul, une
faisabilité qui change, ou une frontière scientifique incompatible reste
`NA` avec sa raison; aucune note ne leur est imputée.

#### Justifications et provenances retrouvées

Les sources retrouvées avec le candidat V2 sont conservées à l'identique comme
instantanés historiques dans `documentation/product/solveur-collecte-v2-history/`;
leur empreinte et leur provenance sont décrites dans `RESTORATION.md`. Le
document d'hypothèses reste explicitement **PLAN / CANDIDATE**. Ces originaux
n'ajoutent aucune source runtime et ne transforment aucune composition
illustrative en observation.

Les rendements exploratoires de 2/5/9,9 kg de déchets hors mégots par
personne-heure et de 60/180/380 mégots par personne-heure portent la provenance
« Inventé par GPT 6.2 sol élevé », datée du 4 décembre 2026; ils resten
`HYPOTHESIS/PROXY`, non calibrés et non probabilistes. Le scénario haut de
9,9 kg/h est rapproché du calcul écossais de 1,5 sac de 6,6 kg/h, contexte
britannique, tandis que 175 mégots/h à Anchorage et environ 378 mégots/h sur un
campus fortement pollué à San Diego sont des observations de contexte, pas des
rendements transférables à une cleanwalk quelconque:
[Gouvernement écossais, coûts et ampleur des déchets](https://www.gov.scot/publications/scale-and-cost-litter-flytipping-scotland/pages/5/),
[University of Alaska Anchorage, étude de mégots](https://www.uaa.alaska.edu/about/initiative/tobacco-free/cigarette-butts-study.cshtml),
[Sawdey et al. (2011)](https://pmc.ncbi.nlm.nih.gov/articles/PMC3088459/).

Les fractions d'orientation vers recyclage et d'incorporation (0,30/0,60/0,90
et 0,50/0,75/0,90), ainsi que la fraction traitée dans une filière mégots
sélectionnée (0,30/0,60/0,90), sont des choix exploratoires, S=1/10; aucune
n'est un taux national ou une mesure industrielle. Le mix central historique
50 % plastique / 10 % aluminium / 40 % verre et ses variantes 70/5/25 e
30/30/40 sont des compositions fictives S=1/10 pour analyse de sensibilité,
jamais des mélanges observés.

Les facteurs ADEME du Bilan national du recyclage 2012–2021 sont exprimés par kg
de matière recyclée incorporée (MPR) : plastique 2,702 kgCO₂e et 9,383 kWh
fossiles/kg; aluminium 6,407 et 26,710; verre 1,948 et 2,109. Leur S=8/10
qualifie la source dans ce périmètre, pas la probabilité de recyclage d'une
collecte inconnue. Sources primaires :
[ADEME, plastique](https://economie-circulaire.ademe.fr/bnr/plastiques),
[aluminium](https://economie-circulaire.ademe.fr/bnr/aluminium),
[verre](https://economie-circulaire.ademe.fr/bnr/verre) e
[rapport BNR 2012–2021](https://presse.ademe.fr/wp-content/uploads/2024/03/Bilan-national-du-recyclage-2012-2021.pdf).
Le bénéfice n'est attribuable qu'à la matière comparable effectivemen
incorporée; aucun poste ne doit être compté deux fois.

Le proxy historique `500 L_risk/mégot` conserve S=1/10, et non 3/10. L'ADEME
relaie « peut polluer jusqu'à 500 litres » et renvoie au Centre d'Information
sur l'Eau; c'est un repère de risque, pas une mesure d'eau consommée, prélevée,
traitée ou réellement dépolluée ([ADEME, consigne mégots](https://quefairedemesdechets.ademe.fr/dechet/megot-de-cigarette/),
[source citée par l'ADEME, C.I.EAU](https://www.cieau.com/connaitre-leau/la-pollution-de-leau/impact-megots-cigarette-ressources-eau/).
La référence et les études toxicologiques de périmètre limité sont conservées
dans l'original historique; elles ne justifient aucune conversion causale
universelle. En particulier, les études de lixiviat et de milieux marins ne
définissent pas un volume générique d'eau douce restaurée. Le facteur ne pilote
jamais l'objectif d'eau ACV.

Les sources retrouvées précisent ce contexte sans mesurer un volume universel :
[Slaughter et al. (2011)](https://pubmed.ncbi.nlm.nih.gov/21504921/) rapporte
des LC50 d'environ un mégot par litre pour deux espèces de poissons dans les
conditions expérimentales étudiées; [l'étude 2024 sur des invertébrés
néotropicaux et les lixiviats en milieu marin](https://doi.org/10.1002/etc.5785)
propose une estimation exploratoire de 67 L d'eau de mer par mégot;
[l'expérience 2024 sur des communautés benthiques d'estuaire](https://pubmed.ncbi.nlm.nih.gov/39489055/)
observe une réponse à des concentrations et conditions définies; la
[revue 2024 des polluants relargués](https://www.sciencedirect.com/science/article/pii/S0048969724024707)
décrit leur variabilité selon les filtres, les milieux et l'exposition. Ces
résultats ne sont ni un facteur de dépollution, ni une mesure d'eau douce
consommée ou restaurée.

La note S suit les critères documentés : 0 sans justification; 1–2 exploratoire
non calibré; 3–4 preuve indirecte ou fournisseur fragile; 5–6 étude pertinente
avec limites; 7–8 source robuste au périmètre compatible; 9 convergence
validée; 10 mesure directement applicable, traçable et avec incertitude
documentée. Pour chaque variation isolée, `D=max(|(Y_bas−Y_c)/Y_c|,
|(Y_haut−Y_c)/Y_c|)`, `I=10×min(1,D)` et `P=(10−S)×I/10`. La solidité
pondérée est `sum(S×D)/sum(D)` pour les seules sensibilités renseignées e
comparables; elle n'utilise pas l'influence plafonnée I comme poids. Zéro
central, faisabilité modifiée, donnée absente, dénominateur nul ou frontière
incompatible rend l'indicateur et l'agrégat `NA`, avec la raison conservée.

Le snapshot numérique d'origine reproduit avec le moteur V2 les heures
24,063119 (bas), 3,209527 (central) et 0,902680 (haut), puis sélectionne 50 %
et retient l'optimum discret à 26 % parmi 101 positions. Sa solidité pondérée
du temps est 1,4731981456214465/10. L'ensemble des sensibilités originales
(temps, masse, mégots, carbone, eau et énergie fossile) est vérifié sans
arrondi par un test qui charge le JSON historique. Ces valeurs sont une
référence de régression du scénario fictif, pas des observations terrain ni un
optimum global démontré.

### Remplacement progressif par les observations terrain

Les snapshots mensuels existants de référence des collectes exposent des
moyennes de masse et de mégots par unité opérationnelle effective, les nombres
de sources/observations, le contexte, la version de formule et la date de
capture. Ils peuvent servir à décrire des niveaux par unité et leur évolution
si le périmètre et la formule restent comparables. Ils ne contiennent ni les
lignes d'action individuelles ni les heures-personnes affectées séparément aux
déchets et aux mégots. Une moyenne par collecteur, même accompagnée d'un nombre
de sources, ne permet donc pas d'inférer un rendement horaire par tâche.

Une calibration future devra s'appuyer progressivement sur observations
terrain vérifiables qui relient, dans une même action et une période définie,
la quantité collectée pesée/comptée, le nombre de personnes ayant réellemen
effectué la tâche, leur durée effective affectée à cette tâche, le type de
déchet, le contexte et les conditions pertinentes, avec provenance, unité,
contrôle qualité et couverture des valeurs manquantes. Les déchets et mégots
nécessitent des durées de tâche séparées pour estimer des rendements distincts.
Les agrégats actuels peuvent informer un niveau de référence par unité, mais ne
remplacent pas ces observations. La durée totale d'une action ne suffit pas à
attribuer des heures-personnes à une tâche. Tant que les mesures compatibles
ne sont pas disponibles et validées, conserver les valeurs hypothétiques e
leurs notes d'origine; remplacer ensuite les hypothèses une à une, versionner
le paramètre et la formule, garder la provenance, comparer l'ancien et le
nouveau résultat et documenter toute rupture de frontière ou de couverture.

L'intégration produit expose quatre usages du même moteur : minimisation de l'effort requis pour les objectifs actifs via `solveAiCleanwalkGoalsV2`, maximisation du bénéfice carbone connu sous un plafond horaire via `maximizeCarbonInBudgetV2`, préparation d'une priorité écologique locale par `classifyLocalCollectionCandidates` et sélection d'un des trois profils mixtes fixes. La classification locale suit les catégories observées, leur ordre déclaré et la politique de sécurité existante; elle ne calcule aucun score ni facteur de toxicité et ne change pas les équations du solveur. Le mode budget utilise un plafond horaire explicite ou le plafond dérivé des disponibilités déclarées dans le calendrier; une série d'événements sans disponibilité cumulée vérifiée demeure inconnue. Le mode budget compare uniquement les trois profils fixes et ne revendique aucun optimum global. L'estimation EcoLogits et les méthodes complémentaires CleanMyMap demeurent des sources distinctes de paramètres d'entrée, sans fusion de leurs frontières physiques ou provenances. Les dimensions humaines, sociales, géopolitiques et territoriales non commensurables sont orientées vers les ressources pédagogiques `/learn/comprendre`; elles ne sont converties ni en CO₂e ni en équivalent de collecte.
# Moteur déterministe de recommandations environnementales

Le moteur `environmental-recommendation-engine.ts` produit trois ordres de
priorité explicites à partir des entrées déclarées, du catalogue canonique des
contributions et des résultats de `solveAiCleanwalkGoalsV2`. Il ne recalcule
aucun facteur de collecte et ne prétend pas optimiser mathématiquement les
actions. Les contraintes inconnues (éligibilité administrative, sécurité,
conditions d'application, coût total, durée, horizon ou moyens humains)
restent marquées « nécessite des informations »; une contrainte explicitement
défavorable exclut l'action. Un tarif en EUR/tonne ou USD/tonne reste un coût
total `NA` tant qu'une quantité et une conversion monétaire qualifiées ne sont
pas disponibles. Une capacité de mobilisation ou une disponibilité horaire
inconnue reste inconnue; elle n'est remplacée ni par un participant ni par zéro.
Les bénéfices `NA` ne sont jamais convertis en quantités.

La collecte retenue par le solveur V2 consomme d'abord la disponibilité horaire
commune. Les actions complémentaires ne peuvent utiliser que le solde établi;
une disponibilité inconnue ne permet pas de déclarer leur faisabilité. Les
écarts résiduels décrivent la position de collecte effectivement retenue. Les
titres, conditions, étapes et notes proviennent de la langue sélectionnée dans
le catalogue FR/EN; la langue ne change pas les résultats physiques. Les
budgets cumulés sont réservés dans l'ordre de priorité déclaré, et une
ressource inconnue empêche de qualifier comme réalisables les actions
ultérieures qui en dépendent.

Les réductions à la source sont séparées des financements de projets et de la
séquestration. Carbone opérationnel, énergie, eau et autres indicateurs restent
distincts. Les profils d'acteur sont déclarés; les permissions ne les
déterminent pas. Le profil professionnel ne modifie aucun coefficient
physique. Le classement constitue une règle explicable de priorités et de
départage stable, pas un optimum environnemental global.

# Limites de contexte et capacité mémoire du moteur hybride

La résolution des limites de contexte est partagée entre l'interface et le
moteur. Elle conserve une limite de configuration documentée si sa source, sa
version et sa révision sont établies, y compris pour une référence absente du
catalogue sélectionnable. Une limite de modèle n'est appliquée qu'à son
périmètre compatible; les plafonds de déploiement ne sont pas transférés à
l'API ni aux applications. Une limite publiée décrit une capacité, pas le
remplissage observé d'une requête.

Les compteurs et distributions observées sont contrôlés contre toutes les
bornes de contexte démontrables : entrées maximales, sorties maximales,
séquences dont les deux côtés sont connus et moyenne combinée reconstruite.
Une distribution partielle n'efface pas les vérifications possibles sur ses
bins renseignés; les inconnues ne deviennent pas des zéros. Les sorties connues
des bins partiels ne peuvent dépasser le total de sortie déclaré.

Le dimensionnement mémoire distingue le maximum de séquence observé de la
capacité calculée à partir d'une longueur moyenne. Le maximum observé sert à
vérifier le cache KV nécessaire au batch. Si la distribution des séquences est
incomplète, une moyenne compatible ne suffit pas à établir la compatibilité
mémoire; le résultat reste indéterminé, sauf si même la borne moyenne dépasse
l'allocation. Les sensibilités batch, PUE et précision KV conservent le même
remplissage de contexte et les autres paramètres du scénario.

À l'import, chaque enregistrement d'inférence explicite fournit ses propres
compteurs de contexte et de sortie au contrôle mémoire, indépendamment de la
complétude nécessaire au calcul énergétique. Les compteurs connus forment une
borne inférieure : si cette borne dépasse l'allocation de référence, le
dépassement est démontré; une compatibilité n'est établie que lorsque les
compteurs et l'architecture nécessaires sont complets. Sinon, le statut reste
indéterminé. Le rapport classe toutes les requêtes importées dans ces trois
états; une requête indéterminée n'est pas comptée comme un dépassement. Dans un
histogramme partiel, les sorties renseignées restent bornées par le total de
sortie déclaré.

Ces contrôles qualifient le scénario analytique GH200 du moteur CleanMyMap.
Ils ne modifient pas les résultats, frontières physiques ni qualifications
EcoLogits, et ne convertissent ni inconnues ni résultats `NA` en valeurs.

La saisie manuelle résout ensemble les pourcentages et volumes absolus à partir
du total de référence. L'allocation entière canonique conserve les compteurs
déclarés et affecte les résidus d'arrondi selon `splitFromPercentages`. Un
pourcentage sans dénominateur reste inconnu. Un compteur complémentaire est
reconstitué uniquement lorsque le total et les autres catégories le déterminent.
Les pourcentages, compteurs dérivés et valeurs hypothétiques converties en
volumes absolus sont conservés dans la déclaration enregistrée pour la réédition.
Les conventions de cache et de raisonnement du fournisseur restent applicables.

À l'import, la précision KV documentée et les précisions explicitement importées
sont comparées avant tout recours à la référence. La même précision effective
alimente mémoire et énergie. En l'absence de précision documentée ou importée,
le scénario de référence reste hypothétique et est signalé comme tel. La capacité
matérielle réelle reste indéterminée si la précision du déploiement est inconnue.

### Passage à l’action et rattachement privé du bilan IA

Les deux surfaces partagent les mêmes commandes après calcul. Les montants
indicatifs utilisent le carbone opérationnel et les tarifs documentés dans
`ai-climate-contributions.ts`, dans la devise du catalogue. Un prix absent ou
un résultat incompatible reste NA. Financement, émissions évitées et retrait
de carbone sont des catégories distinctes. Les conseils proviennent du catalogue
environnemental et ne quantifient aucun bénéfice sans mesure.

La projection centrale de collecte utilise le même résolveur V2 pour le schéma
et la création de Cleanwalk. Les quantités et heures-personne restent
conditionnelles, la disponibilité locale étant inconnue. Elles sont conservées
dans une relation privée versionnée avec la référence du bilan, ses méthodes et
sa qualification. Seuls les objectifs explicitement ajoutés à la description
publique sont partagés. La création ne génère aucune récompense et la projection
ne constitue pas un résultat de collecte validé ni une compensation.

L’enregistrement recalcule le snapshot côté serveur et vérifie son identité
scientifique avec celle de l’aperçu, hors horodatage du calcul. Les rattachements
personnels et d’entreprise référencent une ligne canonique unique. Les droits
d’entreprise sont vérifiés à l’écriture et à chaque lecture selon les rôles
actifs et le mandat vérifié. Un identifiant de requête rend les répétitions
idempotentes. Les snapshots liés sont immuables sur leurs champs scientifiques.
Le choix de période est demandé à l’enregistrement si elle manque. La saisie
avant connexion est conservée temporairement dans la session du navigateur,
puis consommée à la reprise.

Les liens directs historiques des actions aux bilans restent consultables selon
leurs permissions. Depuis `20261226000012`, ils ne créent aucun crédit.
La mobilisation des quantités passe par une affectation volontaire du solde
admissible à un objectif personnel ou organisationnel.

Le propriétaire peut retirer un partage d’entreprise depuis les rapports, même
après révocation de son accès à l’entreprise. Retirer le dernier partage
conserve le bilan dans son espace privé. La révocation ne modifie aucun résultat
scientifique et ne supprime pas l’action publique créée séparément.

## Équivalent financier API

La carte informative utilise un référentiel tarifaire indépendant des calculs environnementaux. Les tarifs, hypothèses, limites de couverture, règles de versionnement et procédure de veille figurent dans [le protocole tarifaire](AI_API_PRICING.md). Les snapshots conservent la version et les qualifications effectivement utilisées.

## Bilans environnementaux collectifs

Le scénario CleanMyMap 2027 conserve 150 milliards de tokens hypothétiques, 6,74 tCO₂e centrales et 4,14 à 10,96 t en sensibilité. Les objectifs illustratifs sont 5 400 kg, 216 000 mégots, 1 081 heures-personnes et 310 EUR envisagés. Ces valeurs ne prouvent aucune collecte ni aucun versement. Voir le [rapport d’impact](../plans/rapport_impact/impact_IA/09-plan-reduction-impacts.md) pour les hypothèses du solveur V2.

Les versions collectives dérivées utilisent uniquement les snapshots IA explicitement partagés avec l’organisation. Une valeur manquante rend l’agrégat carbone indisponible. La publication porte sur une projection agrégée autorisée. Les données individuelles et les identifiants privés restent protégés. Les objectifs et réalisations restent distincts.

Le contrat [ENG-14](../specs/empreinte-ia/ENGAGEMENTS_IA_ORGANISATIONS/ENG-14_BILANS.md)
précise l’exclusivité du bénéficiaire, les périodes et versions conservées,
les conditions de confidentialité des agrégats et les limites des mandats.
Les cibles volontaires reprennent le périmètre du snapshot choisi. Les quantités
du solveur restent des scénarios conditionnels. Pour chaque projet, le budget
indicatif utilise le CO₂e restant en tonnes et son tarif compatible. Les offres
restent alternatives. Une collecte ou un paiement ne démontre aucun retrait
certifié et ne modifie pas l’empreinte historique.
## Contributions aux bilans collectifs

Les contributions sont rattachées à une action canonique unique. Une action en
préparation compte comme prévue. Les indicateurs réalisés utilisent uniquement
les actions terminées admissibles et les données renseignées dans la projection
Reports. Chaque somme conserve sa couverture. Les heures individuelles restent
NA en l’absence de durées de présence établies. Les objectifs restants sont
calculés uniquement lorsque la couverture de l’indicateur est complète.

Le solveur V2 fournit une projection conditionnelle distincte pour le scénario
CleanMyMap 2027. Une collecte déclarée ne démontre ni recyclage ni émissions
évitées. Les bénéfices et versements restent NA sans preuves compatibles. Aucun
résultat projeté ou versement ne se soustrait à l’empreinte IA initiale.

## Séries longitudinales des collectes — CURRENT

`longitudinal-series.ts` est l’owner pur des séries de collectes et de leur
comparabilité temporelle. Il regroupe uniquement les enregistrements portant
le même `seriesKey` explicite. Une clé nulle ne prouve aucun rattachement :
chaque collecte sans clé reste isolée, sans série ni tendance inférée.

Une comparaison exige un périmètre, un parcours prévu et effectué identifiables,
un même schéma de catégories, des unités de masse et de comptage, un protocole,
une définition de durée, une définition de participants et une définition de
l’effort. Le parcours prévu doit correspondre au parcours effectué. Toute
valeur nécessaire absente, tout changement de l’une de ces dimensions ou toute
divergence prévu/effectué marque une rupture; les évolutions traversant cette
rupture sont `non_comparable`. Aucun facteur de conversion entre protocoles,
unités ou périmètres n’est supposé.

Les mesures conservent leur provenance et leur état `measured`, `estimated`
ou `missing`. Un zéro explicitement mesuré reste zéro; `null`, une mesure
absente ou une valeur non finie ne devient jamais zéro. Les sommes périodiques
reprennent `sumKnown` et la couverture/provenance de `report-summary.ts` : une
somme partielle est signalée comme estimée avec sa couverture, et une somme
sans observation reste `null`.

Les masses sont exprimées en kg, les comptages dans leur unité déclarée, les
distances en km, les durées écoulées en minutes et l’effort en heures-personnes
effectivement établi. Les heures-personnes ne sont pas calculées par
`participants × durée`. Les ratios de masse ou de comptage par km et par
heure-personne utilisent respectivement la somme des distances comparables et
les heures-personnes connues; ils ne sont calculés que si numérateur et
dénominateur sont valides et si le dénominateur est strictement positif. Un
dénominateur absent ou nul donne `value: null`, statut `missing`; une rupture
de comparabilité donne `value: null`, statut `non_comparable`. Une répartition
par catégorie est une fraction de masse sans unité et reste indisponible si le
schéma ou une masse de catégorie nécessaire manque, ou si le total vaut zéro.

Les agrégations mensuelles, trimestrielles et annuelles utilisent la date de
collecte et des périodes calendaires UTC. Elles n’interpolent aucune collecte
manquante. Les séries irrégulières conservent l’intervalle réellement écoulé
entre deux dates; cet intervalle décrit le calendrier d’observation, pas un
flux. Les variations absolues et en pourcentage ne sont produites qu’entre
collectes comparables; la variation en pourcentage exige en plus une valeur
antérieure strictement positive.

Limites obligatoires pour toute présentation ou synthèse : la masse collectée
décrit les prises en charge observées, pas le stock total de pollution; une
baisse des quantités collectées ne prouve pas une baisse de la pollution
présente; l’intervalle entre collectes ne mesure pas un flux de déchets. Les
saisons, conditions météo, modifications d’effort, de couverture et de
déclaration peuvent expliquer une évolution apparente; la série n’établit
aucune causalité.

## Bilan climatique conventionnel des collectes — lot A

Le registre scientifique et le solveur V2 restent les sources des facteurs et
des projections. Le scénario `collection-climate-exploratory-2026.12-v1`
est une hypothèse non calibrée. Les masses caractérisées fournies priment.
Hors mégots, il propose 1/2 de recyclables hors verre, 1/6 de verre et 1/3 de
résidus. Les recyclables hors verre comprennent 70 % de plastique, 20 %
d'aluminium et 10 % d'acier en masse. Les fractions exactes 1/6 et 1/3
préservent la conservation.

| Hypothèse | Défavorable | Central | Favorable |
|---|---:|---:|---:|
| Admission hors verre | 30 % | 60 % | 90 % |
| Incorporation après traitement hors verre | 50 % | 75 % | 90 % |
| Admission verre | 60 % | 85 % | 95 % |
| Incorporation après traitement verre | 85 % | 95 % | 98 % |

L'orientation, l'admission, le traitement et l'incorporation sont distincts.
Le scénario suppose le traitement de toute la masse admise. Les taux décrivent
un lot hypothétique et ne sont ni des taux nationaux de recyclage ni des
teneurs en matière recyclée. Les refus avant admission et pertes après
traitement restent séparés. Une destination inconnue reste inconnue.

### Références et divergence du verre

Le [BNR ADEME 2012–2021](https://www.ademe.fr/wp-content/uploads/2024/12/Bilan-national-du-recyclage-2012-2021.pdf)
indique 1 948 kgCO₂e/t de MPR de verre au tableau de bord p. 77 et 948
kgCO₂e/t aux résultats détaillés p. 86. Le rapport 2 410 ktCO₂e / 2 540 kt
de calcin donne 0,94882 kgCO₂e/kg. La moyenne pondérée de 2 240 × 928 et
300 × 1 095 kgCO₂e/t donne environ 947,72 kgCO₂e/t. Ces contrôles étayent
0,948 comme candidat exploratoire `2021.2-exploratory`. La version
`2021.1` conserve 1,948 pour les snapshots historiques. La divergence exige
une confirmation de l'évaluation détaillée ou de l'ADEME avant qualification
d'un objectif carbone utilisant ce facteur. Le solveur conserve la projection
conditionnelle et marque la contrainte carbone correspondante inconnue.
Les facteurs plastique 2,702, aluminium 6,407 et acier 1,578 sont exprimés
en kgCO₂e/kg de MPR incorporée. Papier/carton et matières non caractérisées
restent sans facteur carbone compatible.

### Solde et frontières

Le bénéfice de référence est la somme des masses incorporées multipliées
par leurs facteurs BNR compatibles. Les émissions de traitement utilisent
les proxies OMR 0,374 kgCO₂e/kg incinéré et 0,412 kgCO₂e/kg stocké,
issus de la [Banque de France, complément durabilité 2024, p. 9](https://www.banque-france.fr/system/files/2025-06/BDF-ACPR_Rapport-durabilite-2024_Complement-RSE.pdf#page=9).
La sensibilité [OCDE 2022](https://www.oecd.org/content/dam/oecd/en/publications/reports/2022/02/global-plastics-outlook_a653d1c9/de747aef-en.pdf#page=187)
utilise 2,3 kgCO₂e/kg de refus plastiques incinérés. Elle remplace le proxy
OMR sur ces masses. Les frontières OCDE et OMR diffèrent. Les proxies OMR
pour métaux et verre restent des simplifications non validées. La projection
énergétique Syctom reste séparée, sans crédit marginal automatique.

Le solde conventionnel signé soustrait les seules charges supplémentaires
compatibles au bénéfice de référence. Le BNR inclut déjà collecte, tri,
recyclage, substitution et fin de vie conventionnelle. Qualifier les frontières
des refus et pertes avant d'ajouter un traitement. Les déplacements
supplémentaires utilisent des trajets aller-retour et des facteurs versionnés
compatibles en véhicule-km ou personne-km, avec déduplication du covoiturage.
Matériel, logistique et autres charges restent inconnus en l'absence de données.
Le sous-total signé est conditionnel et conserve les valeurs négatives.
Les postes manquants empêchent de présenter un bilan complet. Le bénéfice net
réel contre absence d'action reste NA sans contrefactuel et frontières établis.
Les mégots restent distincts des masses et nécessitent leur propre preuve.

### Fixtures exploratoires, 120 kg hors mégots

42 kg plastique, 12 kg aluminium, 6 kg acier, 20 kg verre et 40 kg résiduels.
Pour ces fixtures, les refus sont supposés incinérés et leur traitement est
supposé supplémentaire au BNR. Les pertes après traitement restent séparées.

| Grandeur | Défavorable | Central | Favorable |
|---|---:|---:|---:|
| Admis (kg) | 30 | 53 | 73 |
| Incorporé (kg) | 19,20 | 43,15 | 67,22 |
| Pertes après traitement (kg) | 10,80 | 9,85 | 5,78 |
| Résidus initiaux et refus avant admission (kg) | 90 | 67 | 47 |
| Refus plastiques (kg) | 29,40 | 16,80 | 4,20 |
| Bénéfice BNR (kgCO₂e) | 39,645 | 105,2364 | 179,51892 |
| Émissions OMR (kgCO₂e) | 33,66 | 25,058 | 17,578 |
| Solde partiel OMR (kgCO₂e) | 5,985 | 80,1784 | 161,94092 |
| Émissions avec sensibilité plastique (kgCO₂e) | 90,2844 | 57,4148 | 25,6672 |
| Solde partiel avec sensibilité plastique (kgCO₂e) | -50,6394 | 47,8216 | 153,85172 |
| Après 17 kgCO₂e de déplacements hypothétiques | -67,6394 | 30,8216 | 136,85172 |

Ces calculs ne mesurent aucune action. Admission + résidus = 120 kg,
incorporation + pertes = admission. Les 17 kgCO₂e sont une charge illustrative.
Les frontières des pertes, le matériel et le contrefactuel restent à établir.

### Conséquences pour CleanMyMap 2027

Le [script 2027](../../scripts/reports/cleanmymap-engagements-2027.mjs)
conserve explicitement la version historique du verre et le mélange 50/10/40.
Avec ce mélange historique et 60 % × 75 %, remplacer seulement 1,948 par
0,948 donne 2,3709 kgCO₂e/kg MPR en moyenne et environ 6 317 kg collectés
pour une cible ronde de 6 740 kgCO₂e, avant charges résiduelles. Cette
sensibilité ne révise aucun engagement publié. Une révision explicite devra
recalculer les entrées exactes et qualifier les frontières. Les estimations
IA, rapports historiques et snapshots restent inchangés. Les rapports et
estimateurs présentent les résultats comme conditionnels et conservent les
historiques physiques et récompenses terrain.

Une future évaluation multicritère BNR/EF 3.1 reste `PLAN / CONDITIONAL`,
selon [R7/R11](../specs/empreinte-ia/SPECIFICATIONS_PLAN/18_POST_LOT_16_BENEFICES_MULTIDIMENSIONNELS.md).
Elle exige des inventaires de matière, filières, transport, versions,
unités et contrefactuels compatibles. Chaque dimension conserve sa couverture
et ses valeurs NA. Aucun score BNR, conversion automatique en CO₂e ou
ACV multicritère complète n'est établi.
## Projection inverse des collectes déclarées

Le calcul partagé par le solveur et le bilan des Actions exprime le bénéfice
potentiel en kg CO₂e comme masse collectée × fraction orientée vers le recyclage
× rendement d’incorporation × facteur par kg de matière secondaire incorporée.
Les unités, matières, filières, sources et contextes des fractions doivent être
compatibles. Les facteurs BNR incluent des frontières de traitement. Les
émissions de traitement ne sont pas ajoutées une seconde fois au bénéfice BNR.
Le résultat est conditionnel et ne démontre aucun bilan net mesuré.

Les fractions documentées compatibles priment sur les hypothèses territoriales,
puis sur les scénarios génériques explicitement choisis. Le scénario central
générique utilise 60 % et 75 % comme hypothèses versionnées. La référence
parisienne 2024 de tri des emballages et papiers hors verre reste
77 695 / 106 364 tonnes. Son produit avec l’hypothèse de 75 % donne environ
54,78 % dans ce scénario uniquement. Ce ratio agrégé ne s’applique pas à une
matière ou à une collecte de rue sans preuve de compatibilité.

Les matières inconnues, les destinations incompatibles et les fractions absentes
restent NA. Les résiduels ne reçoivent aucun crédit automatique de substitution.
L’équivalence de 500 L par mégot représente un risque hydrique pédagogique.
Elle ne mesure aucune consommation d’eau évitée. Le proxy carbone historique,
le bénéfice conditionnel BNR et les charges de traitement restent distincts.
