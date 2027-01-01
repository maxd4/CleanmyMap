# Méthodologie de la carte d'actions

## Frontière de lecture publique — `CURRENT`

Les API de carte lisent les sources privées côté serveur puis renvoient le DTO
public filtré de la carte. Les lectures SQL directes des rôles `anon` et
`authenticated` restent limitées aux colonnes publiques de reprise des actions,
aux libellés/handles d'organisateurs visibles et aux champs minimaux des
signalements validés ou nettoyés. Les notes et identifiants internes restent
hors des lectures directes. `map-http.ts` conserve `/api/actions/map` en fast
path et `actions_map_feed` en secours. La RPC reste une projection SQL publique
bornée qui assainit les notes et données de préparation. L'inspection distante
en lecture seule du 1 janvier 2027 a d'abord confirmé l'absence de
`action_phase`, `published_at`, `department_code`, `department_name`,
`action_timezone`, `event_start_at`, `event_start_time` et `event_end_time`.
La migration forward-only `20270102000000` est maintenant appliquée et
recontrôlée dans le catalogue lié; ces champs publics sont retournés par la
RPC sans élargir les grants de tables. Le secours RPC aligne désormais la
visibilité des pré-actions futures publiées et projette leur statut en
`approved`, comme l'API. Les coordonnées des pré-actions scolaires futures
restent exclues des deux chemins. L'API demeure fast path : les mesures
comparatives des invocations, lectures et octets n'ont pas établi une parité
opérationnelle/coût justifiant RPC-first.

Ce document décrit la méthodologie de lecture de la carte d'actions de CleanMyMap.

Il complète le protocole scientifique général du projet et doit rester aligné avec le code runtime. En cas de divergence entre ce document et le code exécuté, le code constitue la source de vérité immédiate et la documentation doit être corrigée dans le même chantier.

## 1. Ce que représente la carte

La carte distingue deux lectures temporelles qui ne doivent pas être confondues.

### Calque Actions

Le calque Actions représente la mémoire territoriale des interventions réalisées ou documentées.

Pour une action, la carte peut afficher :

- le lieu ou l'emprise de l'intervention ;
- le niveau de pollution constaté avant l'action à partir des données disponibles ;
- une projection de re-pollution fondée sur le niveau historique et le temps écoulé ;
- la date de la dernière action ;
- les résultats collectés ;
- la qualité et l'origine de la géométrie.

La couleur d'une action n'est donc pas une mesure en temps réel de l'état du lieu.

### Calque Trash Spotter

Le calque Trash Spotter représente les signalements de pollution actuellement observée et encore actionnable.

Il sert de lecture opérationnelle de la pollution signalée, distincte de la mémoire historique des actions.

### Lieux propres

Le vert est réservé aux zones explicitement déclarées propres (`clean_place`).
Il ne signifie ni score nul, ni score très faible, ni absence de donnée, ni
géométrie en cours d'édition.

Le vert ne doit pas être utilisé comme niveau de « faible pollution » d'une action.

### Participants et unités opérationnelles

Les actions déclarent le total réel des personnes présentes. Enfants et
Retraités sont des catégories complémentaires facultatives, sans âge exact ni
date de naissance. Le nombre d'adultes n'est pas une saisie indépendante : il
est calculé par l'owner canonique uniquement lorsque le total et les deux
catégories sont connus :

`adultCount = volunteersCount - childrenCount - retiredCount`.

Les champs persistés restent `childrenCount`, `adultCount` et `retiredCount`.
À la relecture, les colonnes typées connues et leurs `NULL` sont conservés tels
quels : aucun adulte manquant n'est recalculé et une composition partielle ne
devient pas complète. Les métadonnées historiques ne servent de repli que si
aucune catégorie typée n'est présente ; si elles contredisent le total persisté,
elles sont ignorées. Le calcul inverse appartient à la saisie et à la validation
des nouvelles valeurs, pas à l'hydratation d'un historique.
Le nombre public de participants est le total réel des personnes :

`participantsCount = childrenCount + adultCount + retiredCount`.

Cette valeur est conservée dans `volunteersCount` pour les surfaces de
participation, les KPI et les contrats scientifiques qui comptent des personnes.
Elle ne doit pas être remplacée par une unité pondérée.

Les indicateurs opérationnels qui mesurent une charge en temps peuvent utiliser
la dérivation distincte :

`effectiveVolunteerUnits = adultCount + 0,5 × childrenCount + 0,5 × retiredCount`.

La pondération est versionnée sous `effective-volunteer-units-v1` et centralisée
dans `apps/web/src/lib/actions/volunteer-participation.ts`. Le coefficient `1`
est l'unité de référence d'un adulte ; les coefficients `0,5` appliqués à un
enfant et à une personne retraitée sont une hypothèse métier d'efficacité
opérationnelle relative. Ils servent à représenter une contribution moyenne
estimée à la moitié de l'unité adulte dans les tâches de dépollution lorsque le
système ne collecte pas de mesure individuelle plus fine. Cette pondération ne
prétend pas que chaque enfant ou personne retraitée est exactement deux fois
moins efficace qu'un adulte : elle fournit une approximation commune, explicite
et versionnée pour les indicateurs qui ont besoin d'une unité opérationnelle.
Elle ne doit pas être lue comme une mesure de la valeur des personnes, de leur
engagement ou de leur performance individuelle. Une modification de cette
hypothèse doit faire évoluer la version de la formule et être motivée par une
décision métier documentée.

Ce proxy `CURRENT` est identique pour les deux familles de collecte. À titre
théorique seulement, lorsque la mesure nécessaire est connue et que `U` est
strictement positif, une intensité par unité opérationnelle pourrait être
décrite ainsi :

`I_dechets = masse_dechets_hors_megots_kg / U`

`I_megots = nombre_megots / U`

Ces deux ratios sont des applications possibles du proxy de capacité ; ils ne
signifient pas que ces intensités sont déjà utilisées partout dans le runtime.
Une mesure absente, une répartition démographique inconnue ou un dénominateur
`U` nul rendent le ratio `NA`. Le score CURRENT reste normalisé par le total
d'action explicitement enregistré ; le nombre réel de personnes n'est pas
remplacé par `U`. La référence historique `max(1, volunteersCount)` décrit un
comportement antérieur et ne s'applique plus aux actions dont l'effectif est
absent ou invalide.

#### Modèles candidats — `RESEARCH / NON NORMATIF`

Les coefficients historiques ci-dessous restent des hypothèses de recherche
conservées pour la traçabilité. Ils ne constituent pas les coefficients du
simulateur A/B/C, ni des coefficients runtime, une nouvelle version du contrat,
un benchmark de production ou une prévision de collecte.

Pour les déchets hors mégots, un modèle candidat pourrait être :

`U_dechets_candidat = A + 0,60 × E + 0,70 × R`

Pour les mégots, un autre modèle candidat pourrait être :

`U_megots_candidat = A + 0,25 × E + 0,40 × R`

Par exemple, pour deux adultes et trois enfants, le modèle `CURRENT` donne
`3,5` unités pour les deux familles. Les modèles candidats donneraient
respectivement `3,8` unités pour les déchets et `2,75` unités pour les mégots.
Ces nombres expriment uniquement des capacités relatives hypothétiques par
rapport à cinq adultes de référence ; ils ne prédisent ni une masse de déchets
ni un nombre de mégots effectivement collectés.

Une recherche future pourrait aussi distinguer la contribution individuelle et
un coût collectif de supervision :

`U_tache = A + w_E × E + w_R × R - S_tache`

où `S_tache` serait un éventuel coût de supervision exprimé en unités adultes
équivalentes. Cette expression est une piste de recherche uniquement. Il ne
faut pas combiner les coefficients nets candidats avec une pénalité de
supervision sans données, au risque de compter deux fois le même effet. Les
variables potentiellement pertinentes — temps de supervision, familiarité et
coordination, discussions, disponibilité initiale des déchets, saturation d'un
secteur, recherche et mobilité, sécurité, équipements et formation de
sous-groupes — ne sont pas calculables à partir des seules données actuelles.
La variabilité individuelle interdit également d'attribuer automatiquement une
performance réduite à une personne du seul fait de son statut de retraité.

### Simulateur expérimental A/B/C — `RESEARCH / NON NORMATIF`

Le module privé [`volunteer-participation-research.ts`](../../apps/web/src/lib/actions/volunteer-participation-research.ts)
permet de comparer déterministiquement trois modèles de recherche. Il ne
persiste rien, n'est appelé par aucun scorer, RPC, système de récompense ou
indicateur de production et ne modifie pas `effective-volunteer-units-v1`.
Le contexte métier persistant de l’action est indépendant de cette configuration
de recherche : il ne connaît que `citizen`, `company` et `school`, et une famille
reste `citizen`. En production, sans choix explicite, la finalisation valide
propose `school` seulement si `3 * childrenCount > 2 * volunteersCount` ; une
égalité reste `citizen`. Cette règle ne remplace ni `organizer_type`, ni
`record_type`, ni `action_phase`, et ne constitue pas une preuve d’organisation
scolaire ou une condition de récompense.

La configuration (`ordinary`, `family` ou `school`) est une entrée explicite de
ce simulateur de recherche :
le moteur ne choisit jamais un modèle à partir de la taille du groupe.

| Modèle | Déchets hors mégots | Mégots | Configurations | Statut |
| --- | --- | --- | --- | --- |
| A | `A + 0,50 E + 0,50 R` | `A + 0,50 E + 0,50 R` | toutes | réutilise le calcul `CURRENT` |
| B | `A + 0,60 E + 0,80 R` | `A + 0,40 E + 0,50 R` | ordinaire, familiale | hypothèse expérimentale |
| C | `A + 0,45 E` | `A_collecteurs_megots` | scolaire sans retraité | hypothèse expérimentale |

Dans ce tableau, `A` désigne les adultes dérivés par la formule canonique
`volunteersCount - childrenCount - retiredCount`, `E` les enfants et `R` les
retraités. Une composition incohérente, fractionnaire, négative, non finie ou
hors validation est refusée. Pour C, une présence de retraités rend le modèle
non applicable plutôt que de déclencher un coefficient scolaire inventé.

Pour les mégots du modèle C, le nombre d'adultes collecteurs doit être fourni
explicitement avec sa base (`OBSERVED` ou `HYPOTHESIS`). L'hypothèse « tous les
adultes collectent » est donc déclarée comme `HYPOTHESIS / ALL_ADULTS`; elle ne
doit pas être inférée de la présence des adultes. Un zéro explicite reste un
zéro, tandis qu'une affectation absente rend cette capacité indisponible.
Les enfants ne sont pas affectés aux mégots dans C et les adultes consacrés
uniquement à l'encadrement ne sont pas comptés comme collecteurs.
La provenance est contrôlée comme un contrat : `OBSERVED` exige un nombre
entier fini entre zéro et le nombre d'adultes sans propriété `hypothesis` ;
`HYPOTHESIS / ALL_ADULTS` exige exactement tous les adultes ;
`HYPOTHESIS / EXPLICIT` autorise un sous-ensemble d'adultes. Une affectation
contradictoire est `INVALID_INPUT`, conserve son motif déterministe et ne
produit ni capacité ni projection de mégots. Cette validation concerne le
module de recherche privé et ne modifie ni les coefficients ni les mesures
réelles.

