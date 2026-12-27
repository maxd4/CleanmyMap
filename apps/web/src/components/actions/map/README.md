# Carte des Actions

Cette arborescence porte la composition React de la carte Actions : filtres,
marqueurs, couches, popups, export et états d'affichage.

## Arborescence

```text
map/
├── popup/      popups d'action, corridors et scores de popup
├── filters/    filtres, modes et états d'affichage
├── controls/   contrôles cartographiques et scope de score
├── layers/     couches, clusters, géométrie et qualité cartographique
├── export/     export CSV, GeoJSON et contrôles d'export
├── selection/  panneau et carte de l'action sélectionnée
└── scores/     références de score et scope de pollution
```

Les tests restent auprès du module qu'ils couvrent. La racine ne contient pas
de barrel global : les consommateurs importent directement la famille
propriétaire.

## Frontière avec le domaine

```text
components/actions/map/
→ composition visuelle, interactions et états UI

lib/actions/ et lib/geo/
→ contrats, règles métier, géométrie et normalisation
```

Les composants consomment les contrats canoniques mais ne recréent ni la
taxonomie Actions, ni les règles de qualité, ni les calculs géographiques.
Les données observées, prédites, réseau et fallback doivent rester distinguées
dans l'affichage ; un état inconnu ne doit pas devenir une affirmation visuelle.

## Provenance géométrique publique

`getGeometryPresentation` est l'owner des libellés et de la réalité affichée :

- `Trace GPS enregistrée` et `Trace GPX fournie` désignent des observations
  terrain distinctes ; plusieurs traces deviennent `Couverture observée
  multi-traces` sans concaténation ;
- `Couverture observée` désigne une trace dont la source n'est pas connue ; le
  rendu et l'export ne lui attribuent ni GPS ni GPX par défaut ;
- `Parcours déclaré` / `Zone d’action` désignent une déclaration manuelle ;
- `Itinéraire prévu sur le réseau` et `Itinéraire prévu estimé` désignent une
  planification, jamais une observation ;
- `Repère géographique indicatif`, `Zone indicative` et `Localisation seule`
  restent respectivement contextuel, indicatif et ponctuel.

Les couches donnent priorité à une couverture observée et n'ajoutent pas la
route opérationnelle prévue par-dessus. Une emprise officielle de parc dont la
provenance Ville de Paris, la licence et l'attribution sont vérifiées est
rendue comme polygone plein avec le label `Zone d'intervention estimée` ; elle
reste un contexte hypothétique et ne devient jamais une surface nettoyée
observée. Les références approximatives restent contextuelles ou ponctuelles.
L'export GeoJSON reprend le label, la réalité, la variante, l'attribution de
l'emprise officielle et les MultiLineString observées ; les distances affichent
séparément cible, réseau, observation et distances individuelles de couverture.

Les propriétés effectives `geometry_kind`, `geometry_source`,
`geometry_reality` et `observed_trace_count` décrivent toujours la géométrie
présente dans `feature.geometry`. Une couverture observée collective expose ses
provenances dans `geometry_sources` ; `geometry_source` reste `null` lorsque
plusieurs sources sont mélangées ou lorsqu'aucune source unique n'est connue.
Les anciennes valeurs conservées pour compatibilité sont séparées dans
`historical_geometry_kind`, `historical_geometry_source` et
`historical_geometry_confidence`.
Si une couverture observée est partiellement invalide, elle est rejetée en
entier : aucune ligne, aucun compteur ou aucune source ne sont publiés comme
observés. Un point de repli conserve seulement la localisation effective ; la
provenance historique reste dans les propriétés `historical_geometry_*`.

Les deux chemins publics de chargement (API serveur et repli direct
`actions_map_feed`) utilisent la même allowlist de préparation cartographique.
Elle peut transmettre une reconstruction `simulatedRouteCoverage` bornée et une
`referenceAreaProvenance` officielle vérifiée, sans exposer la préparation
privée. Les coordonnées GeoJSON de la projection SQL sont reconverties dans
l'ordre Leaflet par le parseur public. Les métriques de reconstruction ne sont
émises que lorsque la reconstruction est la géométrie sélectionnée ; dès
qu'une couverture GPS/GPX est retenue, ses métriques observées priment et les
distances simulées restent secondaires dans l'historique.