Le moteur sépare les personnes présentes (`volunteersCount`), les unités
`CURRENT`, les capacités expérimentales de déchets et de mégots, les quantités
réellement collectées et les projections simulées. Une projection n'est
disponible que si la durée effective `T_eff` et le rendement de référence
correspondant sont fournis explicitement :

`Q_D = R_D × T_eff × U_D` en kilogrammes de déchets hors mégots ;

`Q_M = R_M × T_eff × U_M` en nombre de mégots.

`R_D` et `R_M` ne reçoivent aucune valeur par défaut et ne proviennent pas de
`action_collection_reference_averages_v1()`, qui produit des moyennes par
participant et par action. Les kilogrammes et les mégots restent des unités
distinctes. Une valeur inconnue reste indisponible (`NA` dans la lecture
scientifique), alors qu'un zéro fourni explicitement est calculé sans arrondi
intermédiaire. Les comparaisons exposent les écarts absolus et relatifs à A
lorsque les deux valeurs sont disponibles.

Le module permet aussi une sensibilité ponctuelle du coefficient `R` pour les
déchets (`0,50`, `0,80`, `1,00`). Cette analyse ne modifie pas le coefficient
des mégots, ne crée pas un modèle D permanent et ne consacre aucune valeur
comme mesure de performance des retraités. Le statut de lecture est donc
explicite : `CURRENT` pour `effective-volunteer-units-v1`,
`RESEARCH / NON NORMATIF` pour A/B/C et leurs sensibilités, et `NA` lorsque la
mesure ou l'affectation nécessaire est inconnue.

Les trois catégories ont aussi une fonction descriptive : elles permettent
d'estimer la répartition des générations de bénévoles mobilisées sur les actions
de dépollution lorsque les trois valeurs sont connues. Cette répartition décrit
la composition des groupes ; elle ne remplace ni le nombre réel de participants,
ni une analyse démographique exhaustive, et ne doit pas être utilisée pour
inférer une efficacité individuelle.

Les catégories sources connues sont persistées dans les colonnes typées
`children_count`, `adult_count` et `retired_count`, atomiquement avec
`volunteers_count`. Les catégories inconnues restent `NULL`; un adulte n'est
jamais inféré d'un total seul. `[cmm-meta]` reste un repli de lecture lorsque
les colonnes typées sont absentes, sans masquer des valeurs typées présentes ni
incohérentes. Une composition partielle cohérente est conservée et ne produit
pas d'unités opérationnelles tant que ses sources ne suffisent pas.
Pour une ancienne action qui ne possède que `volunteersCount`, ce nombre reste
le nombre historique de participants, les trois catégories et les unités
opérationnelles restent inconnues (`NULL`). Il est interdit de supposer que ces
participants étaient adultes. Le contrat détaillé de stockage et de compatibilité
est défini dans `documentation/architecture/data-governance.md`.

Les champs de durée gardent leur précision réelle pour le stockage et les
calculs. Sur les surfaces de synthèse destinées aux bénévoles, l'affichage
peut être arrondi au quart d'heure le plus proche pour faciliter la lecture ;
les horaires source, la valeur stockée et tous les calculs restent exacts à la
minute. Cette convention UX ne s'applique pas aux éditions, exports, contrôles
administratifs ou preuves techniques qui attendent la minute exacte. Le
contrat détaillé est défini dans
[`data-governance.md`](../architecture/data-governance.md).

## 2. Score de pollution constatée

Le score de pollution constatée est un proxy compris entre 0 et 100.

Il est dérivé des informations disponibles lors de l'action, notamment :

- masse de déchets collectée ;
- nombre de mégots collectés ;
- références de calibration utilisées par le runtime ;
- normalisation par bénévole à partir de l'effectif d'action explicite valide ;
  la durée n'entre pas dans la formule ni dans la population de référence.

Le runtime calcule deux composantes indépendantes : l'intensité de déchets en
kg par bénévole et l'intensité de mégots en mégots par bénévole.
Chaque composante est comparée à sa référence globale maximale, puis bornée
entre 0 et 100. Le score historique retient la composante exploitable la plus
élevée ; une métrique absente reste indisponible et, lorsqu'aucune composante
n'est exploitable, le score est indisponible. La méthode actuellement utilisée
doit être lue directement dans :

`apps/web/src/lib/actions/pollution/pollution-score.ts`

La méthode de mesure de la masse hors mégots reste distincte de son score
normalisé. `balance_suspendue` et `balance_au_sol` indiquent une masse pesée ;
`estimation_visuelle` doit être signalée par « Valeur estimée, non pesée » sur
la masse et sur la composante déchets qui en dépend. Une méthode absente ou
`inconnue` reste inconnue. Le score mégots conserve sa provenance indépendante
quand il est calculé sans cette masse. Les mégots ne sont pas estimés
visuellement ou par IA : leurs sources brutes et conversions versionnées
restent régies par leurs contrats. Le pilote photo IA ACT-004 reste PLAN et
n'alimente pas automatiquement le bilan. Ces mentions ne changent aucune
formule, référence scientifique ou donnée brute.

Cette référence maximale du score cartographique ne doit être confondue ni avec
le repère visuel du formulaire ni avec la RPC globale historique
`action_collection_reference_averages_v1()`. Le formulaire utilise la RPC
append-only `action_collection_context_reference_averages_v1()`, qui sépare
`citizen`, `company` et `school` et calcule, par action, la moyenne
arithmétique de `waste_kg / U_D` et `cigarette_butts / U_M`. Les contextes ne
sont jamais mélangés. `citizen` et `company` utilisent `A + 0,50 E + 0,50 R`;
`school` utilise `U_D = A + 0,45 E` et `U_M = A`, sans coefficient automatique
pour les retraités. Les zéros valides sont conservés, les `NULL` sont exclus
indépendamment pour chaque métrique, les comptes de sources sont séparés et
`Référence insuffisante` est affiché sous deux sources. Les unités positives
peuvent être fractionnaires (`0,45`, `0,50`, `1`) et ne sont jamais remplacées
par `volunteersCount` lorsque la composition contextuelle est inconnue. La
population publique exclut les actions privées ou non visibles ; une action
en préparation ne peut donc pas alimenter cette moyenne. Chaque métrique
exige au moins deux actions sources indépendantes : une source seule reste
indisponible, tandis que deux zéros valides produisent une référence nulle.
La surcharge publique sans argument délègue à la surcharge datée avec
`current_date` dans une frontière `SECURITY DEFINER` à `search_path` fixé ; les
deux signatures partagent ainsi exactement le prédicat d'éligibilité courante,
les formules et le minimum de sources sans ouvrir l'accès aux snapshots.
Avec une référence nulle, la valeur courante et la référence restent affichées
mais aucun pourcentage ni sens de flèche n'est calculé. Le libellé d'unité est
`Moyenne par unité opérationnelle estimée`; il ne s'agit ni de kg/personne ni
d'un rendement horaire. Ce minimum réduit le risque de surinterpréter un
petit échantillon et ne constitue pas une calibration scientifique. Cette
lecture descriptive ne modifie ni le score cartographique, ni les mesures
brutes, ni la RPC globale historique.

### Version statistique publiée et propagation

Les indicateurs ne lisent pas les champs statistiques d'un brouillon, d'une
correction en attente, d'une inscription ou de `action_participants`.
`action_statistical_versions` conserve la dernière version approuvée et
publiée du formulaire, avec les participants déclarés, leur composition, les
quantités, la durée et le contexte. Une publication modifiée compare le
snapshot précédent au nouveau formulaire complet ; la contribution précédente
est retirée et la nouvelle appliquée dans la même transaction. Les ratios sont
recalculés depuis les valeurs complètes, jamais par addition de ratios.

Chaque application est enregistrée par version dans
`public_impact_action_contribution_applications`, ce qui rend les rejeux
idempotents et permet une reconstruction sans double comptage. Les actions
historiques dont la date de publication ou la composition sont inconnues sont
conservées comme telles ; `approved` ne constitue pas à lui seul une preuve de
terrain. Cette séparation ne modifie pas les contrats indépendants de
participation confirmée et de gamification.

La population d'une référence est également revalidée sur l'action courante au
moment de la lecture : une action devenue privée, masquée, rejetée, annulée ou
marquée `test` est exclue immédiatement, même si son snapshot demeure conservé
pour l'historique. Une réhabilitation admissible réutilise ce snapshot sans
inventer de nouvelle publication ni doubler la source.

Les vues techniques de population des références pollution et de source
statistique cartographique ne sont pas lisibles directement par `anon` ou
`authenticated`. Les RPC filtrées restent les seules surfaces publiques ; elles
conservent les formules, les `NULL`, les zéros et les dénominateurs existants.

Dans l'étape de déclaration, chaque indicateur choisit sa référence sans
mélanger les dénominateurs. Lorsque la référence contextuelle pondérée et ses
sources sont disponibles, le courant est divisé par les unités opérationnelles
du contexte. Sinon, le formulaire peut utiliser `collectionReferences`, la
la référence globale actuelle `action-collection-reference-averages-v2`, dont
le dénominateur est `collectors_count`. Le courant est alors divisé par le
nombre de personnes ayant ramassé renseigné dans le bilan final. Si ce nombre
est inconnu, aucune comparaison globale n'est calculée. Les moyennes
contextuelles conservent leur dénominateur `effective-volunteer-units-v1`.
Les deux indicateurs peuvent donc utiliser des modes différents dans une même
action. La RPC globale reste dynamique et ne constitue pas une publication
mensuelle figée. `action_collection_reference_averages_v1()` est conservée
pour la lecture historique et ne doit pas être présentée comme la référence
globale CURRENT.

#### Observation historique de la référence globale — 06/11/2026

Une vérification Supabase du 06/11/2026 comptait 8 actions, dont 5 approuvées,
publiques, visibles, terminées et exploitables par
`action_collection_reference_averages_v1()`. Les cinq lignes anonymisées
retenues étaient :

| Participants | Déchets (kg) | Mégots |
| ---: | ---: | ---: |
| 15 | `NULL` | 3 750 |
| 10 | `NULL` | 750 |
| 20 | 20 | 6 250 |
| 10 | `NULL` | 1 875 |
| 10 | 20 | 1 250 |

La RPC calcule la moyenne arithmétique des ratios par action, indépendamment
pour chaque indicateur :

- déchets : `((20 / 20) + (20 / 10)) / 2 = 1,50 kg/participant`, avec 2 sources ;
- mégots :
  `((3 750 / 15) + (750 / 10) + (6 250 / 20) + (1 875 / 10) + (1 250 / 10)) / 5`
  `= 190 mégots/participant`, avec 5 sources.

Les totaux correspondants sont 40 kg, 13 875 mégots et 65 participations. Ils
ne doivent pas être utilisés pour reconstruire la référence : le ratio des
totaux sur les seuls participants des actions possédant la mesure vaut environ
`1,3333 kg/participant` pour les déchets (`40 / 30`) et `213,4615`
mégots/participant (`13 875 / 65`). Cette différence documente le choix de la
moyenne arithmétique par action ; elle ne constitue ni une nouvelle formule ni
une pondération contextuelle.

Cette observation est une référence historique brute, datée et non pondérée.
Elle n'est ni une constante de production, ni une moyenne mensuelle figée, ni
une référence contextuelle `citizen`/`company`/`school`. Les actions en attente,
futures, privées, masquées, non approuvées ou sans mesure exploitable sont
exclues par la RPC. Une valeur `NULL` est absente et n'est pas transformée en
zéro ; un zéro explicitement déclaré reste une source valide. La fixture de
régression anonymisée et les preuves de parité se trouvent dans
`apps/web/src/lib/actions/action-collection-reference-averages.test-fixtures.ts`,
`action-collection-reference-averages.test.ts` et
`apps/web/supabase/tests/action-collection-reference-averages.pgtap.sql`.

Les snapshots mensuels contextualisés dérivés de cette référence conservent
les moyennes par unité effective, les comptes de sources, le contexte, la
version de formule et la date de capture; ils ne contiennent pas les
observations individuelles. Ils permettent un suivi descriptif par unité à
périmètre comparable. Ils ne mesurent ni une durée de tâche ni des
heures-personnes affectées aux déchets ou aux mégots. Ni cette moyenne par
collecteur ni la durée totale d'une action ne justifient un rendement horaire
par tâche. Une calibration future nécessiterait de relier, pour chaque action,
les masses/quantités mesurées aux personnes et durées réellement affectées à
chaque tâche, avec contexte, provenance, unité et couverture explicites.

### Identité des projections et convergence

Les références et agrégats dérivés portent l'identité de la méthode qui les a
produits. Les propriétaires actuels sont distincts :

- `action-collection-reference-averages-v1` pour la moyenne globale historique
  des actions avant la collecte réelle ;
- `action-collection-reference-averages-v2` pour la moyenne globale CURRENT,
  calculée par personne ayant effectivement ramassé ;
- `contextual-effective-units-v1` pour les moyennes contextualisées
  `citizen`, `company` et `school` du formulaire ;
- `pollution-score-references-v3` pour le maximum global indépendant et les
  maxima régionaux français calculés par code COG officiel ; V1/V2 restent des
  versions historiques ;
- `impact-terrain-public-2026.09-v7` pour l'état incrémental et les agrégats,
  dont la répartition publique des mégots par état et la masse par état issue
  des résultats de lots persistés. Le moteur TypeScript fournit les résultats
  courants des lots conservés à la projection SQL de service ; les masses
  transportent leur provenance et leur version de conversion, et aucun agrégat
  SQL ne réapplique un facteur.
  Les actions legacy ne sont classées par état que si leur qualification
  historique est fiable ; une provenance ambiguë reste non classée et une
  masse sans source identifiable reste inconnue, y compris dans les agrégats
  mensuels de l'impact public.

Pour l'état incrémental public, l'éligibilité permanente d'une contribution
(`status`, phase, visibilité, accès public et provenance) est distincte de son
appartenance temporelle à la fenêtre. Une action future admissible peut donc
être conservée dans la projection avec `eligible_non_temporal = true` mais
`eligible_temporal = false` ; l'avance quotidienne l'active exactement lorsque
sa date est atteinte, sans mutation de l'action ni reconstruction complète.
L'avance protégée par le verrou d'état expire les contributions sous le
plancher et reste idempotente. Les RPC de référence historiques conservent,
elles, leur prédicat date-aware et continuent d'exclure les actions futures.
Lors de l'introduction de cette séparation, une migration forward-only peut
reconstruire une seule fois les projections dérivées déjà agrégées sous le
verrou d'état : elle remet en correspondance les marqueurs temporels et les
compteurs sans addition incrémentale, et ne modifie ni les actions ni leurs
snapshots canoniques.

Ces identités ne sont pas interchangeables : une moyenne contextualisée n'est
pas le maximum de référence du score cartographique, et aucune de ces
projections ne remplace une observation brute. Lorsqu'une version publique
change, le job de maintenance reconstruit l'état dérivé si sa méthode ne
correspond plus à la version courante, puis produit l'agrégat et le snapshot
public compatibles. Le snapshot hebdomadaire des références cartographiques
est rafraîchi séparément ; un cache ou un snapshot d'une autre méthode est
refusé comme `CURRENT` et déclenche le chemin de recalcul.

Le recalcul ne porte que sur les valeurs dérivées dont la source canonique est
encore identifiable. Une masse réellement pesée, un compte déclaré, une
mesure historique sans provenance exploitable et un snapshot publié restent
inchangés. Les snapshots historiques et les PDF déjà publiés sont conservés ;
ils peuvent être relus comme historiques, mais ne sont jamais réécrits avec la
méthode courante. Les écritures de reconstruction sont transactionnelles,
protégées par le verrou d'état public et rejouables après échec.

Les références contextualisées du formulaire sont capturées le premier jour de
chaque mois dans le snapshot public `action-collection-context-references-monthly`.
La capture appelle `action_collection_context_reference_averages_v1()` avec la
borne du dernier jour du mois précédent : une action devenue admissible pendant
le mois courant n'influence donc que la publication suivante. Le snapshot porte
la période, la date de génération, la version `contextual-effective-units-v1`
et, pour chaque contexte et indicateur, le nombre de sources. Les écritures sont
atomiques et idempotentes via le registre de maintenance existant ; une métrique
nouvellement indisponible ne remplace pas sa dernière référence valide, et une
première publication sans source suffisante reste indisponible. Seuls ces
agrégats publics sont exposés : aucune ligne d'action ni composition individuelle
n'est incluse dans le payload.

#### Procédure CURRENT de changement de proxy scientifique

Le changement d'un facteur suit le même ordre pour les lots collectifs et
individuels : (1) conserver la mesure source, la version et le résultat
historique ; (2) ajouter la nouvelle version et son identité effective dans le
moteur canonique ; (3) vérifier la parité TypeScript/SQL et refuser un facteur
modifié sans identité modifiée ; (4) reconstruire les dérivés éligibles, puis
les références SQL, moyennes contextualisées, KPI, agrégats publics, snapshots
CURRENT et attributions/gamification dépendantes ; (5) exécuter le même plan
après échec jusqu'à convergence. Une observation brute, une provenance inconnue,
un PDF publié ou un snapshot historique est hors recalcul. Le lock SQL, les
clés d'événement et les upserts existants rendent la reprise idempotente ; un
cache ou snapshot portant une autre identité est refusé comme CURRENT.

Le contrôle de capacité des lots est également canonique : les conversions
sont arrondies lot par lot, puis leur somme doit rester inférieure ou égale à
`5 000 000` mégots. Le formulaire et le serveur utilisent ce même contrôle ;
un lot volumétrique qui dépasse cette capacité est rejeté avant persistance,
sans troncature. Une liste vide signifie l'absence de mesure, alors qu'un lot
explicitement saisi à zéro reste valide. La version de masse réellement
utilisée est enregistrée pour les nouveaux lots massiques ; les snapshots
historiques et leurs versions ne sont pas remplacés.

Le score doit être présenté comme :

> Pollution constatée avant l'action

et non comme :

> Pollution actuelle

Les quantités collectées servent de proxy de l'état rencontré avant ou pendant l'action. Elles ne constituent pas une mesure instrumentale exhaustive de la pollution du lieu.

Dans l'interface, ce score reste une valeur interne comprise entre 0 et 100,
mais il est affiché en pourcentage (`x %`). La règle commune de formatage est
documentée dans [`ui-score-formatting.md`](../design-system/ui-score-formatting.md).

## 3. État post-action

La projection distingue :

- `S` : score de pollution constatée avant l'action ;
- `S_post` : score observé après l'action lorsqu'une mesure post-action fiable existe ;
- `t` : nombre de jours écoulés depuis l'action.

Une vraie mesure post-action doit toujours être prioritaire.

Le contrat de données prévoit le champ optionnel `postActionPollutionScore` (projeté vers `post_action_pollution_score` dans les objets de carte). L'absence de ce champ signifie qu'aucune mesure résiduelle explicite n'est disponible ; elle ne signifie pas que le lieu a été mesuré propre après l'action.

Pour une action terminée sans mesure post-nettoyage explicite, le modèle générique peut utiliser :

`S_post = 0`

Cette valeur est une hypothèse de modélisation signifiant « action considérée comme ayant remis le lieu à un état propre de référence ». Elle ne doit jamais être présentée comme une mesure réellement effectuée.

## 4. Projection non linéaire de re-pollution

Un lieu historiquement très pollué est supposé pouvoir retrouver rapidement un niveau élevé, tandis qu'un lieu faiblement pollué est supposé évoluer plus lentement.

La projection générique utilise donc une vitesse dépendante du score historique.

### Temps de retour à 80 % du niveau historique

Pour un score historique `S` compris entre 0 et 100 :

`T80(S) = 28 + 152 × (1 - S / 100)²`

`T80` est exprimé en jours.

Il représente le temps nécessaire au modèle pour parcourir environ 80 % de l'écart entre l'état post-action et le niveau historiquement observé.

Ordres de grandeur :

| Score historique S | T80 approximatif |
|---:|---:|
| 20 | 125 jours |
| 50 | 66 jours |
| 80 | 34 jours |
| 100 | 28 jours |

### Score de pollution projetée

La projection est :

`P(t) = S_post + (S - S_post) × (1 - exp(-ln(5) × t / T80(S)))`

avec :

- `P(t)` : pollution projetée au jour `t` ;
- `S` : pollution constatée avant l'action ;
- `S_post` : état post-action observé ou hypothèse de modèle ;
- `t` : jours écoulés depuis l'action.

Avec `S_post = 0`, après 30 jours, les ordres de grandeur sont :

| Score historique S | Pollution projetée à 30 jours |
|---:|---:|
| 20 | ≈ 6 |
| 50 | ≈ 26 |
| 80 | ≈ 61 |
| 100 | ≈ 82 |

Ces valeurs sont des estimations issues du modèle. Elles ne constituent pas des observations terrain.

## 5. Pourquoi une progression non linéaire

Une pénalité temporelle additive linéaire identique pour tous les lieux créerait une hypothèse peu crédible : elle supposerait que tous les espaces se re-polluent à la même vitesse.

Le modèle non linéaire encode au contraire l'hypothèse suivante :

- un lieu historiquement peu pollué nécessite plusieurs mois avant de retrouver un niveau projeté significatif ;
- un hotspot historiquement très pollué peut retrouver un niveau élevé en quelques semaines ;
- lorsque `S_post ≤ S`, la projection converge vers `S` sans le dépasser ; une mesure post-action supérieure à `S` reste bornée à 100 par le runtime.

Cette relation est une heuristique produit versionnée. Elle devra être recalibrée lorsque CleanMyMap disposera de suffisamment d'observations répétées.

## 6. Confiance des projections

Le runtime expose un resolver pur `resolveProjectionConfidence`. Il qualifie la robustesse des données d'entrée disponibles pour une projection ; il ne donne ni une probabilité de justesse, ni une validation empirique du modèle. La validation statistique reste le rôle futur du ledger d'erreur.

Les facteurs exposés sont :

- `geometry.confidence`, classée selon les seuils runtime de géométrie fiable et documentée ;
- la source de `S_post` (`measured` ou `model_baseline`) ;
- la calibration locale et son nombre d'intervalles valides ;
- la complétude déclarée de l'historique (`complete` ou `partial`).

Le niveau `high` exige simultanément une géométrie fiable, un `S_post` mesuré, une calibration locale avec au moins le nombre runtime d'intervalles requis pour une preuve forte, et un historique complet. Le niveau `medium` est attribué lorsque plusieurs preuves solides sont réunies sans satisfaire toutes ces conditions. Le niveau `low` est le défaut pour une projection générique, une géométrie approximative ou inconnue, une calibration insuffisante ou une source partielle.