Les helpers purs liés à un rendu peuvent rester dans ce dossier lorsqu'ils
appartiennent réellement à la carte. Un contrat réutilisable hors UI doit
rejoindre son module domaine propriétaire.

## Données historiques Plastic Origins — BLOCKED

Le calque **Plastic Origins | Observations historiques** est suspendu : son
bouton est désactivé, aucun fichier statique n'est chargé et l'ancien snapshot
public a été retiré. La fiche du jeu [Déchets en rivière en France](https://www.data.gouv.fr/datasets/dechets-en-riviere-en-france)
déclare ODbL alors que le PDF de documentation associé ([ressource officielle](https://static.data.gouv.fr/resources/dechets-en-riviere-en-france/20240604-131305/wiki-open-data-2.pdf))
déclare CC BY-NC 3.0 France. L'autorisation et la formulation d'attribution
applicables au CSV ne sont pas établies; ne pas réactiver avant clarification
par Plastic Origins / Surfrider Foundation Europe.

Le CSV 2022 examiné porte l'ID `51440a7a-2d67-428c-aebd-70089abbe1ca`. Son
checksum SHA-1 concorde avec data.gouv.fr (`e8b9e2e2de1cd470266386881db340f9e153d1fb`),
son schéma vérifié comporte 13 colonnes et 6 279 lignes, et les dates sources
vont du 5 janvier au 20 décembre 2022. La fiche globale décrit 2022 mais le
catalogue liste aussi des ressources distinctes titrées 2023, 2024 et 2025;
elles ne sont pas fusionnées dans le périmètre examiné. Le jeu et la ressource
2022 indiquent une dernière modification au 2 décembre 2025; aucune cadence
garantie de publication n'est établie.

Les coordonnées sont des latitude/longitude décimales sans CRS déclaré; aucune
reprojection ne doit être inférée. Si les droits sont clarifiés ultérieurement,
l'export devra garder l'année, les dates originales, l'ID de ressource, son
empreinte, les rangs de ligne, les inconnues et la déduplication exacte stable.
Les observations resteront distinctes des actions, spots actifs, ramassages,
scores et indicateurs CleanMyMap.
## Calque prédictif Paris 5e/6e

La carte complète propose aussi le calque facultatif **Heatmap prédictive Paris
5e/6e**, désactivé par défaut. Il lit le snapshot OSM local versionné du
pilote, affiche des tronçons colorés et cliquables ainsi que des micro-points
regroupés à faible zoom, puis distingue dans les popups les scores `Mixte`,
`Mégots` et `Déchets`, les facteurs, la provenance et le statut prédictif.
Le calcul IRIS reste invisible et aucune requête Overpass, Paris Data ou
planner n'est déclenchée par l'ouverture de la carte. Les observations et le
calque Plastic Origins restent indépendants ; `neutral` et `mild` ne sont pas
des modes UI publics.

L’attribution cartographique OpenStreetMap reste visible via le contrôle de
crédits Leaflet et renvoie à la page qui explique l’ODbL. Le snapshot du réseau
conserve les empreintes des XML importés. Celui du pilote 5e/6e date du
1er novembre 2026, mais ne conserve pas les empreintes de ses deux fichiers
bruts; il reste affichable comme snapshot historique et ne peut pas être
régénéré de façon fiable depuis ses seules URL de l’API d’édition. Ces URLs ne
sont pas une consigne de rafraîchissement. Les nouveaux snapshots du réseau
passent par le flux local Geofabrik décrit dans le
[contrat route](../../../lib/route/README.md#snapshots-osm-piétons). Le snapshot
de prédiction reste un prior cartographique, sans preuve de présence actuelle,
d’accessibilité ou de nettoyabilité; son renouvellement exige une source datée
empreintée et une projection validée par l’owner du pilote.

## Validation

Conserver les tests auprès de la capacité qu'ils vérifient. Pour un changement
local :

```text
npm run test -w apps/web -- src/components/actions/map
npm run typecheck -w apps/web
npm run lint -w apps/web
```