Les constantes de ce resolver sont centralisées dans `PROJECTION_CONFIDENCE_CONSTANTS` : seuil de géométrie fiable, seuil de géométrie documentée, minimum d'intervalles locaux pour une preuve forte et minimum de preuves solides pour `medium`. Le minimum local est partagé avec le seuil d'override de la calibration existante ; la carte ne duplique donc pas cette règle.

La carte affiche cette information de manière neutre sous la forme « Confiance faible », « Confiance moyenne » ou « Confiance élevée ». Elle ne modifie jamais la couleur, l'opacité, l'épaisseur ou le style des tracés selon ce niveau : la palette reste exclusivement pilotée par le score de pollution projetée. Le read path cartographique actuellement partiel ne peut pas produire une confiance élevée par déduction.

## 7. Calibration locale de la vitesse de re-pollution

Le runtime possède une capacité domaine pure qui peut apprendre un `T80` local à partir de plusieurs actions terminées. Elle ne crée pas encore d'identifiant canonique de lieu, de `place_id` persistant, de table Supabase ou de migration. Chaque groupe expose une identité explicitement dérivée : `derivedPlaceKey`. Cette clé est remplaçable par un futur identifiant canonique sans changer l'API publique de projection.

### Rapprochement conservateur

Seules les actions `approved` dont `actionPhase` vaut `post_action_complete`, dont la qualité n'est pas bloquante, et qui disposent de coordonnées, d'une date observée et d'un libellé exploitable sont candidates. Les points et polygones sont traités ; les polylines/parcours sont exclus de ce premier apprentissage afin de ne pas transformer un long itinéraire en un seul lieu.

La distance spatiale est le critère principal. Les seuils sont centralisés dans `apps/web/src/lib/actions/pollution/local-repollution-constants.ts`, puis exposés par la façade `local-repollution-calibration.ts` :

- à au plus `nearDistanceMeters` (valeur runtime actuelle : 20 m), le rapprochement ne dépend pas du libellé ;
- au-delà et jusqu'à `labelRequiredDistanceMeters` (60 m actuellement), les libellés normalisés doivent être compatibles ;
- au-delà, les observations ne sont jamais fusionnées, même si leurs noms sont identiques.

Le regroupement et sa clé sont déterministes indépendamment de l'ordre d'entrée. Les observations d'un lieu dérivé sont ensuite triées par `observedAt` pour former des intervalles consécutifs.

### Estimation inverse

Pour un intervalle valide, le runtime reprend le même modèle canonique que la projection générique. Avec `S` le score historique de l'action précédente, `S_post` sa mesure post-action réelle ou le baseline documenté `0`, `S_next` le score historique observé ensuite et `deltaDays` le temps écoulé :

`f = (S_next - S_post) / (S - S_post)`

`T80_local = -ln(5) × deltaDays / ln(1 - f)`

Une estimation numérique n'est conservée que si `deltaDays` atteint le minimum runtime de 7 jours, que le dénominateur est exploitable et que `0 < f < 1`. Les observations suivantes au moins aussi élevées que la précédente sont conservées séparément comme preuve de re-pollution rapide, sans leur fabriquer un `T80` exact. Les valeurs locales sont bornées par les constantes runtime actuelles de 7 à 365 jours.

Pour plusieurs intervalles valides, le runtime utilise leur médiane plutôt que leur moyenne. Une seule estimation est exposée comme confiance `low` informative mais ne remplace pas le fallback. L'override `local_history` est activé uniquement à partir de 2 intervalles valides (`medium`) ; la confiance devient `high` à partir de 4. Sinon, la provenance exposée reste `generic` et la formule `T80(S)` générique est utilisée. Le temps écoulé n'est jamais appliqué deux fois.

### Complétude de la source

La carte lit actuellement un flux borné par une fenêtre temporelle, une limite et éventuellement un viewport. Cette lecture ne garantit donc pas un historique complet. La capacité accepte explicitement `sourceCompleteness: "complete" | "partial"` et refuse toute calibration locale lorsque la source est `partial` ; une vue partielle ne peut pas activer silencieusement un apprentissage. Le seam est prêt pour un futur read path qui pourra prouver la complétude de l'historique avant de passer `complete`.

Le modèle générique reste donc le fallback des lieux sans historique complet, avec moins de 2 intervalles valides ou avec une calibration hors bornes. Cette calibration locale est une heuristique versionnée, pas une mesure en temps réel.

## 8. Résolution de l'état courant par lieu

Le runtime expose un resolver pur `resolveCurrentPlaceStates` qui produit un
`CurrentPlaceState` déterministe pour chaque identité de lieu dérivée. Il
réutilise les mêmes prédicats de validité et les mêmes règles spatiales que la
calibration locale ; il ne crée pas de `place_id`, ne fusionne pas les lignes
sources et ne supprime aucun enregistrement.

La priorité de résolution est :

1. observation terrain récente ;
2. projection issue de la dernière action ;
3. observation historique lorsqu'aucune projection exploitable n'est disponible.

Une action quantitative plus récente peut donc remplacer l'état projeté issu
d'une action précédente. Un Trash Spotter qualitatif produit un état
`observed` avec `scoreKind: unavailable` et le libellé
`Pollution observée · niveau non quantifié` ; le resolver ne fabrique jamais un
score à partir du seul type ou d'une catégorie de déchets. Un `clean_place`
récent produit un état explicitement propre, également sans score de pollution.
Une observation antérieure à la dernière action ne peut pas remplacer sa
projection.

Chaque état conserve son `record`, son `recordSource`, sa date, sa provenance,
sa date de dernière action et la liste des `historicalActions` du lieu dérivé.
Pour un état projeté, `scoreKind` vaut `projected`; pour une mesure quantitative,
`measured`; pour un Trash Spotter qualitatif ou un lieu propre, `unavailable`.
Les polylines ne sont pas des ancres de lieu : un spot ponctuel proche d'un
parcours reste un état séparé et ne recolore pas toute la route.

Le contrat prévoit dès maintenant le champ optionnel
`metadata.observedPollutionScore` pour une future observation Trash Spotter
réellement mesurée. Le read path actuel ne le renseigne pas et aucune donnée de
persistance n'est inventée.

### Lectures « Observé » et « Projeté aujourd'hui »

Le contrôle compact de la carte propose deux lectures du même état courant,
résolues par `resolveCurrentPlaceStateViews` à partir des mêmes contrats
sources :

- **Observé** affiche uniquement la dernière observation terrain réellement
  disponible. Une mesure `S_post` est alors l'observation post-action la plus
  récente ; le baseline `S_post = 0` du modèle n'est jamais affiché comme une
  observation. Un Trash Spotter qualitatif reste « Pollution observée · niveau
  non quantifié » et un `clean_place` reste explicitement propre.
- **Projeté aujourd'hui** calcule l'état à la date courante avec la projection
  existante et la calibration locale lorsqu'elle est activable. Une observation
  terrain plus récente remplace toujours la projection, y compris dans cette
  lecture.

La provenance affichée est donc « Observé le … » ou « Projeté aujourd'hui ·
dernière observation le … ». Une projection T80/P(t) utilise exclusivement le
score historique régional de l'action. Le choix Global/Région ne modifie que la
comparaison affichée ; si la région ou sa référence positive manque, la
projection est indisponible. Une observation post-action réelle peut toujours
être présentée avec sa provenance et sa date.

### Références de score

Le contrat expose une référence **Globale** et une référence **Région** pour
les actions françaises disposant d'un pays `FR` et d'un code COG officiel. La
RPC `action_pollution_score_references_v3()` conserve la population globale
admissible existante et calcule les maxima régionaux indépendamment, sans
minimum d'actions ni de sources. Le snapshot versionné
`map-pollution-score-references-2027.01-v7-global-regional-approved-visible-population`
est lu une fois ; aucun fetch de référence n'est fait par action. Les
attributions inconnues ou étrangères ne sont pas déduites d'une langue, d'un
nom ou d'un code départemental.

L'écran admin « Records des références pollution » consulte les mêmes records
admissibles que la RPC V3. Pour chaque record, il expose les quantités,
l'effectif, les ratios `quantité / bénévoles`, l'attribution régionale, la
provenance, la version statistique, le type/date de publication connus et les
indicateurs de maximum global et régional. `unknown` et
`legacy_approved_unpublished` restent visibles et admissibles selon les règles
CURRENT; la date inconnue n'est pas reconstituée.

Une correction exige un motif et la révision `updated_at` observée. Le serveur
refuse une écriture concurrente; l'audit admin conserve l'acteur, le motif et
les valeurs précédentes/nouvelles. Une correction historique crée une nouvelle
version statistique `legacy_approved_unpublished` et conserve
`published_at = NULL`. Les versions précédentes et les mesures brutes restent
dans leur stockage canonique.

Après une correction de mesures, un changement d'éligibilité, un masquage ou
une révocation, la transaction invalide le snapshot partagé des références.
Le serveur tente ensuite une reconstruction forcée de la seule projection
globale/régionale; si elle échoue, le lecteur public écarte le snapshot
invalidé et relit l'agrégat SQL V3 sans cache mémoire. Le rafraîchissement
hebdomadaire existant demeure la génération normale. L'audit effectue une RPC
admin bornée par page, sans requête par record ni calcul de score individuel;
l'historique de modération n'est lu qu'après sélection d'un record. Les coûts
externes par invocation Vercel/Supabase et en octets nécessitent les métriques
de la plateforme et ne sont pas déduits de ce contrat.

Pour chaque action de référence, l'intensité est calculée avec l'effectif
d'action explicitement enregistré, entier et compris entre 1 et 500 :
`quantité / bénévoles`. Un effectif absent ou invalide rend le score de
l'action indisponible ; aucun bénévole n'est imputé. Les composantes déchets et mégots sont normalisées
séparément par leur référence maximale, puis le score historique retient la
composante la plus élevée parmi celles réellement exploitables. Une mesure
égale à zéro reste une mesure valide ; une métrique absente reste indisponible.
Le score global conserve cette référence maximale à l'échelle de toutes les
actions de référence. Historiquement, la population pré-77 était constituée
des actions `approved` et ne filtrait ni durée ni phase. La population CURRENT
utilise la dernière version statistique approuvée admissible : état approuvé,
phase `post_action_complete`, accès public, visibilité `visible`, revue
`not_required` ou `approved`, date d'action non future, provenance différente
de `test`, et publication `approved_published` ou
`legacy_approved_unpublished`. Une provenance `unknown` et une publication
historique inconnue restent admissibles. L'action courante peut être
`pending` pendant une correction sans retirer la dernière version approuvée ;
une action privée, masquée, rejetée, de test ou une version non admissible est
exclue. La durée ne participe pas à la formule ni à la sélection. La RPC ne
transforme pas la formule en bénévole-heure.

Cette distinction s'applique aussi aux agrégats Impact, aux rapports et aux
comparaisons temporelles : `waste_kg = 0` signifie une mesure nulle, tandis que
`waste_kg = NULL` signifie que la masse n'a pas été renseignée. Une somme peut
représenter les seules valeurs connues, mais elle doit conserver le nombre
d'actions éligibles, le nombre de masses connues et le taux de couverture. Une
masse de mégots, même qualifiée, reste distincte de `waste_kg` et les mesures
exposent séparément compteur, masse, volume, état et provenance. Une masse brute
de `1,2 kg` peut donc conserver un nombre dérivé de `3000` avec la provenance
`weight_converted` et sa version de formule sans remplacer une éventuelle valeur
de comptage brute. Un volume historique sans relation de conversion fiable reste
stocké seul, avec les dérivés à `NULL`; les nouveaux lots `volume_l` suivent le
proxy versionné documenté ci-dessous. Une conversion de masse dont la version
est inconnue reste indisponible pour la masse : elle ne devient pas une masse
estimée nulle. Le nombre connu est conservé, et la provenance `unknown` reste
distincte d'un `mass_kg = 0` explicitement mesuré.

Pour une saisie scalaire récente, `cigaretteButtsInputSource` conserve la dernière
unité effectivement saisie (`count`, `mass_kg` ou `volume_l`). Les deux autres
équivalences sont recalculées à partir de cette source et des versions canoniques
du moteur, sans qu'une valeur dérivée puisse devenir une nouvelle mesure
observée. Les anciennes déclarations sans cette provenance explicite restent
interprétées selon leurs provenances disponibles et ne sont pas réécrites.

La même règle s'applique aux attributions individuelles post-action : seuls
les comptes `action_participants` confirmés sont concernés. Un participant peut
avoir plusieurs lots mixtes (`count`, `mass_kg`, `volume_l`) ; le moteur LOT 1
calcule chaque lot une fois, arrondit le compte dérivé au niveau du lot, puis
additionne les équivalents. Le total individuel sert uniquement à remplacer la
quote-part de ce participant dans l'allocation du bilan ; il ne modifie pas et
ne ré-alimente jamais `actions.cigarette_butts`. Une paire historique nombre /
masse reste une mesure legacy unique, avec priorité au nombre, sans création
silencieuse de deux lots.

Lorsqu'un organisateur modifie une seule composante d'une attribution
individuelle, les composantes omises sont conservées avec leurs résultats,
versions et provenances persistés. Le PATCH ne reconstruit donc pas un lot
historique avec le facteur courant. Seul un remplacement explicite des lots ou
une réconciliation scientifique autorisée peut recalculer une dérivation ; une
version inconnue et des qualificatifs absents restent inchangés et signalés
comme non recalculables ou `NULL`.

Pour les bilans multi-lots de mégots, la source de vérité est la collection de
lots persistée dans les métadonnées de l'action. Chaque lot porte un identifiant
stable, une seule unité source (`count`, `mass_kg` ou `volume_l`), une valeur
non négative et l'état de la collecte, choisi explicitement lorsqu'un
équivalent doit être calculé. Le volume est une mesure source valide, pas un
champ informatif : `cleanmymap-butts-volume-v3` applique `600 mégots/L`.
Le calcul par lot réutilise `impact-terrain-2026-butts-mass-v3` pour une nouvelle
saisie : `0,22 g/mégot` propre/sec, `0,50 g/mégot` humide et le proxy théorique
provisoire `0,90 g/mégot` pour mouille. Ce dernier n'est pas une mesure
universelle ; aucune différence volumique selon l'état n'est démontrée. Le proxy volume reste `600 mégots/L`
pour les trois états ; aucune différence volumique par état n'est démontrée.
Les lots `cleanmymap-butts-volume-v1`
et `v2` conservent respectivement `600` et `700 mégots/L` ; leurs sources ne
sont pas réécrites. Le moteur calcule les deux autres équivalents depuis
chaque source count, mass_kg ou volume_l ; le nombre dérivé est arrondi par lot.
Pour les lots count ou mass_kg, le formulaire affiche également le volume
estimé par v3, sans l'ajouter au total des volumes source mesurés.
Ces coefficients sont des ordres de grandeur variables et estimatifs, non une
densité ou une masse physique universelle ; les anciennes mesures gardent leur
version `impact-terrain-2026-butts-mass-v1` et leurs valeurs. Le moteur arrondit
chaque nombre dérivé avant la somme et conserve les masses brutes mesurées
séparément des masses estimées. Les KPI et exports exposent la part comptée, la
part estimée, la provenance de masse et les versions utilisées afin de ne pas
mélanger les calculs.
Le champ `actions.cigarette_butts` reste la projection serveur de cette somme.
Une omission de lots lors d'un PATCH d'une action qui en possède déjà est
ambiguë et n'autorise pas le remplacement silencieux ; les historiques
ambigus conservent leurs valeurs et leur provenance disponibles.

Le `regionRelativeScore` compare l'intensité par bénévole au maximum de sa région, séparément pour déchets et mégots. Une seule action admissible peut fournir le maximum d'une composante. Une métrique `NULL` n'entre pas dans le maximum ; une mesure explicite égale à zéro reste admissible, mais ne peut pas à elle seule fournir une référence positive exploitable. Les codes régionaux sont ceux du COG français (dont Corse `94` et Réunion `04`). Hors France, ou sans attribution régionale vérifiée, le score régional est indisponible.

La comparaison Global/Région ne change pas les données ni les formules. Pour le modèle temporel, `S` est toujours le score historique régional calculé avec les références V3 de l'action. Il est interdit d'utiliser le score global comme entrée de `T80(S)` ou `P(t)`. Sans région ou sans référence positive, la projection reste indisponible, sans fallback national ni zéro fictif. Une observation réelle ultérieure conserve priorité et provenance ; elle n'est pas présentée comme une projection.

Sans référence globale V3 positive, aucun ancien défaut d'unité différente n'est réutilisé : la comparaison globale reste indisponible. La référence globale ne fournit jamais l'entrée du modèle temporel régional.
Les polylines restent hors du rapprochement point/zone ; un spot ponctuel ne
peut pas recolorer un parcours.

### Parité avec la preview homepage

La homepage affiche une preview du même feed cartographique public que
`/actions/map`. Le contrat commun fixe les éléments `approved`, la politique
temporelle `current_year`, les valeurs par défaut d'impact et de qualité, ainsi
que la sémantique des catégories. Les deux surfaces utilisent
`ActionPollutionScoreReferencesProvider`, qui lit
`/api/actions/map/pollution-score-references` avec le snapshot V6 et son
fallback RPC V2.

La preview peut réduire le viewport et la limite d'affichage, mais ne possède
ni moteur de données ni calcul de score/couleur indépendant. À période et
viewport identiques, elle doit donc produire les mêmes actions éligibles, le
même score et la même couleur que `/actions/map`. Le gris indique un
score indisponible ou une action non classée faute de collecte positive.
Une référence en chargement conserve son état dédié lorsqu'une classification
reste possible.

## 9. Couleurs de la carte d'actions

La couleur d'une action représente la pollution projetée, pas l'identité du type `action`.

Le contexte métier (`citizen`, `company`, `school` ou inconnu) est une dimension
descriptive indépendante : son pictogramme et son filtre ne changent ni le
score, ni la sévérité, ni l'impact, ni les références de collecte, ni les
couleurs. Une famille reste classée dans `citizen` ; le runtime ne déduit pas
un contexte depuis un organisateur, une rue ou un marqueur.

La progression visuelle est :

`bleu → orange → rouge → violet → noir`

avec :

- bleu : premier seuil de pollution ;
- orange : seuil suivant de pollution ;
- rouge : niveau fort ;
- violet : niveau critique ;
- noir : niveau extrême ;
- vert : lieu explicitement propre uniquement ;
- gris : action non classée avec une raison explicite : « Mesures absentes »
  lorsque les deux mesures sont absentes ; « Collecte nulle déclarée » dès
  qu'au moins une mesure vaut zéro et qu'aucune mesure n'est positive ;
  « Référence indisponible » lorsqu'une référence requise manque. La valeur
  absente reste distincte du zéro.

Une référence encore en chargement est un état transitoire distinct de
« Référence indisponible ». Elle ne classe pas temporairement une mesure
positive et ne transforme pas les mesures absentes ou nulles en état de
chargement. Les points, formes, catégories, journal, popup, légende et preview
homepage réutilisent les mêmes raisons. Les signalements Trash Spotter gardent
leur signal indépendant.

Cette exclusion concerne seulement la présentation cartographique. Une mesure
strictement positive dont le score est arrondi à zéro conserve la
classification scientifique si la référence est admissible. Les mesures
persistées, les références et les formules ne sont pas modifiées.

Les seuils et interpolations exacts doivent être centralisés dans le runtime et réutilisés par la carte, la légende et la page Méthodologie. Les repères de catégorisation actuels sont `0`, `30`, `60`, `80` et `100`, avec une interpolation continue entre les couleurs. Ils ne doivent pas être recopiés dans plusieurs composants.

Le choix des couleurs vise à rendre la progression immédiatement lisible tout en réservant le vert à une sémantique positive non ambiguë.

Sur le plan clair, le niveau extrême conserve son noir canonique. Sur le plan
contrasté sombre, ce même niveau est affiché en blanc pour rester lisible ; les
autres parcours et contours de zones reçoivent un casing blanc très fin. Cette
adaptation de contraste ne crée ni catégorie ni score supplémentaire : la
couleur reste pilotée exclusivement par la pollution.

Pendant la création ou l'édition dans `ActionDrawingMap`, les parcours et les
zones sont affichés en gris foncé neutre. Cette prévisualisation représente la
géométrie en cours d'édition ; elle ne prédit ni le score final, ni la palette
scientifique, ni l'état `clean_place`.

## 10. Grammaire géométrique

La couleur ne doit pas porter l'information de fiabilité géométrique. Cette information utilise d'autres canaux.

> **Socle `CURRENT` / évolution `TARGET`** — La couverture GPS multi-groupes,
> les contributions cartographiques, le support `MultiLineString` et la
> progression `cartography` sont implémentés et consommés par le runtime. La
> déduplication spatiale scientifique et la distance de couverture unique restent
> `PLAN / TARGET`.

La spécification produit détaillée de cette évolution est
[`couverture-gps-multi-groupes.md`](./couverture-gps-multi-groupes.md) (`PLAN / TARGET`).

### Réalité / déclaration / hypothèse

La provenance géométrique est une information métier indépendante de la
couleur de la carte :

- Dans le runtime `CURRENT`, `gps_tracking` = observation d'une trajectoire réellement
  enregistrée par le compagnon mobile pendant une mission terrain liée à
  l'action ; ses
  coordonnées proviennent exclusivement des `gps_points` persistés et sa
  distance observée vient de la métrique serveur de mission ;
- `gpx_import` = observation `CURRENT` d'une trajectoire fournie par l'utilisateur ; sa
  distance est mesurée depuis la trace GPX ; `gpxImport` reste réservé à cet
  import et ne décrit jamais une mission mobile ;
- Un export du générateur porte une provenance machine `planned`. Sa
  réimportation reste une donnée de préparation et ne crée pas de contribution
  `gpx_import`. Un fichier sans marqueur explicite reste inconnu jusqu'à ce que
  l'utilisateur précise s'il s'agit d'un parcours prévu ou d'une trace terrain.
- `manual` = parcours ou zone explicitement déclaré ou dessiné par
  l'utilisateur ; ce n'est pas une observation GPS ;
- `reference` = géométrie connue d'une emprise identifiable, notamment un parc,
  jardin, campus, place ou autre espace clos lorsqu'une emprise fiable existe ;
  elle reste un repère contextuel et ne constitue pas une couverture nettoyée ;
- `routed` = parcours reconstruit sur le réseau piéton par un fournisseur
  réseau identifié (`osrm` ou `fossgis-osrm`) et marqué non estimé ; c'est une
  hypothèse géographique, jamais un trajet réellement observé. Une ligne
  persistée comme `routed` sans cette preuve n'est pas une géométrie publique
  exploitable ;
- `estimated_route` = reconstruction plus incertaine ou fallback géodésique ;
  elle reste explicitement hypothétique ;
- `fallback_point` = localisation seule, utilisée lorsqu'aucune représentation
  plus informative n'est exploitable.

`loop` et `point_to_point` décrivent exclusivement une topologie. Ils ne
constituent jamais une preuve de trajet réel. Un trait plein public peut donc
être une observation ou une déclaration manuelle ; un trait pointillé signale
un parcours prévu ou un contexte indicatif, pas un niveau de pollution.

La carte publique expose les libellés de provenance suivants :

| Provenance | Libellé public | Lecture |
| --- | --- | --- |
| `gps_tracking` | `Trace GPS enregistrée` | trajectoire observée issue des points GPS persistés |
| `gpx_import` | `Trace GPX fournie` | trajectoire observée fournie puis validée |
| source observée inconnue | `Couverture observée` | trace conservée sans inventer une provenance GPS ou GPX |
| plusieurs observations | `Couverture observée multi-traces` | traces conservées séparément, sans concaténation |
| `manual` | `Parcours déclaré` ou `Zone d’action` | géométrie déclarée par l’utilisateur |
| `routed` / `estimated_route` | `Itinéraire prévu sur le réseau` ou `Itinéraire prévu estimé` | hypothèse de planification, jamais observation ; un `routed` sans mode/provider réseau démontré devient un point |
| `reference` officiel vérifié / `reference` approximatif / `estimated_area` | `Zone d'intervention estimée` / `Repère géographique indicatif` / `Zone indicative` | l'emprise officielle est un polygone rempli attribué, jamais une couverture terrain ; les références approximatives restent contextuelles ou ponctuelles |
| fallback direct après action | `Parcours non documenté` | point de localisation, sans faux trajet public |
| `fallback_point` | `Localisation seule` | aucune géométrie exploitable |

Une couverture observée disponible est prioritaire sur tout parcours déclaré,
référencé ou prévu dans la carte, le tableau, la sélection, les popups,
tooltips, le journal et l’export GeoJSON. L’itinéraire opérationnel prévu n’est
pas superposé par défaut à une trace observée. Une référence historique peut
rester persistée pour compatibilité et audit, mais elle n’est pas publiée comme
un faux parcours nettoyé.

Pour une action terminée sans couverture GPS/GPX et sans preuve réseau cohérente
avec la géométrie persistée, la carte, les popups, les tooltips et l'export
GeoJSON affichent uniquement le point de localisation avec la provenance
`Localisation seule · itinéraire non démontré`. La ligne historique reste
conservée pour l'audit ; elle n'est ni effacée ni présentée comme un trajet
réseau. Une reconstruction FOSSGIS/OSRM candidate est un itinéraire
géographique proposé, jamais une observation de nettoyage.

La hiérarchie de résolution canonique cible est :

1. couverture observée `gps_tracking` / `gpx_import` ;
2. `manual` ;
3. `routed` ;
4. `estimated_route` ;
5. `fallback_point`.

Une référence approximative et `estimated_area` ne sont pas des sorties de
couverture publique : ils peuvent fournir un contexte ou une origine de
reconstruction et restent ponctuels lorsque la provenance n'est pas vérifiée.
L'exception bornée est l'emprise officielle d'un parc dont la provenance,
l'attribution et la licence sont vérifiées : elle peut être publiée comme
polygone contextuel rempli `Zone d'intervention estimée`, sans jamais être
présentée comme le tracé observé, la surface nettoyée ou une distance réelle
de l'action.

Dans ce contrat `CURRENT`, `gps_tracking` et `gpx_import` sont les observations réelles
prioritaires. Une action ne remplace jamais une observation valide par une
reconstruction ultérieure. Chaque observation acceptée est conservée dans
`action_geometry_contributions` avec son contributeur Clerk, sa source, sa
géométrie, sa distance individuelle, son empreinte technique et son état
exploitable/refusé. La relation `missions.action_id` est optionnelle : une
mission sans action reste autonome, tandis que les missions liées restent
privées et ne fournissent à la carte publique que leur projection géométrique.
Un contributeur est éligible s'il est créateur persistant, organisateur
canonique, participant confirmé ou inscrit confirmé ; la trace GPX prouve sa fourniture, pas qu'il a
physiquement tenu le GPS.

Le cycle de vie cible d'une action peut donc être :

```text
géométrie hypothétique initiale
→ première observation terrain acceptée
→ géométrie observée simple
→ nouvelles observations indépendantes
→ couverture observée multi-traces
```

Dans ce contrat `CURRENT`, une trace terrain GPX explicitement déclarée est promue
comme `gpx_import` sans routage ni snapping réseau ; une mission liée éligible est promue comme `gps_tracking`
depuis ses `gps_points` validés et sa distance serveur. Une trace GPX peut
contenir plusieurs fichiers ou segments : chaque ligne conserve son identité,
sa distance, ses points et sa topologie sans concaténation. Les fichiers valides
restent disponibles lorsqu'un autre fichier est refusé ; les plafonds courants
sont de 5 Mo et 400 points validés par fichier. Une promotion conserve
`routeTargetDistanceKm` comme cible historique distincte de
`routeObservedDistanceKm`. Avec plusieurs observations, la projection utilise
une `MultiLineString` de couverture prioritaire : les traces ne sont jamais concaténées,
les recouvrements ne sont pas dédoublonnés scientifiquement et aucune distance
collective n'est annoncée. Les distances individuelles restent visibles quand
elles sont utiles. Pour un parc ou une zone close, une couverture observée
remplace visuellement le repère contextuel ; le polygone historique reste
persisté et auditable sans être publié comme preuve terrain. Une observation
ajoutée est append-only et idempotente.

Pour une action historique sans trace terrain, une reconstruction multi-groupes
reste explicitement hypothétique, même lorsque chaque ligne a été calculée par
FOSSGIS/OSRM. Le contrat conserve séparément la durée complète de l'action, la
distance cible de chaque groupe à `1 km/h` (`route-distance-v3`), les longueurs simulées retournées
par le routage et leur somme. Cette somme ne représente ni la longueur unique
du réseau couvert, qui reste inconnue sans déduplication défendable, ni une
distance observée. Une distance réellement parcourue n'est renseignée qu'avec
une preuve GPS/GPX admissible. La projection publique conserve donc la
provenance `estimated_route`, les pointillés et la priorité des traces terrain.

### Remédiation des géométries historiques

La convergence des anciennes lignes vers cette grammaire est une remédiation
auditable, pas une nouvelle résolution cartographique. Le script
`apps/web/scripts/backfill-derived-geometry.mjs` fonctionne en dry-run par
défaut et classe chaque ligne `PRESERVE`, `SAFE_UPDATE`, `AMBIGUOUS` ou
`INVALID`. `--apply` n'applique que les corrections `SAFE_UPDATE` ; une ligne
`AMBIGUOUS` reste inchangée.

Les polylignes historiques synthétiques identifiées par un état
`approved/post_action_complete`, une source `routed`, trois points et l'absence
de preuve GPS/GPX font l'objet d'un audit séparé, strictement en lecture seule,
via `apps/web/scripts/audit-historical-route-remediation.mjs`. Le rapport
conserve l'identifiant, le libellé, le point de localisation, la géométrie
originale, les extrémités historiques, la géométrie FOSSGIS candidate, le
fournisseur, le mode, la longueur, les écarts d'extrémité et les motifs de
rejet. Le script ne possède volontairement pas de chemin `--apply` : une
remédiation future devra être validée explicitement et rester idempotente,
auditable et additive, sans réécrire une observation GPS/GPX.

Pour le recalcul historique multi-groupes, le même audit lit uniquement les
cinq actions ciblées et vérifie leurs effectifs et durées actuels avant tout
routage. Il répartit les bénévoles avec la politique déterministe existante,
réutilise les deux extrémités démontrées et ignore l'ancien point intermédiaire
synthétique. Chaque groupe reçoit la durée complète de l'action et une cible
`1 km/h`; le rapport expose séparément les longueurs simulées, leur somme, les
écarts aux cibles, les recouvrements de corridors et les écarts d'extrémité.
Pour les cinq actions du dry-run du 15/11/2026, FOSSGIS a fourni 11 candidats
réseau (88 requêtes de dry-run ; la persistance transactionnelle est décrite
ci-dessous) :

| Action | Cible | Candidats | Distance simulée totale | Recouvrement maximal | Statut |
| --- | ---: | ---: | ---: | ---: | --- |
| `da367653-530f-4554-9e9b-164519336f52` | 1 km | 2 | 1,415 km | 0 % | `APPLIED_V3` |
| `b1f71234-21e2-4954-8526-f45f238249ae` | 1,5 km | 2 | 3,195 km | 17,9 % | `APPLIED_V3` |
| `f92499c2-aa14-4a51-8b56-c835a7d436f6` | 1 km | 2 | 2,769 km | 0 % | `APPLIED_V3` |
| `e168fb7a-034c-4b22-9b5f-b138188bf1e2` | 1,5 km | 3 | 3,646 km | 62,4 % | `APPLIED_V3` |
| `15ee0be8-3747-48c8-9de0-c12b40e79eb9` | 1,5 km | 2 | 1,284 km | 32,4 % | `APPLIED_V3` |

Le seuil de rejet de `75 %` n'a été franchi par aucun couple. Ces nombres sont
des résultats de réseau hypothétiques, non des distances parcourues :
`uniqueNetworkDistanceKm` et `observedDistanceKm` restent `NULL`. Après
relecture read-only des cinq lignes, du contrat de projection et du préflight
Supabase (`ALIGNED`, 472 migrations locales et distantes, aucune en attente),
les 11 groupes ont été persistés le 15/11/2026 dans
`preparation_data.simulatedRouteCoverage` avec `simulated-routes-v3`,
`speedKmPerHour = 1` et la provenance `estimated_route / estimated /
hypothetical`. L'opération était une transaction bornée aux cinq IDs, avec
verrouillage `FOR UPDATE`, sauvegarde temporaire et validation des états,
effectifs, durées et absence de preuve GPS/GPX ; toute couverture existante
différente provoquait l'annulation. Le hash pré-écriture de la sauvegarde
transactionnelle était `9f48132ae055228d2217e346d5f3f317`. Le rapport JSON et
le GeoJSON reproductibles sont produits par le script dans
`apps/web/artifacts/historical-route-remediation-v3/`.
La longueur réseau dédoublonnée et la distance observée restent nulles tant
qu'une preuve de déduplication ou une observation GPS/GPX n'existe pas. La
sortie `mapPreview` et la projection publique SQL sont une `FeatureCollection`
de lignes pointillées portant `estimated_route`, `estimated` et `hypothetical` ;
même après persistance, un résultat réseau FOSSGIS valide ne peut être promu en
trace ou en distance de collecte. La vérification post-écriture a confirmé pour
les cinq actions la version v3, la vitesse 1, les groupes attendus et
`uniqueNetworkDistanceKm = NULL` / `observedDistanceKm = NULL`.

La confiance (`geometry_confidence`) n'est jamais une preuve d'origine. Une
reclassification exige une évidence persistée et déterministe : source forte
déjà déclarée, marqueur de dessin, metadata GPX, géométrie de route persistée
avec son mode/provider correspondant, ou reproduction exacte d'une ellipse
legacy par l'algorithme historique. Les sources valides `gps_tracking`,
`gpx_import` et `manual` prévues par cette cible priment toujours. Le resolver de reconstruction
actuel n'est jamais rejoué pour réécrire l'histoire ; un polygone utilisateur
ou de référence n'est jamais transformé automatiquement en point.

Les routes historiques sont distinguées, lorsque les données le permettent,
entre réseau (`routed`), fallback géodésique ou reconstruction synthétique
dégradée (`estimated_route`). Sans preuve suffisante, la provenance reste
inconnue. Les ellipses synthétiques démontrées convergent vers
`estimated_area`, qui reste une compatibilité historique et non une sortie
normale du resolver. Les signalements `trash_spotter_spots` sont audités
séparément et restent ponctuels ; l'archive `spots` n'est pas une cible de ce
backfill.

Dans le runtime `CURRENT`, après les géométries réellement fournies (`gps_tracking`,
`gpx_import` et `manual`), le moteur de reconstruction peut utiliser la première
coordonnée d'une référence pertinente comme origine technique, puis suit le
réseau piéton ou une reconstruction hypothétique. La référence elle-même n'est
jamais renvoyée comme géométrie publique. Une adresse seule
ne prouve pas l'emprise d'une zone : le resolver générique ne fabrique plus
d'ellipse 85×55 m ou 110×72 m. `estimated_area` est conservé uniquement pour
la lecture compatible de géométries déjà persistées ; il ne constitue plus une
sortie normale de reconstruction.

Pour une action sans géométrie fournie, le serveur conserve une topologie
canonique explicite : `loop` ou `point_to_point`. En mode `loop`, le départ est
obligatoire, le mi-parcours est optionnel et le dernier point revient
explicitement au départ. Avec un mi-parcours déclaré, le moteur route
`départ → mi-parcours → départ`. Sans mi-parcours, il génère plusieurs
hypothèses bornées et déterministes autour du départ, les route sur le réseau
piéton, puis retient la géométrie réseau valide la plus proche de la cible,
avec des critères secondaires de cohérence, de continuité des segments nommés
et de stabilité du résultat. La forme de l'hypothèse n'est jamais le tracé
final par elle-même.

En mode `point_to_point`, le départ et l'arrivée sont obligatoires, le
mi-parcours reste optionnel et aucun retour automatique n'est ajouté. Le réseau
piéton est prioritaire. Si la distance minimale nécessaire entre les extrémités
est supérieure à la cible, la géographie réelle prime ; le moteur ne fabrique
pas un trajet artificiellement plus court. Les anciens payloads sont
centralisés par compatibilité : arrivée présente sans topologie →
`point_to_point`, arrivée absente → `loop`. Une arrivée manquante ou non
résolue est une erreur explicite.

La distance cible est éditable dans `/actions/new`. La politique métier des
actions est versionnée `route-distance-v3` et applique `1 km par heure d'action`
uniquement à la progression hypothétique d'une boucle sans trace réelle. La
règle est donc : `routeTargetDistanceKm = durée × 1 km/h`. Cette policy ne
gouverne pas le planner piéton : ses estimations de déplacement et ses
fallbacks conservent `3 km/h` dans leur owner dédié.

Une cible automatique est persistée avec `routeTargetDistanceSource =
"derived"` et cette version de politique ; une modification explicite devient
`"manual"` et sa valeur n'est jamais recalculée par une nouvelle politique.
Une action historique qui porte déjà une version de policy conserve sa cible et
sa version lors d'une lecture ou d'un patch partiel ; seul un changement
explicite de durée produit une nouvelle cible selon la policy d'action courante.
Cette valeur est une contrainte de reconstruction, pas la preuve de la
distance parcourue. Il faut distinguer strictement :

Les simulations publiques `simulated-routes-v1` et `simulated-routes-v2` restent
compatibles à `3 km/h`. La nouvelle version `simulated-routes-v3` porte la
policy d'action à `1 km/h`, avec `uniqueNetworkDistanceKm` et
`observedDistanceKm` explicitement nuls ; la longueur retournée par FOSSGIS
reste une longueur réseau hypothétique par groupe, jamais la cible ni une
observation.

### Emprises et données géographiques — CURRENT

Les coordonnées des points sont validées dans les plages mondiales latitude
`[-90, 90]` et longitude `[-180, 180]`. Les fenêtres de carte et les géométries
qui traversent l'antiméridien conservent une emprise circulaire courte ; leur
lecture est découpée en deux requêtes bornées sur les deux côtés de la limite.
Cela garantit le traitement géométrique de ces coordonnées, pas la présence de
données, de fonds de carte ni de fournisseurs partout dans le monde.

La carte publique affiche les enregistrements publiés qui existent dans la
projection et le périmètre de la requête. La recherche d'adresse française via
api-adresse.data.gouv.fr et les réponses Geoplateforme filtrées sur l'emprise
de la France restent des capacités françaises. Les suggestions Photon de
préférence de territoire sont filtrées par le code pays attendu ; une absence
de résultat conforme ne reçoit pas de centre français de remplacement.
Les données d'infrastructure Paris/France et les réseaux piétons importés
restent limités à leurs instantanés et zones documentés dans le contrat de
gouvernance des données. Une absence de données ou de route est indisponible ;
elle ne devient ni une corbeille, ni une pollution, ni un trajet réel supposé.

Les prévisions météo proviennent du fournisseur et de la position demandée ;
la sélection d'une langue, d'un fuseau ou d'un pays ne constitue pas une preuve
de couverture. Une réponse manquante ou en erreur demeure indisponible. Les
références de pollution visibles dans le runtime courant restent celles
effectivement servies par les références globales et départementales ; aucun
changement vers une référence régionale n'est déduit de cette fiche.

Pour la remédiation des cinq actions historiques départ-arrivée, le dry-run
relit les lignes et leurs extrémités persistées, exclut toute action possédant
une preuve GPS/GPX observée, puis demande d'abord le plus court chemin piéton
FOSSGIS. Des alternatives réseau distinctes ne sont essayées que pour les
sous-groupes dont le chemin précédent est trop proche. La cible `durée × 1
km/h` est rapportée comme cible de policy et ne déforme pas les waypoints ni
la longueur réseau retournée. Les recouvrements sont calculés sur les portions
réellement colinéaires et proches des segments, pondérées par leur longueur,
et non sur les seuls milieux ou le nombre de sommets ; les croisements
ponctuels valent zéro et le ratio est borné entre 0 et 1. Le seuil de rejet
reste de 75 %.

- `routeObservedDistanceKm` = distance mesurée depuis un GPX ;
- `routeNetworkDistanceKm` = distance retournée par le routage ou son mode de
  provenance ;
- `routeTargetDistanceKm` = cible métier de planification ;
- distance à vol d'oiseau = distance géodésique de dernier recours, jamais une
  distance réseau ou observée.

Les anciennes actions sans provenance canonique restent `unknown` dans le
diagnostic de qualité, sans inférence depuis la seule confiance et sans
mutation silencieuse de leur ligne. Les snapshots et les rebuilds recalculent
uniquement la cible effective et sa présentation dérivée, jamais la géométrie
persistée. Un fallback géodésique conserve
`estimated_route`, `routeGeometryMode = "fallback"` et le provider `none` (ou
le contrat équivalent existant).

Le provider FOSSGIS/OSRM expose un profil piéton, des segments et, lorsqu'ils
sont disponibles, des noms d'étapes. Le moteur peut utiliser la continuité,
la longueur des segments nommés, le nombre limité de changements de direction
et la cohérence générale comme proxys de lisibilité. Il ne transforme pas ces
proxys en classification OSM `primary`, `secondary` ou autre catégorie de voie
que le provider ne fournit pas. Aucun appel de routage n'est effectué depuis le
navigateur.

### Zones

- polygone rempli avec bord plein : zone d'action déclarée ;
- repère de référence : contour contextuel pointillé, libellé explicite
  `Repère géographique indicatif`, jamais couverture nettoyée ;
- zone indicative historique : contour pointillé plus transparent et libellé
  explicite `Zone indicative`.

### Distances

La cible de planification, la longueur du réseau et les observations restent
séparées dans tous les consommateurs : `routeTargetDistanceKm` est une cible,
`routeNetworkDistanceKm` une longueur planifiée fournie par le routeur et
`routeObservedDistanceKm` une mesure terrain. Pour plusieurs traces, la
couverture porte les distances individuelles ; aucune distance cumulée ou
déduite de la surface n'est annoncée.

Un polygone estimé ne doit pas devenir pointillé.

### Localisation seule

Lorsqu'aucune géométrie exploitable n'existe, la carte affiche un point de localisation.

Dans le formulaire canonique, la source cartographique est choisie explicitement
entre `automatic`, `generator`, `manual`, `gpx_import` et `location_only`.
Ce choix est une couche d'orchestration au-dessus des moteurs existants : il
explique la conséquence affichée et se conserve dans le brouillon et la
préparation. Une observation GPS ou GPX déjà acceptée reste prioritaire et le
choix d'un autre mode ne l'efface ni ne la transforme en parcours prévu.
Sur mobile, la carte reste consultable et cadre le point ou l'ensemble des
traces ; le dessin manuel reste disponible sur ordinateur uniquement.

### Épaisseur, zoom et sélection

La couleur des tracés encode exclusivement la pollution : un score absent reste
gris et le vert est réservé aux lieux explicitement propres (`clean_place`). La
provenance reste dans les données, les libellés et la légende ; le pointillé est
le seul signal visuel qui distingue un parcours prévu, reconstruit ou
hypothétique d'une trace observée ou d'un parcours déclaré. L'opacité n'ajoute
aucune sémantique métier de provenance : elle conserve uniquement les besoins
techniques de remplissage, de contraste et de sélection.

L'épaisseur du tracé encode le nombre total réel de participants par paliers
lisibles. Elle utilise la composition finale normalisée puis, pour les données
historiques compatibles, le total `volunteers_count`; les unités opérationnelles
pondérées et les valeurs attendues ne sont jamais utilisées. Une valeur absente
reste inconnue et reçoit le tracé fin par défaut, sans conversion silencieuse
en zéro.

Le resolver central de rendu applique un facteur déterministe, borné et continu
au zoom Leaflet. Il réduit les traits à fort zoom pour éviter la surcharge,
préserve les écarts entre paliers au dézoom et s'applique de manière identique
à la carte complète, à l'aperçu de l'accueil, aux `MultiLineString` et aux
`OperationalRouteLayers`. La sélection ajoute un halo distinct du poids métier
et ne modifie jamais le nombre de participants représenté.

## 11. Contrat d'affichage du score et méthodes

La lecture par défaut est **Score de pollution le jour de l'action**. Elle
représente le score historique calculé depuis les collectes admissibles de
cette action. Une mesure post-action réelle, lorsqu'elle existe, reste une
observation distincte et ne réécrit pas ce score historique.

Le contrôle exclusif **Coloration par score** propose quatre méthodes :

| Méthode | Calcul d'affichage | Temporalité |
| --- | --- | --- |
| Maximum (défaut) | maximum des composantes historiques disponibles | historique, ou projection volontaire avec référence globale |
| Moyenne | moyenne arithmétique des composantes Déchets et Mégots, seulement si les deux sont disponibles | historique |
| Mégots | composante historique Mégots | historique |
| Déchets | composante historique Déchets | historique |

Une composante absente reste indisponible; elle n'est jamais convertie en
zéro. La projection est proposée par une case **Score projeté aujourd'hui**,
décochée par défaut. Elle est applicable seulement pour Maximum avec la
référence globale. Changer de méthode ou choisir la référence départementale
rend la case inapplicable et conserve son choix jusqu'au retour au contexte
compatible. Les méthodes et références supplémentaires restent historiques.

La projection conserve le modèle canonique :

```text
T80(S) = 28 + 152 × (1 − S / 100)² jours
P(t) = S_post + (S − S_post) × (1 − exp(−ln(5) × t / T80(S)))
```

`S_post = 0` est l'hypothèse de base du modèle lorsqu'aucune mesure réelle
post-action n'existe; cette valeur n'est jamais présentée comme une mesure. Par
exemple, avec `S = 80`, `T80 = 28 + 152 × 0,2² = 34,08 jours`. À `t = 30`
jours et `S_post = 0`, `P ≈ 80 × (1 − exp(−ln(5) × 30 / 34,08)) ≈ 60,6 %`.
Le score historique reste `80 %`.

En mode projeté, une observation quantitative admissible plus récente remplace
la projection. Le rendu reprend son statut, sa date et sa provenance; il ne la
présente pas comme une projection. Cette priorité ne change ni les mesures
persistées, ni les scores historiques, ni les références ou calibrations.

## 12. Lecture recommandée dans les tooltips et popups

Une action doit distinguer explicitement les informations historiques et projetées.

Exemple :

> - Pollution constatée avant l'action : 82 %
> - Temps depuis la dernière action : 31 jours
> - Pollution projetée : 63 %
> Estimation modélisée, pas une mesure en temps réel.

Le score projeté ne doit jamais être présenté comme une observation actuelle.

## 13. Limites du modèle

La projection actuelle ne connaît pas nécessairement :

- fréquentation réelle du lieu ;
- météo ;
- événements ponctuels ;
- saisonnalité ;
- travaux ou changements d'aménagement ;
- nouvelles politiques de propreté ;
- nouveaux signalements non encore rapprochés de l'action ;
- fréquence réelle de re-pollution propre à chaque lieu.

Elle doit donc être comprise comme une aide à la priorisation et à la revisite, pas comme une mesure scientifique de la pollution actuelle.

Trash Spotter reste la source opérationnelle des signalements de pollution actuellement observée.

## 14. Évaluation du modèle

Le dataset réel actuel contient 5 actions réparties sur 5 lieux différents. Il n'existe donc pas encore de répétition temporelle suffisante pour mesurer sérieusement une erreur globale, valider empiriquement la projection ou recalibrer ses constantes.

CleanMyMap prépare un protocole prospectif, sans fuite temporelle :

`projection figée juste avant la nouvelle observation → nouvelle observation quantitative → erreur → agrégation statistique → recalibration future`

Pour une nouvelle observation quantitative exploitable, la capacité domaine `evaluateRepollutionPredictionBeforeObservation` :

1. conserve uniquement les observations strictement antérieures à son timestamp ;
2. rapproche le lieu avec les règles spatiales centralisées de la calibration locale ;
3. choisit le dernier état antérieur exploitable ;
4. applique une calibration locale seulement si elle pouvait déjà être construite à partir de cet historique antérieur complet ;
5. calcule la projection au timestamp cible, puis la compare au score réellement observé.

Les métriques élémentaires conservées sont :

- `signedError = observedScore - projectedScore` ;
- `absoluteError = abs(signedError)` ;
- `squaredError = signedError²`.

Un pourcentage d'erreur n'est pas utilisé comme métrique principale, car il devient instable lorsque le score observé est proche de zéro. Lorsque des évaluations existent, une fonction descriptive peut calculer `sampleCount`, MAE, RMSE et le biais signé. Avec zéro évaluation, le résultat reste explicitement `insufficient_data`.

Une observation non quantifiée, un Trash Spotter actuel, un lieu non rapprochable ou un historique insuffisant produit un résultat `not_evaluable` explicite. Une catégorie de déchet ou le seul type `spot` ne peut jamais être transformé en score arbitraire.

Le ledger append-only conserve la version du modèle et le snapshot des paramètres nécessaires à la reproductibilité. L'idempotence est définie par l'observation évaluée et la version du modèle. La clé `derivedPlaceKey`, lorsqu'elle est conservée, reste un snapshot diagnostique et ne devient pas une identité métier durable.

Aucune recalibration automatique ni optimisation des constantes globales n'est active. Les métriques produisent de l'évidence pour une décision future ; elles ne modifient jamais `T80(S)`, ses constantes ou la calibration locale existante.

## 14. Transparence et versionnement

Toute modification durable de la méthodologie doit mettre à jour ensemble :

1. le code de calcul ;
2. les tests ;
3. la légende de la carte ;
4. la fiche canonique de `/actions/map` et le lien depuis `/methodologie` lorsque la page expose cette référence ;
5. ce document.

Les constantes de projection doivent être centralisées dans le code afin d'éviter toute divergence entre runtime, tests et documentation.

## 15. Sources internes

Sources de vérité techniques principales :

- `apps/web/src/lib/actions/pollution/pollution-score.ts` ;
- `apps/web/src/lib/actions/pollution/revisit-priority.ts` — projection, constantes et hook de calibration ;
- `apps/web/src/lib/actions/pollution/local-repollution-calibration.ts` — façade publique de compatibilité ; `local-repollution-matching.ts`, `local-repollution-history.ts`, `local-repollution-calibration-core.ts` et `local-repollution-projection.ts` portent respectivement le rapprochement, l'historique, la calibration et la projection ;
- `apps/web/src/lib/actions/pollution/current-place-state.ts` — état courant déterministe par lieu, priorité observation/projection/historique et seam Trash Spotter quantifié ;
- `apps/web/src/lib/actions/pollution/repollution-prediction-evaluation.ts` — évaluation prospective sans fuite temporelle et agrégat descriptif ;
- `apps/web/src/lib/actions/pollution/repollution-prediction-evaluation-store.ts` — écriture serveur idempotente du ledger append-only ;
- `apps/web/src/lib/actions/contracts/contract-model.ts` et `apps/web/src/lib/actions/contracts/contract-mappers.ts` — champs post-action et futur score Trash Spotter optionnels ;
- `apps/web/src/components/actions/map-marker-categories.ts` ;
- `apps/web/src/components/actions/map/layers/actions-map-geometry.utils.ts` ;
- `apps/web/src/components/actions/map/layers/map-layers.tsx` ;
- `apps/web/src/components/actions/map/layers/map-geometry-legend.tsx` ;
- `apps/web/src/components/sections/rubriques/methodologie-page-client.tsx`.

Voir également :

- `documentation/product/SCIENTIFIC_PROTOCOL.md` ;
- `documentation/architecture/data-governance.md` lorsque le contrat de données concerné y est documenté.

## Effectif présent et collecte réellement effectuée — CURRENT

Le bilan final conserve `volunteers_count` comme effectif total physiquement
présent, avec la composition par âge lorsqu'elle est connue. Le champ distinct
`collectors_count` décrit les personnes ayant effectivement ramassé ; `NULL`
signifie que ce décompte n'a pas été renseigné. Pour une nouvelle saisie, le
total des présents propose le même nombre de ramasseurs à titre d'hypothèse
visible et le suit jusqu'à une modification manuelle. Une valeur explicitement
saisie, y compris zéro, est conservée indépendamment des changements du total ;
le défaut peut être rétabli explicitement. Le contrat canonique conserve une
provenance distincte pour le défaut proposé, la valeur confirmée et
l'acceptation d'un défaut historique. Une action historique sans provenance
reste inconnue à sa réouverture : ni le décompte historique ni un `NULL` ne sont
remplacés à l'ouverture. Le formulaire peut laisser le décompte inconnu, sinon
il doit être entier, compris entre zéro et le total présent.

Le bilan saisit l'effectif présent `N` (entier de 1 à 500), puis les catégories
connues `E` (enfants) et `R` (retraités), chacune facultative et sans conversion
de champ vide en zéro. `E + R > N` est refusé. Les adultes `A = N - E - R` ne
sont calculés que lorsque `E` et `R` sont tous deux connus ; une catégorie
partiellement connue reste enregistrée sans répartition complétée, contexte
scolaire inféré ni unités opérationnelles dérivées. Le mode préparation garde
son contrat distinct de composition prévisionnelle complète.

Pour les actions déclarées avec cette attribution, la répartition conservatrice
du reliquat d'impact collectif porte uniquement sur les comptes confirmés dont
le statut individuel est `collected`, lorsque leur identification est complète :
leur nombre doit correspondre au `collectors_count` connu et positif. Si le
décompte est inconnu, nul ou si les statuts `collected` sont partiels, aucune
quote-part n'est attribuée. `not_collected` et `unknown` ne reçoivent jamais de
part automatique ; une mesure individuelle exacte reste attachée à la personne
même si son statut de collecte est inconnu. Les contradictions entre une mesure
positive et `not_collected`, ou entre les collecteurs confirmés et le décompte
agrégé, sont refusées par la persistance transactionnelle. Les actions
historiques sans marqueur de version gardent leur projection antérieure. Ces
champs ne changent pas la confirmation de présence, les XP ou les rôles.
## Bilan environnemental des collectes déclarées

Le contrat de déclaration v1 fournit les masses du mode actif et deux orientations
indépendantes, déchets et mégots. Le bilan de saisie, le récapitulatif enregistré
et le détail cartographique utilisent la même projection. Un reliquat ou une
catégorie non caractérisée reste visible. Une orientation déclarée ou vérifiée
ne démontre pas l’incorporation effective.

Les bénéfices climatiques sont conditionnels et leur couverture massique est
affichée. Le bilan conserve séparément l’équivalence pédagogique de risque
hydrique, les économies de voirie selon le contrat existant et le débit indicatif
par collecteur-heure. Ce dernier suppose une présence pendant toute la durée.
Les quotes-parts attribuées exigent une projection autorisée des participations
confirmées. Sans cette projection, leur nombre reste NA. Les données historiques
sans déclaration v1 conservent leur représentation historique.
Les quotes-parts effectives et leurs nombres proviennent du calcul des
attributions des participations confirmées. La vue de révision les demande
via la file de participation existante après contrôle des droits du réviseur.
Pour ce bilan, même une Action historique sans version exige un décompte de
collecteurs confirmé par l'utilisateur et autant de statuts individuels
`collected` parmi les présences confirmées avant toute quote-part automatique.
Un décompte prérempli ou historique accepté reste insuffisant pour cette
projection. Les mesures individuelles justifiées restent disponibles lorsque
l'identification est partielle. Les lectures historiques ordinaires conservent
leur contrat antérieur.
Une lecture incomplète ou indisponible laisse ces valeurs à NA. La vue publique
du bilan conserve les quantités indicatives lorsque les attributions ne sont
pas accessibles. Aucune identité ni mesure individuelle brute ne figure dans
la projection agrégée de cette file.
