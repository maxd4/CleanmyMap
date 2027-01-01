# Gouvernance des données et contrats

> **Type :** source `CURRENT` des sources de vérité, contrats métier et frontières de données.
> **Statut documentaire : `CURRENT`.**
> **Périmètre :** synthèse fonctionnelle et technique ; ce document n'est ni un export DDL ni un ERD SQL exhaustif.
> Les colonnes, contraintes et clés étrangères exactes restent gouvernées par les migrations et le code propriétaire.

## 1. Vue logique et flux

```mermaid
flowchart TB
  Web[Client web] --> API[API Next.js]
  API --> Guards[Clerk + AuthZ serveur + validation]
  Guards --> Contracts[Contrats métier TypeScript]
  Contracts --> DB[(Supabase PostgreSQL)]
  Contracts --> Files[Supabase Storage]
  Mobile[Expo mobile] --> Clerk[Clerk]
  Mobile --> DB
  Mobile --> Files
  DB --> RPC[RPC SQL / vues / agrégats]
  RPC --> API
  DB --> Snap[Snapshots publics dérivés]
  Snap --> API
  Offline[Python maintenance] -. exports explicitement autorisés .-> DB
```

Clerk est la source principale de l'identité. Supabase stocke les enregistrements métier, les profils projetés, les relations, les métadonnées et les objets nécessaires au produit. Le client mobile n'est pas une frontière de confiance privilégiée.

Pour les tables `actions`, `action_organizers` et `trash_spotter_spots`, la
RLS détermine les lignes visibles et les ACL de colonnes déterminent les
champs lisibles par `anon` et `authenticated`. Les clients directs reçoivent
uniquement les projections publiques nécessaires ; les notes et identifiants
internes restent dans les parcours serveur autorisés. Les signalements sont
public-read-only au niveau SQL pour les rôles navigateur. La projection
cartographique SQL reste `actions_map_feed` et n'accorde pas de lecture
générale des tables sources.

### Sources de vérité et choix du stockage

Les migrations versionnées sous `apps/web/supabase/migrations/` décrivent le
schéma attendu. La base Supabase distante est un état runtime distinct : la
présence d'une migration dans Git ne prouve pas son application. Les contrats
TypeScript, notamment `apps/web/src/lib/actions/data-contract.ts`, doivent
rester alignés sur le schéma et les règles métier ; une façade publique étroite
ne doit pas réexporter les types de sous-domaines par commodité.

Le stockage suit la durée de vie et la valeur de la donnée : le contenu durable
reste versionné dans Git, les préférences et brouillons non critiques peuvent
rester locaux, les données métier et les agrégats persistés appartiennent à
Supabase, et les fichiers réutilisables relèvent de Storage avec les seules
métadonnées nécessaires en base. La règle de décision détaillée pour conserver
localement, sauvegarder explicitement ou synchroniser immédiatement est
centralisée dans la [politique globale de persistance économe](../development/persistence-economy-policy.md).
Un cache, une ISR, un snapshot ou une projection publique est toujours
recalculable et ne devient pas une seconde source de vérité.

`public.public_surface_snapshots` est l'owner des snapshots publics dérivés.
Une génération plus ancienne ne remplace jamais une ligne plus récente ; une
écriture concurrente refusée est suivie d'une relecture persistée, jamais du
retour trompeur d'un résultat local non écrit. Les mocks de concurrence couvrent
l'ordre et le contrat applicatif, mais ne prouvent pas à eux seuls l'atomicité
PostgreSQL entre instances.

La projection publique des profils est limitée à `id`, `display_name`,
`handle` et `avatar_url` dans `public.public_profiles`. Les métadonnées de
profil, rôles, localisation, consentement leaderboard, referral et projection
Clerk restent owner-scoped ou côté serveur. Le consentement public du
leaderboard est `profiles.leaderboard_public_opt_in`, faux par défaut, et ne
peut être écrit par les rôles navigateur. Seule l'API serveur peut le modifier
après vérification de l'éligibilité canonique Clerk; la migration
`20261231000014_sec002_server_owned_leaderboard_consent.sql` révoque les valeurs
historiques dont l'âge et l'autorité parentale ne sont pas vérifiables. Les mutations de
préférences partent de Clerk par mise à jour ciblée ; elles préservent les
clés sans rapport et ne déclarent la synchronisation terminée qu'après la
projection Supabase relue.

`profiles.display_name_mode` contrôle le label projeté. Le mode `pseudo` doit
être rendu avec le handle CleanMyMap valide ou `Membre` même si
`profiles.display_name` contient un nom réel mis en cache par un ancien
traitement. Le mode `full_name` reste un choix enregistré distinct de
l'absence de préférence ; un nouveau compte sans préférence démarre en
`pseudo`. Aucune projection de présentation ne remplace l'identité Clerk ni
les clés d'ownership privées.

## 2. Familles de tables observées dans le code ou la documentation

| Famille | Tables / ressources identifiées | Responsabilité | Règle d'accès |
|---|---|---|---|
| Identité produit | `profiles` | Profil, identifiant Clerk, rôles et préférences | Profil ciblé et AuthZ explicite |
| Actions | `public.actions`, `action_organizers`, `action_registrations`, `action_participants`, `action_retrospectives`, `action_rides`, `action_ride_requests`, `action_field_role_assignments`, `action_role_attestations`, `forms` | Action, organisation, inscription, présence finale, retour déclaratif post-action, covoiturage privé par action, mission prévue et attestation historique ; les spécialisations gamification en sont une projection réconciliée | Ressource + owner/organisateur/participant + état ; le retour et le covoiturage restent server-only selon leur destinataire ; attestation server-only, XP uniquement via `progression_events` |
| Médias / entraînement | `training_examples`, Supabase Storage | Provenance média, pièces liées aux actions | Accès selon action et contrat Storage |
| Conversations d'action | `action_conversations`, `action_conversation_members`, `action_conversation_exclusions`, `action_share_contact_requests` | Échanges et audiences associées à l'action | Membres, exclusions, acteur et capacité |
| Observations carte | `public.trash_spotter_spots` | Signalement (`spot`) et lieu propre (`clean_place`) | Projection publique filtrée, mutation autorisée |
| Infrastructures logistiques externes | Snapshot Git `apps/web/data/geospatial/cleanwalk-logistics-paris.snapshot.json` | Lieux ADEME QFDMO et SINOE DMA visibles pendant la préparation des cleanwalks | Instantané versionné, hors tables/actions/observations et indicateurs d'impact |
| Géométrie contributive | `action_geometry_contributions` | Provenance d'une trace GPS/GPX et qualification géométrique | Frontière de validation et lecture bornée |
| GPS mobile | `missions`, `gps_points` | Missions terrain et points de localisation | Propriétaire Clerk, RLS, finalisation serveur |
| Progression | `progression_profiles`, `progression_events`, `user_badge_totals` | Progression persistée, journal et agrégats | Profil concerné / projection leaderboard autorisée |
| Communauté historique | `community_events`, `event_rsvps`, `app_notifications` | Événements historiques, RSVP, notifications et projections de compatibilité | `community_events` server-only en lecture directe ; projection HTTP publique bornée ; RSVP propriétaire ; mutations serveur/AuthZ |
| Apprentissage | `quiz_type_progress`, `quiz_srs`, `checklist_progress` | Progressions et checklists | Utilisateur et objet ciblés |
| Restitution | `public_surface_snapshots`, `report_generations`, `report_generation_pdf_artifacts`, `report_generation_pdf_shares`, `report_generation_publications`, Storage `reports` | Snapshots calculés, artefacts PDF historiques, liens expirables et publications communautaires révocables | Accès propriétaire aux mutations ; bibliothèque limitée aux projections publiées |

**Étiquettes legacy :** `user_points` et `points_ledger` relèvent des chemins `COMPATIBILITY / LEGACY`, non de nouveaux owners de progression. Cette liste est une **carte des domaines**, pas un inventaire intégral du schéma physique.

L'évaluation et les conditions d'intégration d'une nouvelle source web,
notamment avec api-anything, sont définies dans la méthode canonique
[Évaluer une source web et api-anything](../operations/data-import/web-source-evaluation.md).
Une lecture accessible techniquement n'établit ni le droit d'extraction ni
l'autorisation de réutiliser les données.

### Infrastructures logistiques ADEME/SINOE — préparation de cleanwalk

`apps/web/scripts/refresh-cleanwalk-logistics-snapshot.mjs` récupère hors
requête utilisateur les lignes candidates Paris depuis les API Data Fair
officielles des jeux [ADEME QFDMO](https://data.gouv.fr/datasets/acteurs-de-leconomie-circulaire-que-faire-de-mes-objets-et-dechets)
et [SINOE DMA](https://data.ademe.fr/datasets/sinoe-%28r%29-annuaire-des-decheteries-dma).
Le snapshot conserve les dates de récupération et versions source (`updatedAt`)
ainsi que les champs logistiques utiles. Les jeux nationaux couvrent la France;
le snapshot ne garde que les candidats à Paris. Le rafraîchissement est borné (10 000
lignes QFDMO, 1 000 SINOE, requêtes de 30 secondes) et remplace le fichier
atomiquement uniquement après validation des deux réponses. Un échec laisse le
snapshot précédent intact et renvoie un code d'échec. `npm run
data:cleanwalk-logistics:refresh -w apps/web` est une opération de maintenance,
jamais un travail déclenché par la consultation.

Les API ouvertes documentées sont les bases Data Fair
[`longue-vie-aux-objets-acteurs-de-leconomie-circulaire`](https://data.ademe.fr/data-fair/api/v1/datasets/longue-vie-aux-objets-acteurs-de-leconomie-circulaire/)
et [`sinoe-(r)-annuaire-des-decheteries-dma`](https://data.ademe.fr/data-fair/api/v1/datasets/sinoe-%28r%29-annuaire-des-decheteries-dma/).
Le contrat QFDMO garde l’identifiant, le nom, le type d’acteur, adresse,
coordonnées, services, catégories de tri et paternité. Le contrat SINOE garde
`C_SERVICE`, `ANNEE`, adresse, `GPS_LAT/LONG`, `GPS_PRECISION`,
`ORIGINE_DECHET_ACC` et `LST_TYPE_DECHET`. Les deux fiches publient une fréquence hebdomadaire, mais
QFDMO agrège plusieurs sources mises à jour selon leurs propres calendriers et
SINOE est alimenté notamment par une enquête Collecte bisannuelle. L’accès API
est public; aucune limite d’appels n’est publiée par la fiche du service,
d’où la pagination et les bornes locales du script.

Les fiches officielles indiquent une couverture source France entière. QFDMO
précise que son jeu ne recense pas tous les lieux de l'économie circulaire et
que certaines adresses peuvent être obsolètes; certaines sources ne publient
pas leurs données sous Licence Ouverte. SINOE décrit les déchèteries recensées
dans les enquêtes de collecte depuis 2009, pas un registre d'ouverture en
temps réel.

La requête textuelle `Paris` de Data Fair est une présélection : la couverture
locale est explicitement non exhaustive. Les lignes QFDMO sont ensuite limitées
aux codes commune/postal parisiens et aux points publics de tri/dépôt/déchèterie
ayant une géolocalisation et une paternité. Les adresses de prestation à
domicile sont exclues. `paternite` reste affichée par ligne QFDMO conformément
au schéma et à la Licence Ouverte 2.0; la source ADEME, la date de réutilisation
et le lien demandé par [les conditions officielles](https://quefairedemesdechets.ademe.fr/nos-outils/donnees-ouvertes/)
sont également affichés. L'ADEME demande d'indiquer la réutilisation via son
formulaire et de transmettre des statistiques d'usage/trafic deux fois par an
(fin avril et fin octobre) au contact ADEME indiqué dans ces conditions. Ces tâches sont
manuelles et ne sont pas exécutées par l'application ou par ce changement.
Pour SINOE, une ligne la plus récente par
service (`C_SERVICE`, année d'enquête maximale) est conservée seulement si la
précision GPS est déclarée suffisante. Les valeurs de `LST_TYPE_DECHET` et
`ORIGINE_DECHET_ACC` sont affichées comme codes source sans inventer de libellé.

La fréquence de publication hebdomadaire des métadonnées QFDMO/SINOE ne décrit
pas une vérification hebdomadaire sur place. SINOE provient d'une enquête
Collecte bisannuelle; son année est affichée et ne garantit pas qu'un lieu soit
encore ouvert. Le snapshot devient visiblement périmé 45 jours après sa capture.
Les horaires et la disponibilité ne sont pas déduits. La carte ne confirme
aucune acceptation actuelle, ouverture ou capacité de dépôt.

Ces lignes sont des infrastructures, jamais des observations de pollution,
actions, collectes réalisées, mesures ou preuves d'impact. Elles ne rejoignent
ni `public.actions`, ni `public.trash_spotter_spots`, ni les flux/KPI de la
carte d'impact.

### Sources Paris Data pour cleanwalks (CURRENT)

Le propriétaire de l'import hors requête est le pipeline existant
`apps/web/scripts/paris-micro-locations-import.mjs`; le profil dédié écrit
`apps/web/data/geospatial/cleanwalk-paris-data.snapshot.json` avec
`npm run data:cleanwalk-paris:refresh -w apps/web`. Le fichier garde, par jeu,
la licence renvoyée par le catalogue, sa date `modified`, son nombre de lignes,
sa provenance et la date de capture. L'API Explore v2.1 expose les métadonnées
au chemin `/api/explore/v2.1/catalog/datasets/{identifiant}` et les exports
JSON au chemin `/exports/json`; le profil n'interroge `/records` que pour
préparer puis borner la sélection DMR. Une erreur HTTP, un schéma incompatible,
un compte de fenêtre invalide ou un export dont le compte ne concorde pas fait
échouer la commande avant remplacement du snapshot. La carte ne déclenche aucun
appel à Paris Data à son ouverture. La carte de préparation affiche une alerte
si le snapshot a plus de 45 jours. Les plafonds d'export sont 10 000 lignes
pour DMR, 500 composteurs, 1 000 conteneurs textiles, 1 000 Trilib', 1 000
PAVDA et 2 000 colonnes à verre. Chaque export d'infrastructure doit aussi
correspondre au compteur du catalogue; un dépassement ou un écart arrête la
capture complète.

| Jeu retenu | Champs réellement consommés | Licence déclarée | Fréquence déclarée par la fiche Paris Data |
| --- | --- | --- | --- |
| [Dans Ma Rue - Anomalies signalées](https://opendata.paris.fr/explore/dataset/dans-ma-rue/) | `id_dmr`, `type`, `soustype`, `datedecl`, `geo_point_2d`, `adresse`, `arrondissement` | ODbL | Quotidienne; le jeu ne publie que l'année précédente et l'année en cours avec un décalage d'environ trois mois |
| [Composteurs](https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-composteurs/) | `nom`, `adr`, `operateur`, `geo_point_2d` | Licence Ouverte (Etalab) | Mensuelle |
| [Conteneurs textiles](https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-conteneur-textile/) | `adresse`, `type_emplacement`, `code_postal`, `geo_point_2d` | Licence Ouverte (Etalab) | Mensuelle dans DCAT du catalogue observé; la fréquence publiée, comme la date `modified`, est une métadonnée de source et ne garantit pas une vérification sur place |
| [Stations Trilib'](https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-stations-trilib/) | `identifiant`, `adr`, `arrdt`, `emplacement_statut`, `geo_point_2d` | Licence Ouverte (Etalab) | Quotidienne |
| [Abri-bacs alimentaires (PAVDA)](https://opendata.paris.fr/explore/dataset/dechets-menagers-pavda/) | `pavda_idt`, `adr`, `arrdt`, `pavda_etat`, `geo_point_2d` | Licence Ouverte (Etalab) | Quotidienne |
| [Colonnes à verre](https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-colonnes-a-verre/) | `id_emplacement`, `id_mobilier`, `type_mobilier`, `adr`, `arrdt`, `emplacement_statut`, `geo_point_2d` | Licence Ouverte (Etalab) | Quotidienne |

L'export JSON utilise `geo_point_2d` sous la forme `{lat, lon}` (la console
d'exploration peut aussi le représenter comme un couple); l'import normalise
explicitement en GeoJSON `[longitude, latitude]`. Les descriptions officielles
indiquent les flux de tri pour Trilib' (modules variables), les abri-bacs
alimentaires et les colonnes à verre; elles ne certifient pas l'état courant
ni l'acceptation ponctuelle d'un mobilier. Les composteurs et conteneurs
textiles n'affichent pas une liste par point inventée. Les statuts sont
présentés comme valeurs source, pas comme preuve d'ouverture ou de disponibilité.

`Dans Ma Rue` est projeté comme un **signalement daté** à part des lieux de
collecte et des actions CleanMyMap. L'import sélectionne seulement les sous-types
« Déchets et/ou salissures divers », « Mégots » et « Poubelle de rue sale ou
débordante », sur une fenêtre de 14 jours ancrée à la date d'observation la plus
récente présente dans les résultats. Un comptage préalable refuse plus de
10 000 lignes; le compte de l'export est ensuite comparé au compte préalable.
Le jeu est filtré par `type="Propreté"`; la liste publiée reste un échantillon
thématique borné et non un inventaire exhaustif. Chaque point affiche
`datedecl` et la fenêtre de capture. Le décalage de publication d'environ trois
mois est rappelé : un point ne prouve ni qu'un déchet est encore présent, ni
qu'il a été retiré. Ces points ne contribuent ni à un score, ni à une action,
ni à un indicateur d'impact.

Le [Plan de Voirie - Mobiliers urbains - Jardinières - Bancs - Corbeilles de
rue](https://opendata.paris.fr/explore/dataset/plan-de-voirie-mobiliers-urbains-jardinieres-bancs-corbeilles-de-rue/)
reste exclu de tout import de corbeilles. Recontrôle du catalogue API le
1er janvier 2027 : licence ODbL, fréquence DCAT mensuelle, `modified`
`2026-12-14T07:25:59Z`, 255 986 lignes et champs `objectid`, `num_pave`,
`igds_level`, `lib_level`, `lib_classe`, `geo_shape`, `geo_point_2d`. `lib_classe`
est nul sur les 255 986 lignes. `lib_level` ne porte que `BORNE` (240 lignes)
et `ENVIRONNEMENT` (255 746 lignes), avec `igds_level` respectivement 13 et
15 : aucun de ces codes ne prouve qu'un objet est une corbeille. Les agrégats
confirment 255 986 `objectid` présents mais 251 675 valeurs distinctes; le champ
seul n'est donc pas une clé unique. Les deux champs géométriques sont présents
sur toutes les lignes. Le catalogue déclare `geo_shape` de type `LineString`;
les réponses API observées portent des coordonnées longitude/latitude et un
`geo_point_2d`. La fiche décrit des transformations PVP depuis Lambert I-54
vers RGF93.CC49, Lambert 93 puis WKID 3857, et avertit que les données ne sont
pas topographiques et que la couverture n'est pas exhaustive. Ces géométries,
leur nom de jeu, les numéros de pavé et la proximité ne servent pas à inférer
une corbeille. ODbL et une fréquence mensuelle autorisent une réutilisation
selon leurs termes, mais ne résolvent pas l'identification métier. Aucun objet
n'est extrait ni présenté comme corbeille tant qu'une classe fiable n'est pas
publiée; ne pas prétendre à un inventaire complet.

Les métadonnées et champs sont vérifiés dans le catalogue et les fiches
officielles des jeux liés au tableau. L'attribution visible ouvre la fiche du
jeu et nomme Paris Data; toute réutilisation respecte la licence déclarée par
chaque jeu, sans supposer que les jeux partagent tous la même licence.

### Snapshots OpenStreetMap pour le réseau piéton et les cartes

Le réseau piéton importé et le pilote cartographique Paris 5e/6e sont des
instantanés versionnés, séparés des observations et actions CleanMyMap. Ils ne
déclenchent aucune requête fournisseur par affichage de carte ou requête du
planner. Le propriétaire d’import du réseau est
`apps/web/scripts/import-pedestrian-network.mjs`; le contrat du graphe et du
planner reste dans `apps/web/src/lib/route/`. Le pilote prédictif reste projeté
par `apps/web/src/lib/geo/paris-heatmap-pilot.ts`.

Les sources OSM sont soumises à l’ODbL 1.0, avec attribution
`© OpenStreetMap contributors`. Les cartes montrent le lien vers la page de
copyright OpenStreetMap; les bases ou extraits redistribués doivent respecter
les obligations ODbL applicables. Les obligations concernant œuvres produites,
bases dérivées et attribution sont décrites par la
[licence OpenStreetMap](https://www.openstreetmap.org/copyright) et la
[FAQ juridique OSMF](https://osmfoundation.org/wiki/Licence_and_Legal_FAQ).

Les manifests historiques du réseau et du pilote portent des URL de l’API
d’édition `api.openstreetmap.org/api/0.6/map`. La politique de cette API dit
qu’elle sert à éditer, pas aux usages de lecture seule ou projets; les usages
importants ou fréquents doivent passer par un service de téléchargement ou un
autre fournisseur. L’import du réseau conserve les empreintes des XML lus; le
manifest du pilote conserve seulement les deux URL et bboxes, sans checksum des
fichiers bruts. Ces références historiques ne sont pas réutilisées pour une
nouvelle collecte.

Le chemin de mise à jour retenu est un fichier PBF daté de la région
Île-de-France publié par le [service de téléchargement Geofabrik](https://download.geofabrik.de/europe/france/ile-de-france/),
suivi d’une extraction locale bornée avec Osmium puis de l’import hors requête.
Ne pas utiliser un lien `latest` mutable pour un snapshot attribué. Geofabrik
annonce des extraits OpenStreetMap publics normalement mis à jour
quotidiennement; son fichier Île-de-France observé le 25 décembre 2026 faisait
environ 326 Mo. La taille varie et le pipeline n’automatise pas le téléchargement.
La source archivée doit garder l’URL datée, la date de récupération, le SHA-256
du PBF, les bornes, le SHA-256 du XML local importé et un état de couverture
indiquant seulement l’union des bboxes déclarées avec complétude inconnue. La
documentation d’[Osmium extract](https://docs.osmcode.org/osmium/latest/osmium-extract.html)
précise que l’extraction bbox peut conserver des objets complets hors emprise;
le bbox documente la zone sélectionnée, pas la totalité effective des objets.

Le snapshot du réseau du 4 novembre 2026 et celui du pilote 5e/6e du
1er novembre 2026 sont conservés comme données historiques ODbL. Le pilote
cartographique n’a pas les empreintes des fichiers bruts de ses deux bboxes;
il ne peut pas être régénéré de façon fiable depuis ses seules URL. Son
rafraîchissement reste bloqué jusqu’à une source Geofabrik datée et empreintée,
traitée par l’owner de projection du pilote. Cela n’empêche pas l’usage de ces
instantanés déjà versionnés, dont les limites restent affichées et documentées.

Le statut de couverture ne promet pas que tous les chemins existent ou soient
accessibles. Le contrat du réseau conserve l’accès piéton `allowed`, `forbidden`
ou `unknown` selon les tags disponibles et les diagnostics; aucune géométrie
OSM ne prouve l’accessibilité physique, un droit de passage actuel ou qu’un lieu
est nettoyable. Voir le [flux canonique de snapshots piétons](../../apps/web/src/lib/route/README.md#snapshots-osm-piétons).

### Plastic Origins — import historique suspendu (BLOCKED)

Le jeu officiel [Déchets en rivière en France](https://www.data.gouv.fr/datasets/dechets-en-riviere-en-france)
est publié par Plastic Origins; sa description mentionne la collecte de
Surfrider Foundation Europe et de ses bénévoles. La métadonnée actuelle du jeu
déclare `odc-odbl` et a été mise à jour le 2 décembre 2025. Le catalogue liste
des fichiers distincts titrés 2022, 2023, 2024 et 2025, bien que la description
générale présente le jeu comme une année d'observation 2022. Le périmètre
examiné ici est uniquement la ressource CSV 2022, ID
`51440a7a-2d67-428c-aebd-70089abbe1ca`, URL
`https://static.data.gouv.fr/resources/dechets-en-riviere-en-france/20230912-151701/opendata-po-2022-fr.csv`.

Le téléchargement courant du CSV 2022 concorde avec le SHA-1 exposé par
data.gouv.fr (`e8b9e2e2de1cd470266386881db340f9e153d1fb`), le format CSV à virgule,
les 13 colonnes attendues et 6 279 lignes. Ses dates sources vont du
`2022-01-05 10:59:06.605` au `2022-12-20 13:33:37.057`. La fiche du jeu indique
ODbL, tandis que la ressource de documentation rattachée au jeu, modifiée le
4 juin 2024, indique CC BY-NC 3.0 France. La licence et l'attribution précises
applicables au CSV ne sont pas établies face à cette divergence.

En conséquence, `PLASTIC_ORIGINS_LAYER_ENABLED` reste `false`, le hook refuse
toute demande de chargement, le contrôle d'affichage est désactivé et l'ancien
snapshot public multi-annuel n'est plus distribué par l'application. Ne pas
générer, afficher ni attribuer ces données comme réutilisables avant une
clarification du producteur. Cette décision n'infère pas une présence actuelle.
Si les droits sont clarifiés ultérieurement, le propriétaire de l'audit existant
`scripts/audits/audit-plastic-origins.mjs` devra préserver année, dates source,
ID/URL de ressource, checksum, attribution, rangs de ligne, inconnues et
déduplication exacte stable. La couche restera séparée des actions, Trash
Spotter, ramassages CleanMyMap, scores et indicateurs d'impact. Les coordonnées
latitude/longitude n'ont pas de CRS source déclaré; ne pas en inventer.

## 3. Relations conceptuelles

```mermaid
erDiagram
  profiles ||--o{ actions : "créateur (référence métier)"
  actions ||--o{ action_organizers : "organisateurs"
  actions ||--o{ action_registrations : "inscriptions"
  actions ||--o{ action_participants : "participants"
  actions ||--o{ action_rides : "trajets privés"
  action_rides ||--o{ action_ride_requests : "demandes privées"
  actions ||--o{ action_field_role_assignments : "missions prévues"
  actions ||--o{ action_role_attestations : "missions attestées"
  actions ||--o{ forms : "formulaires"
  actions ||--o| action_conversations : "conversation liée"
  action_conversations ||--o{ action_conversation_members : "membres"
  action_conversations ||--o{ action_conversation_exclusions : "exclusions"
  actions ||--o{ action_geometry_contributions : "traces validables"
  actions o|--o{ missions : "association possible"
  missions ||--o{ gps_points : "points GPS"
  profiles ||--o{ progression_events : "journal (référence utilisateur)"
  report_generations ||--o{ report_generation_pdf_artifacts : "PDF rendus"
  report_generations ||--o{ report_generation_pdf_shares : "liens révocables"
  report_generations ||--o| report_generation_publications : "publication volontaire"
  report_generation_pdf_artifacts ||--o| report_generation_publications : "artefact publié"
  report_generation_pdf_artifacts ||--o{ report_generation_pdf_shares : "artefact cible"
```

**Attention :** les traits « référence métier » et les cardinalités schématiques ne certifient pas des `FOREIGN KEY` physiques. Les contraintes SQL exactes, nullabilités et suppressions en cascade doivent être lues dans `apps/web/supabase/migrations/` et confrontées au schéma réellement appliqué. Certaines références d'identité sont textuelles et certains liens facultatifs.

### Relations physiques explicitement repérées

- `gps_points.mission_id` référence `missions.id` avec suppression en cascade dans la migration initiale de suivi GPS.
- Une migration ultérieure ajoute `missions.action_id` en lien nullable à `actions.id` avec `ON DELETE SET NULL`.
- Les membres de conversation référencent `action_conversations.id` dans la migration dédiée.
- `report_generation_pdf_shares.generation_id` référence `report_generations.id` et `artifact_id` référence `report_generation_pdf_artifacts.id`, avec suppression en cascade dans la migration `20261018000002_report_generation_pdf_shares.sql`. Le token est conservé uniquement sous hash SHA-256, avec expiration et révocation. Une policy et des grants limitent la table à `service_role` ; les handlers authentifiés contrôlent le propriétaire.
- `report_generation_publications` ne contient aucun snapshot : `generation_id` et `artifact_id` relient l'historique immuable et l'artefact PDF privé à une projection minimale (titre, période, périmètre autorisé, thème, date, auteur public optionnel). La projection est refusée côté serveur si le snapshot contient des données brutes, identifiants internes, PII, coordonnées, médias privés ou un périmètre mono-action. RLS et grants rendent la table server-only ; les routes publiques ne servent que les lignes non révoquées et relisent l'artefact exact depuis le serveur.
- `action_rides.action_id` référence `actions.id` avec suppression en cascade et `action_ride_requests.ride_id` référence `action_rides.id` avec suppression en cascade. Une contrainte d'unicité partielle conserve au plus une demande `pending` ou `accepted` par passager et trajet ; les champs libres et la capacité restent hors projection publique.

Ne pas généraliser ces exemples au reste du schéma sans inspection de la dernière migration qui affecte chaque table.

### Contrats métier conservés des versions antérieures

Les statuts d'action actuellement consommés sont `pending`, `approved` et
`rejected` ; `validated` n'est pas un alias à réintroduire sans évolution
coordonnée du schéma, des types, des routes, de l'UI et des tests.

### Retour d'expérience post-action

`action_retrospectives` est une extension déclarative de l'action, avec une
clé primaire `action_id` et donc un seul retour canonique par action. Les quatre
champs éditoriaux (`thanks_message`, `worked_well`, `blockers` et
`improve_next_time`) sont normalisés côté serveur et bornés aussi par des
contraintes SQL. `authored_by_clerk_id`, le brouillon, `notified_at` et les
audits restent des données serveur ; ils ne font jamais partie de la
projection publique.

La création et l'édition exigent le créateur ou une relation actuelle dans
`action_organizers`. Un rôle global sans relation ne suffit pas. La publication
est une transition idempotente et serveur-only : elle verrouille l'action et le
retour, vérifie `post_action_complete`, `approved`, la publication, la
visibilité, le mode public et la revue compatible, puis publie le retour et
notifie dans la même transaction les seules participations finales
`action_participants.participation_status = confirmed`, hors auteur. La clé
d'événement `(recipient, actionId)` et `ON CONFLICT DO NOTHING` rendent les
replays silencieux. La modification d'un retour déjà publié ne crée pas une
nouvelle première publication et ne modifie ni l'action, ni ses mesures, ni
les participations.

### Covoiturage privé par action

`action_rides` et `action_ride_requests` sont les sources canoniques du
covoiturage préparé pour une action future. Une ligne de trajet conserve
uniquement une zone d'origine reconnue par le référentiel territorial déjà
utilisé par la communauté, une heure de départ, une capacité bornée et une
note facultative. Aucun champ d'adresse exacte, de coordonnées, de téléphone,
d'e-mail, de plaque ou de localisation structurée n'est accepté. Les notes et
messages sont des champs libres privés : le serveur rejette les coordonnées,
adresses et contacts manifestes, mais ce filtre ne constitue pas une garantie
absolue d'absence de donnée personnelle ; l'interface doit prévenir l'auteur.

Les deux tables sont RLS et grants server-only. Un conducteur ou passager doit
avoir une session Clerk valide, une inscription `action_registrations.confirmed`
à l'action et une action `pre_action` future, publiée, visible, publique et
compatible avec sa revue. Le départ doit être le même jour local dans le fuseau IANA validé de l’action
et précéder l'heure de début déclarée ; en l'absence d'heure de début, la
validation est fail-closed. Une demande sur son propre trajet ou une demande
active du même passager et trajet est refusée.

`action_ride_capacity` est l'unique owner du calcul
`seats_total - somme(seats_requested des demandes accepted)`. `seats_available`
n'est pas persisté. Les RPC server-only `accept_action_ride_request`,
`decline_action_ride_request`, `withdraw_action_ride_request`,
`transition_action_ride` et `update_action_ride_details` verrouillent le trajet
avant la demande lorsqu'une réservation est concernée, relisent l'éligibilité
canonique et refusent toute acceptation ou réduction de capacité qui rendrait
le résultat négatif. Une annulation résout les demandes `pending` et notifie au
plus une fois les passagers `accepted` dans la même transaction. Les
participants, les inscriptions futures et les champs libres ne sont jamais
projetés sur les surfaces publiques.

La phase distingue durablement `action_registrations` (inscription future) de
`action_participants` (participation finale). Seules les participations
`confirmed` alimentent les statistiques, badges, progression et quotes-parts.
Le créateur ou l'organisateur d'une action n'est pas automatiquement un
participant terrain ; tout rattachement post-action suit le workflow canonique.

Le type de l'organisateur principal est porté par `actions.organizer_type`, `organizer_id` et `organizer_name`. Les types `school` et `local_authority` peuvent conserver un nom déclaré sans entrée dans le catalogue. Les relations avec l'initiateur externe, les partenaires et les origines descriptives restent des métadonnées de préparation dans `actions.preparation_data` ; elles ne sont ni comptes, ni relations de permission, ni collaboration vérifiée, et ne modifient pas les effectifs déclarés. Les lignes historiques avec `organizer_type IS NULL` ne sont pas reclassées.

Les missions ajoutent une troisième frontière :
`action_field_role_assignments` est la source des rôles prévus avant le terrain,
`action_participants` reste la source exclusive de la présence finale, et
`action_role_attestations` conserve la décision historique d'un reviewer après
la finalisation. Les attestations et leur table
`action_role_attestation_audit` sont protégées par RLS et grants server-only ;
elles ne peuvent pas être utilisées comme source de permissions. Leur
provenance garde la révision, le reviewer, la date, la justification et les
instantanés utiles de l'affectation ou de `action_organizers`. Les changements
ultérieurs de ces relations ne réécrivent pas les décisions passées.

Pour la carte, `trash_spotter_spots` est la source runtime des nouveaux
signalements `spot` et `clean_place`. `public.spots` est une archive legacy
read-only destinée à disparaître après preuve de migration et de provenance,
pas une source concurrente. La migration
`20260825000000_migrate_legacy_spots_to_trash_spotter.sql` conserve les lignes
historiques et leur correspondance sans suppression physique ni conversion
silencieuse de `waste_type`.

Les données de mesure gardent la distinction `NULL`/`NA`/zéro explicite. Les
mesures de déchets et de mégots séparent explicitement la source déclarée ou
observée, la valeur calculée, l'unité, l'état, la provenance et la version de
méthode. Une masse ou un volume ne devient pas un comptage sans formule
versionnée ; une valeur dérivée n'est recalculable que si sa source originale
est identifiable. Une valeur historique dérivée sans source identifiable reste
inchangée et est signalée comme non recalculable. Une modification de facteurs
doit aussi modifier l'identité effective de la méthode, afin qu'aucune lecture
ne confonde deux jeux de coefficients.

Les mesures individuelles post-action appartiennent à la ligne confirmée de
`action_participants` via la migration
`20260926000001_action_participant_individual_impact.sql` et ne créent pas de
table métier parallèle. `duration_minutes` décrit l'action de dépollution,
tandis que `event_start_time`/`event_end_time` décrivent le créneau global ;
leurs dérivés restent indisponibles si les heures sont absentes ou incohérentes.

La projection personnelle des preuves d'engagement bénévole
(`apps/web/src/lib/actions/engagement-proof-projection.ts`, exposée par
`GET /api/account/engagement-proofs` en `private, no-store`) relit à la volée,
pour le seul compte authentifié, `action_participants` (`confirmed`),
`action_role_attestations` (`confirmed`), `public.actions` finalisées publiques
hors `data_provenance = test` et, uniquement sous contrat d'équivalence
certifiée, les attestations SPOGOMI reliées au même `action_id`. Elle ne crée
aucune table, compteur ou copie persistée, déduplique la présence par
`action_id`, sépare présence confirmée, missions attestées, heures individuelles
vérifiées (`unavailable` / `null`, jamais déduites de `duration_minutes`),
déclarations personnelles et résultats collectifs, et ne collecte ni n'expose
aucune donnée de nationalité, statut migratoire, situation administrative, motif
de dossier ou identité de tiers.

### Provenance des actions et éligibilité publique

`actions.data_provenance` est le marqueur technique canonique, non éditable par
le navigateur : `real` est posé par la RPC de création appelée depuis la
frontière serveur authentifiée, `test` est réservé aux fixtures d'une instance
Supabase éphémère ou aux simulations locales, et `unknown` conserve sans
reclassement les actions historiques dont la provenance n'est pas démontrée.
Le statut `approved` reste une décision de publication/modération ; il ne
constitue pas, à lui seul, une preuve d'authenticité terrain.

`actions.creation_origin` porte une dimension distincte et immuable de l'origine
technique de création : `native_cleanmymap`, `admin_import` et `external_sync`
sont attribués par la frontière serveur; les lignes existantes et les écritures
non classifiées restent `legacy_unknown`. Une valeur envoyée dans le JSON client
est ignorée. Cette colonne ne fait pas partie des colonnes lisibles par `anon`
ou `authenticated` et n'ajoute aucune ligne ni projection publique. Elle ne
remplace pas `data_provenance` et ne modifie pas l'éligibilité des actions aux
indicateurs ou à la carte.

Les brouillons `pre_action` et `post_action_draft`, les actions futures,
refusées ou annulées, et les lignes `test` sont hors population des indicateurs
historiques. Une action terminée est admissible aux agrégats publics seulement
si elle est approuvée, publique, visible, datée au plus tard à la date de
référence et non marquée `test`. Les valeurs `NULL` restent absentes ; un zéro
explicitement mesuré reste une mesure valide. La fonction SQL
`is_public_real_completed_action(...)` porte ce prédicat pour les deux RPC de
référence de collecte et les projections d'impact.

La carte conserve sa règle distincte de visibilité des actions futures, mais
les lecteurs publics sont protégés par une policy restrictive qui exclut les
fixtures `test`. Les lecteurs de gamification et de classement appliquent la
même exclusion. Les formules historiques, la pondération contextuelle et les
géométries existantes ne sont pas réécrites : seule leur population éligible
est bornée par la provenance. Les tests SQL qui mutent des lignes utilisent
uniquement la lane Supabase éphémère explicitement autorisée ; jamais la base
liée ou la production.

`action_statistical_versions` est la source canonique des quantités et
effectifs utilisés par les références de collecte et les projections d'impact.
Une ligne est capturée atomiquement lors du passage approuvé et publié d'une
action, puis reste la version courante tant qu'une nouvelle publication
effective n'a pas eu lieu. Une modification directe d'une action déjà publiée
est comparée au snapshot courant ; si une donnée scientifique ou de contexte
change, l'ancienne version est désactivée et la nouvelle devient courante dans
la même transaction que la projection d'impact. Un brouillon ou une
modification en attente reste dans `actions` mais ne peut pas remplacer cette
version. Les cinq actions
historiques approuvées dont `published_at` est `NULL` sont préservées sans date
ni composition inventée (leurs `forms` vides restent inchangés) et sont portées par un snapshot
`legacy_approved_unpublished`, afin de conserver leur contexte historique sans
assimiler `approved` à une preuve d'authenticité terrain.

L'administration consulte les records admissibles via la RPC bornée
`admin_action_pollution_reference_records_v1`; elle partage la même population
et les mêmes ratios que l'agrégat V3, puis marque les maxima globaux et
régionaux sans requête par action. L'accès est réservé à `service_role` derrière
l'autorisation admin serveur. Une correction requiert un motif, un
`updated_at` attendu et une écriture compare-and-swap; le journal conserve
l'identité, le motif et les valeurs avant/après. Une correction d'un record
`legacy_approved_unpublished` produit une nouvelle version statistique avec la
même provenance historique et `published_at = NULL`.

Toute modification pertinente ou révocation invalide atomiquement le snapshot
partagé `map-pollution-score-references`. Le workflow admin tente ensuite une
reconstruction ciblée. Si elle échoue, l'ancien maximum ne reste pas servi : le
chemin RPC V3 est relu sans cache mémoire. La génération hebdomadaire normale
reste active; l'audit n'ajoute ni polling ni calcul par action.

Chaque application de projection est tracée dans
`public_impact_action_contribution_applications`, avec la version source, la
version précédente et les champs modifiés (participants, composition,
quantités, durée, contexte, attribution et publication). La clé `(action_id,
source_version_id)` rend le rejeu idempotent : un échec transactionnel ne
publie ni snapshot partiel ni delta incomplet, et une reconstruction peut
rejouer la version sans double comptage. Les vues
`action_map_statistical_source` et
`action_pollution_score_reference_population` sont des projections techniques,
pas des surfaces de lecture navigateur : `anon` et `authenticated` n'ont aucun
`SELECT` direct. Les RPC publiques de la carte et des références sont les seuls
contrats autorisés ; ils relisent l'éligibilité courante de `actions` avant de
lire les mesures du snapshot. Une révocation devient donc immédiate sans
supprimer l'historique, tandis qu'une réhabilitation réutilise la version
validée. La référence globale `action_collection_reference_averages_v2` calcule
ses mesures et son dénominateur `collectors_count` depuis le snapshot courant
admissible, puis revalide l'accès public sur l'action courante. Elle n'utilise
pas `volunteers_count`. Une modification encore en brouillon ne remplace donc
ni les mesures publiées ni le dénominateur ; une révocation d'accès ou
d'admissibilité retire immédiatement la source. Les inscriptions,
`action_participants`, les brouillons et les estimations restent des contrats
distincts et ne deviennent jamais une source de quantité ou d'effectif.

La rétention quotidienne passe par le registre de maintenance existant. Seuls
les brouillons ou `pending` inactifs depuis plus d'un mois calendaire, sans
version statistique ni dépendance, sont supprimables. La fonction de purge
inspecte les clés étrangères, les inscriptions et participations, les messages,
les notifications et Storage; une dépendance non résolue bloque l'enregistrement.
Une ligne technique de `public_impact_action_contributions` dont les marqueurs
`eligible_non_temporal` et `eligible_temporal` sont faux n'est pas une
dépendance métier : son trigger de suppression la réconcilie sans retirer de
compteur. Toute contribution éligible et toute autre référence restent
bloquantes. Les RPC de référence réévaluent en outre l'éligibilité de la ligne
`actions` courante avant de lire les mesures du snapshot ; une révocation de
visibilité, d'accès, de statut ou de provenance prend donc effet sans réécrire
le snapshot, et une réhabilitation réutilise la même version.
Le dry-run fournit la liste explicite nécessaire à une suppression bornée,
transactionnelle et rejouable; les journaux de maintenance restent agrégés.

### RPC de reconstruction de la projection d'impact

La reconstruction versionnée de cette projection est définie par les migrations
[`20260908000001_incremental_public_impact_state.sql`](../../apps/web/supabase/migrations/20260908000001_incremental_public_impact_state.sql),
[`20261101000001_scientific_projection_convergence.sql`](../../apps/web/supabase/migrations/20261101000001_scientific_projection_convergence.sql)
et
[`rebuild_public_impact_action_state`](../../apps/web/supabase/migrations/20261101000012_scientific_projection_volume_lot_reconciliation.sql)
et ses signatures `date, text` / `date, text, jsonb`. La variante `jsonb`
enregistre les lignes de projection puis délègue à la variante sans payload;
les deux signatures retournent `void` et accordent exclusivement `EXECUTE` à
`service_role` après révocation des droits des autres rôles. Le
paramètre de version et la date plancher sont transmis à la reconstruction ;
la variante avec projection reçoit les lignes en JSONB. Les assertions SQL
bloquent les projections courantes incompatibles avant la reconstruction.
Les contrats PGTAP pertinents sont
[`scientific-projection-volume-lot-reconciliation.pgtap.sql`](../../apps/web/supabase/tests/scientific-projection-volume-lot-reconciliation.pgtap.sql),
[`scientific-projection-convergence-migration.test.ts`](../../apps/web/src/lib/supabase/migration-contracts/scientific-projection-convergence-migration.test.ts)
et
[`scientific-projection-volume-lot-reconciliation-migration.test.ts`](../../apps/web/src/lib/supabase/migration-contracts/scientific-projection-volume-lot-reconciliation-migration.test.ts).
Ces sources décrivent le contrat versionné et ses tests ; elles ne prouvent pas
la présence des signatures ni de leurs privilèges dans la base liée actuelle,
qui reste `NOT_MEASURED` sans catalogue PostgreSQL observé au SHA audité.

Le même job quotidien `action-retention` purge désormais les identités
opérationnelles privées du registre de présence et des équipes 90 jours après
la fin de l’action. Sont inclus les entrées actives et retirées, les snapshots
des audits d’entrée et d’équipe, les équipes et leurs compositions. Le dry-run
retourne des identifiants d’action et des compteurs agrégés à l’exécution
serveur, jamais de libellés ni de membres ; les journaux ne contiennent que
des agrégats. La mutation requiert la liste explicite issue du dry-run,
revalide la fenêtre sous verrou et supprime ces tables dans la même
transaction. Les actions, inscriptions, `action_participants`, snapshots
statistiques collectifs et autres preuves conservées dans leurs contrats
indépendants ne sont pas modifiés. Les historiques sans fin d’événement
horodatée utilisent la fin du jour local de `action_date` dans le fuseau de
l’action, comme borne prudente. La synchronisation des inscriptions confirmées
consulte cette même échéance et ne recrée pas une entrée après sa purge.

Toute ingestion externe passe par `apps/web/src/lib/actions/unified-source.ts`
avant la persistance canonique. Un acteur d'import est une provenance
technique, pas un organisateur métier par défaut. Le backup
`cleanmymap.action-backup` version 2 est une voie de restauration distincte de
l'import métier : il valide son payload avant écriture, conserve les identités
et refuse un format incomplet ou sans version.

L'import personnel IA constitue une frontière distincte, portée par
`apps/web/src/lib/environmental-impact-estimator/ai-personal-import.ts` et
`POST /api/personal-ai/imports`. Les fichiers fournisseurs sont analysés dans
le navigateur; après AuthN Clerk, le serveur ne reçoit que des déclarations
normalisées, recalcule les deux hashes puis le snapshot scientifique et appelle
`public.confirm_personal_ai_import_for_owner` avec l'identité Clerk issue de la
session. Cette RPC et les RPC de création, édition et transition de statut sont
exécutables uniquement par `service_role`; ce rôle n'a pas de DML direct sur la
table. `authenticated` conserve la lecture et la suppression owner-scoped, mais
ne peut ni insérer, ni éditer le contenu ou le snapshot, ni appeler les RPC
internes. Les exclusions et réactivations passent par l'API et une RPC qui
prend le verrou propriétaire avant la mutation. Les calculs scientifiques et
les formules de hash restent dans leurs owners TypeScript, pas dans SQL.
La confirmation sérialise les révisions par
`(owner_clerk_id, source_identity_hash)` et annule toute la transaction si une
ligne est invalide ou chevauche une plage active ambiguë. L'identité source et
l'empreinte du contenu normalisé sont deux hashes distincts; une portée
contient les empreintes des dimensions sources attestées et jamais leurs
identifiants bruts. Seules des portées dont une même dimension atteste des
valeurs différentes sont disjointes. Les portées égales, englobantes, sans
dimension commune ou héritées sans portée restent ambiguës et sont bloquées, y
compris lorsque la période est inconnue. Un import sans clé stable prouvée ne
peut pas être confirmé. Aucun fichier, nom de fichier, prompt, conversation,
identifiant source fournisseur, facture brute ou secret d'accès n'est persisté.
Les périodes inconnues restent `NULL`; une ligne partielle n'entre pas dans un
agrégat temporel. Les coûts et devises restent distincts des tokens et des
calculs d'énergie, d'émissions et d'eau.

### Contrats spécialisés conservés

Les détails d'interface restent dans leurs owners spécialisés ; la présente
synthèse fixe les invariants de données qui doivent rester vrais lorsqu'une
surface, un import ou un rapport les consomme.

#### Événements communautaires historiques et RSVP

`community_events` et `event_rsvps` restent des tables `CURRENT` pour
l’historique et des capacités `COMPATIBILITY` lorsque leur donnée est consommée
par un parcours migré. Aucune table, ligne, migration ou référence RSVP n’est
supprimée par le retrait de la page autonome.

| Capacité | Owner | Classement | Invariant |
|---|---|---|---|
| Lecture des événements | `GET /api/community/events`, Rejoindre une action | `CURRENT` | Projection HTTP bornée ; aucun `SELECT` direct pour `anon` ou `authenticated` ; `eventId` explicite peut relire une ligne hors pagination côté serveur. |
| RSVP personnel | `POST /api/community/rsvps`, `event_rsvps` | `CURRENT` | `yes` / `maybe` / `no` restent distincts d’une inscription ou d’une présence Action. |
| Suivi historique | `POST /api/community/events/ops` | `CURRENT` | Ownership/AuthZ et audit admin ; `attendanceCount` / `postMortem` ne certifient pas un impact. |
| Création historique | `POST /api/community/events` | `COMPATIBILITY` | Retour `410` ; les nouvelles missions utilisent `/actions/new` et les contrats Actions. |
| Rapports, pilotage, gamification, chat, notifications, route | owners spécialisés | `CURRENT` / `COMPATIBILITY` | Lecture ou projection bornée ; aucune conversion rétroactive non prouvée. |

`fromEventId` est une référence d’origine vers un événement historique et ne
remplace jamais `actionId`. Les redirections et notifications conservent le
bon identifiant. L’Annuaire reste indépendant de ces tables.

#### Mesures de masse et compatibilité historique

Les changements de proxy scientifique sont forward-only. La mesure source
(comptage, masse réellement pesée ou volume réellement saisi) ne change jamais
lors d'une évolution de facteur. Seuls les résultats dérivés recalculables
depuis une source conservée peuvent suivre la version courante ; une valeur
historique sans provenance identifiable reste inchangée et est signalée comme
non recalculable. Toute version de méthode doit inclure son identité effective
(facteurs et formule), et la parité TypeScript/SQL est contrôlée avant la
reconstruction. L'ordre de convergence est : dérivés par lot, références et
moyennes, KPI/agrégats publics, snapshots CURRENT, puis attributions et
gamification dépendantes. Les verrous, upserts idempotents et reprises
transactionnelles existants servent au retry ; les snapshots historiques et
PDF publiés ne sont jamais réécrits.

`wasteKg` désigne la masse totale des déchets hors mégots. `null` signifie
« non mesuré », `0` signifie « zéro explicitement observé » et une valeur
positive est une mesure connue. Les quatre catégories canoniques
`recyclablesKg`, `glassKg`, `householdWasteKg` et `otherWasteKg` restent
facultatives : une catégorie absente n'est jamais imputée à zéro.

Les champs de masse contrôlés par le serveur utilisent la résolution canonique
de `0,1 kg`, exposée par
`apps/web/src/lib/waste/measurement.ts` via
`ACTION_WASTE_MASS_RESOLUTION_KG`. Une valeur hors grille est refusée, sans
arrondi silencieux. Pour une comparaison complète et explicitement mesurée,
chaque valeur `x` est comparée dans l'intervalle
`[max(0, x - résolution / 2), x + résolution / 2]` ; le total et la somme de
la ventilation sont cohérents lorsque leurs intervalles se recouvrent.

Les mesures historiques hors grille restent lisibles et inchangées. Lorsque
la résolution historique n'est pas démontrable, ou qu'une valeur n'est pas
alignée, la comparaison est `not_comparable` : elle ne réécrit ni la valeur,
ni son historique. La comparaison de résolution ne modélise pas l'incertitude
d'une balance ou d'une estimation visuelle. Les anciennes clés de ventilation
restent donc des lectures de compatibilité, jamais une seconde source de vérité.

Pour les collectes de mégots multi-lots, la capacité métier est contrôlée après
conversion et arrondi de chaque lot : la somme doit rester inférieure ou égale
à `5 000 000` mégots. Le domaine `cigarette-butts.ts` porte cette règle et le
formulaire, les schémas serveur, les créations et les PATCH la réutilisent ;
aucun total supérieur ne doit parvenir à SQL. Une liste de lots vide n'est pas
une mesure, tandis qu'un lot de zéro est une déclaration explicite valide. Un
lot massique nouvellement dérivé conserve la version de masse utilisée ; une
version historique connue ou inconnue est lue selon sa provenance sans être
remplacée silencieusement.

La même protection s'applique aux PATCH partiels de `action_participants` : une
mesure individuelle omise est conservée depuis son snapshot serveur, sans
reprojection avec la méthode courante. Le remplacement explicite des lots et
la réconciliation scientifique autorisée sont les seuls déclencheurs d'un
nouveau calcul ; les qualificatifs `NULL`, les provenances et les versions
historiques restent inchangés.

La projection de lots individuels suit une capacité PostgreSQL distincte de la
capacité d'un bilan collectif : après arrondi de chaque lot, son total peut
atteindre `500 000 000` mégots, conformément à la contrainte de
`action_participants`. Cette borne plus large ne s'applique jamais aux lots
collectifs, qui restent limités à `5 000 000`. La validation Zod, le moteur
canonique et la persistance utilisent la même borne individuelle et refusent
un dépassement avant toute écriture. L'écriture passe par la RPC atomique
`persist_action_participant_individual_impact`, qui revalide au dernier instant
l'action `approved`, la participation `confirmed` et le droit du relecteur ;
un échec ne déclenche ni audit de succès, ni notification, ni réconciliation.
La lecture transmet le jeton de révision `action_participants.updated_at` à la
RPC ; après verrouillage dans l'ordre action, participation, organisateurs puis
projection de rôle, une révision obsolète renvoie `revision_conflict` sans
écriture. La route relit alors l'état courant au plus une fois et reconstruit
le PATCH depuis les seuls champs fournis. Un rejeu dont les valeurs sources
sont identiques est un no-op persistant : il ne duplique ni audit, ni
notification, ni rafraîchissement de progression.

#### Temporalité déclarée et valeur technique de compatibilité

`duration_minutes` décrit le temps d'action de dépollution ;
`event_start_time`/`event_end_time` décrivent le créneau global, incluant les
temps d'organisation. Les durées dérivées restent indisponibles si les heures
sont absentes ou incohérentes, et aucune durée de passage à minuit ou valeur
historique n'est reconstruite. Comme `actions.duration_minutes` reste
`NOT NULL DEFAULT 0`, `preparation_data.durationMinutesDeclared` distingue la
durée effectivement déclarée de la valeur technique de compatibilité `0`.
`estimatedDurationMinutes` dans les anciens `preparation_data` reste une
lecture de compatibilité uniquement.

Le résumé total facultatif d'une séance reste distinct de la durée d'action et
de la géométrie observée : `preparation_data.declaredTotalDistanceMeters` est
une distance totale déclarée en mètres, `declaredStepCount` un nombre entier de
pas déclaré, et `declaredActivitySummarySource` décrit seulement la provenance
annoncée (`user_declared`, `coros_declared`, `strava_declared` ou `unknown`).
L'absence/`null` reste distincte de zéro. Ces valeurs ne prouvent ni un import
ni une mesure, ne remplacent pas la distance GPX calculée depuis les
coordonnées, ne modifient pas les distances cible/réseau et n'alimentent aucun
dénominateur ou indicateur scientifique. Aucune donnée FIT ni API fournisseur
n'est persistée par ce contrat.

Le contrat temporel détaillé et ses contrôles sont portés par
[`actions-new-README.md`](../pages_site/routes/02-agir/actions-new/actions-new-README.md)
et `apps/web/src/lib/actions/time-contract.ts`.

#### Résolution territoriale des formalités

Le moteur des formalités consomme la géographie canonique de l'action et ne
crée ni seconde géographie ni autorisation territoriale. Les règles déclarent
un scope `national`, `department`, `epci`, `commune`, `arrondissement` ou
`special_territory`. Les scopes d'arrondissement exigent le code INSEE de la
commune parente ; un EPCI exige son propre code. Les règles applicables sont
résolues par précision décroissante, puis par identifiant déterministe ; les
règles compatibles coexistent, et seules les relations
`supersedesRuleIds` remplacent explicitement une règle. Paris conserve son
moteur spécialisé.

Le cadre national conserve une formalité `unknown` tant que la compétence ou
la procédure locale n'est pas vérifiée. Avec une preuve de point géocodé en
commune métropolitaine, il qualifie une manifestation caractérisée sur voie
publique à partir d'un cortège/rassemblement ou d'une revendication, hors usage
local, ainsi qu'une occupation du domaine public au-delà de l'usage commun. À
Paris, la déclaration de manifestation exige une activité explicitement
qualifiée sur la voie publique et un cortège/rassemblement organisé ou une
dimension revendicative. Le déplacement géométrique d'une cleanwalk et un
rendez-vous logistique ne suffisent pas. Hors voie publique, l'accès public et
la portée exacte du régime préfectoral restent `unknown` jusqu'à confirmation ;
aucune déclaration n'est inventée. L'AOT municipale reste une formalité
distincte. Le gestionnaire effectif, les délais et le canal restent à
confirmer. Une preuve de point n'est jamais étendue aux communes traversées
par un parcours.

Pour une occupation événementielle du domaine municipal parisien, la
qualification expose séparément l'AOT de la Ville et l'accord d'ordre public
et de sécurité de la Préfecture de police. Chacun doit être déclaré obtenu
pour satisfaire la publication/revue. La page de la Ville indique un délai
minimal de deux mois, un dossier finalisé PDF et un silence de deux mois après
réception comme rejet implicite ; le canal de la Préfecture n'a pas de délai
général établi par cette source. La déclaration parisienne d'une manifestation
sur la voie publique est une démarche distincte et conserve son propre délai.
Les réponses restent des déclarations utilisateur, jamais une vérification de
réception par l'administration.

`formalitiesSupportNeeds` est un choix facultatif de préparation, séparé des
faits juridiques et des démarches. Paris garde la priorité du formulaire
officiel pour les demandes courantes ; les demandes complémentaires restent
à préciser. Les indications Lyon 8e, Nantes Métropole et Rennes sont bornées
aux lieux ponctuels explicitement résolus et ne garantissent ni disponibilité,
ni soutien, ni reprise des déchets. La recherche complémentaire IGN/DILA
résout les communes à partir de la géométrie enregistrée d'une pré-action
autorisée ; IGN intersecte le point, la ligne ou le polygone. Le catalogue
interroge les types de services réellement renvoyés par DILA selon les plafonds
et la politique de cache définis dans l'owner canonique
[Domaine Actions — Formalités](../../apps/web/src/lib/actions/README.md#formalités-territoriales-et-couverture),
et signale tout dépassement comme couverture partielle. La complétude technique
d'une recherche DILA ne vaut jamais exhaustivité territoriale : celle-ci
demeure non démontrée. Ces bornes
protègent le fournisseur mais ne constituent pas une preuve d'exhaustivité.
Les résultats DILA ne prouvent ni compétence de collecte ni accord. Seules des
coordonnées et géométries nécessaires à la résolution sont transmises aux
fournisseurs ; aucune identité ou donnée personnelle n'est jointe. Les contacts
ne sont pas persistés dans l'action et aucun envoi n'est automatique.

Les sources complémentaires sont des accès aux référentiels, pas des
intégrations certifiées de couverture : BANATIC/SINOE orientent vers
collectivités et déchets ; DataAsso permet une recherche géographique de sièges
associatifs mais ne certifie ni activité locale ni interlocuteur disponible ;
les bases INPN des espaces protégés identifient des gestionnaires selon les
fiches disponibles mais aucune API de recherche opérationnelle de gestionnaire
n'a été intégrée. Les déchèteries ADEME ne sont pas assimilées à un service de
collecte citoyenne. Une recherche multicommunale IGN/DILA ne qualifie pas les
règles juridiques de chaque commune traversée. Cette fonctionnalité ne revendique
donc pas un inventaire métropolitain exhaustif des gestionnaires déchets,
espaces naturels, associations ou échéances locales.

La publication requalifie toujours les faits persistés. Une démarche
`required` non satisfaite bloque la publication ou la soumission à la revue
associative : les autorisations d'occupation et accords de gestionnaire exigent
`authorization_obtained`, les déclarations de manifestation exigent
`receipt_received`, et un refus reste bloquant. Tous ces états sont des
déclarations de l'organisateur, sans validation externe. Les besoins
facultatifs, les contacts, leur indisponibilité et le statut `unknown` ne
bloquent pas. Le serveur expose les transitions permises à Web et Mobile via
la même route Clerk; la surface native n'embarque pas de règle métier. Les
owners sont `apps/web/src/lib/actions/formalities/` et la route
`/api/actions/[actionId]/formalities`. Le parcours produit est décrit dans
[`actions-new-README.md`](../pages_site/routes/02-agir/actions-new/actions-new-README.md).

Lors d'une panne GEO, le territoire précédemment vérifié n'est réutilisable que
si son empreinte de localisation est présente et correspond exactement au lieu
persisté. Un workflow historique sans empreinte ne prouve pas que le lieu n'a
pas changé : le territoire courant reste incertain, aucune compétence locale
n'est réattribuée et la progression des démarches antérieures est conservée
inactive, avec ses preuves invalidées. Elle ne peut donc satisfaire la
qualification, la publication ou la revue associative avant confirmation du
lieu.

#### Géométries observées et promotion

`ActionGeometrySource` est la provenance fine ; la projection de qualité ne
doit pas la remplacer par la taxonomie des mesures. `gps_tracking` est une
observation lorsqu'il provient de `gps_points` persistés ; `gpx_import` est une
observation uniquement lorsqu'une trace explicitement déclarée `observed` est
admissible et persistée comme contribution. Un GPX `planned` reste une
préparation et un fichier sans marqueur reste à qualifier ; `manual` est une déclaration,
`reference` une emprise connue, et `routed`/`estimated_route` des
reconstructions ou estimations. Les observations valides priment les
reconstructions ultérieures.

Une promotion conserve la cible de planification séparément de la distance
observée et ajoute une contribution append-only et idempotente dans
`action_geometry_contributions`. Chaque segment GPX admissible devient une
contribution `LineString` indépendante, avec empreinte idempotente ; les retries
ne recréent pas une contribution déjà acceptée. Plusieurs traces deviennent une couverture
`MultiLineString` sans concaténation ni distance collective annoncée ; les
distances individuelles restent séparées. La confiance ne prouve jamais la
provenance. Une remédiation historique exige une preuve persistée ; à défaut,
la ligne reste inconnue et inchangée. La grammaire et les règles de promotion
sont détaillées dans
[`methodologie-carte-actions.md`](../product/methodologie-carte-actions.md)
et [`couverture-gps-multi-groupes.md`](../product/couverture-gps-multi-groupes.md).

## 4. Flux écriture et lecture Actions

```text
UI / entrée utilisateur
→ session / identité / validation de payload
→ capacité + rôle + scope/ownership + état d'action
→ contrat canonique Actions
→ PostgreSQL, éventuellement RPC transactionnelle
→ projection métier / réponse API
→ cache ou snapshot si dérivé
→ carte, dashboard, rapport ou historique
```

Pivots :

- `apps/web/src/lib/actions/data-contract.ts` : façade contractuelle publique étroite.
- `apps/web/src/lib/actions/unified-source.ts` : agrégation des sources autorisées.
- `apps/web/src/lib/actions/unified-source/load.ts` : chargements filtrés.
- `apps/web/src/lib/actions/store` : persistance et lecture Actions.
- `apps/web/src/app/api/` : frontières HTTP.

Le loader unifié peut traiter actions et signalements, selon ses options. Cela ne dispense pas d'appliquer statut, visibilité, date, zone, projection publique et bornes côté source lorsqu'elles sont nécessaires.

## 5. Calculs et agrégats côté base

Des RPC PostgreSQL existent déjà, notamment :

| Surface | Contrat observé | Fonction |
|---|---|---|
| Références de pollution | `action_pollution_score_references_v3()` | Maximum global conservé et maxima régionaux FR par code COG officiel sur les versions statistiques admissibles |
| Audit admin des records de pollution | `admin_action_pollution_reference_records_v1(uuid, integer)` | Projection bornée des records admissibles, ratios, provenance/version et marqueurs de maximum; service_role uniquement |
| Synthèse publique accueil | `load_public_landing_action_summary(date)` et variante incrémentale documentée | Synthèse d'actions, déjà calculée en SQL selon le contrat versionné |
| Snapshots | `public_surface_snapshots` | Projection persistée dérivée et reconstituable |
| Progression | `progression_profiles`, `progression_events`, `user_badge_totals` | Valeurs persistées et journal, pas de reconstruction globale automatique |

**Stratégie :** filtrer et agréger en PostgreSQL lorsque le contrat métier le permet. Conserver les transformations métier dépendant du parsing canonique côté propriétaire TypeScript tant que l'équivalence SQL n'est pas démontrée. Aucun nouvel entrepôt BigQuery ou moteur Spark n'est requis sans workload justifiant leur coût.

## 6. Contrat de données scientifiques

- Les mesures absentes restent `NULL`/`NA` ; un zéro doit être explicite.
- Conserver la différence entre `OBSERVED`, `DECLARED`, `DERIVED`, `ASSUMPTION`, `PROXY` et `NA`.
- Une valeur calculée doit référencer son facteur/méthode, l'unité et le type d'observation source.
- Les géométries portent une provenance : import GPS/GPX, saisie, estimation ou autre origine prévue.
- Une projection temporelle de pollution ne remplace pas une observation actuelle ; les tables d'actions et de signalements ne sont pas interchangeables.
- La cardinalité et la couverture d'un agrégat doivent être rapportées sans inventer des observations.

## 7. RLS, droits et sécurité

```text
Identité Clerk vérifiée
+ capacité réelle
+ rôle actif compatible (si requis)
+ relation canonique / ownership / scope
+ état métier autorisé
+ projection minimale
= opération autorisée
```

- Les RLS des missions et points GPS s'appuient sur le `sub` Clerk dans le JWT transmis à Supabase selon le contrat Third-Party Auth.
- Une session seule n'accorde pas l'accès à la ressource d'autrui.
- Les décisions administratives sensibles et les opérations multi-lignes doivent conserver la frontière serveur, leur atomicité/partialité déclarée et leur trace.
- `service_role` reste exclusivement côté serveur/CLI autorisé et ne crée pas automatiquement une capacité HTTP.
- Sélection de colonnes limitée, pas de lecture brute de données privées via une façade publique.

Pour `missions` et `gps_points`, l'ownership mobile rapproche `volunteer_id` du
claim Clerk `sub` non vide. La connaissance d'un `mission_id` ne suffit pas à
lire ou écrire une mission étrangère ; les grants mobiles restent bornés aux
colonnes prévues et les métriques dérivées ne sont pas injectées par le client.
La finalisation passe par l'UPDATE propriétaire vers `completed` et le trigger
serveur calcule `distance_m`/`duration_s`. Les limites de synchronisation
`mission_actions`, de réveil background headless et de validation sur appareil
réel restent explicitement hors production jusqu'à preuve.

### Liens de partage PDF historiques

La route `GET/POST /api/reports/generations/[id]/share` permet au propriétaire connecté de prévisualiser et créer les partages d'un PDF historique rendu. `DELETE /api/reports/generations/[id]/share/[shareId]` permet la révocation owner-scoped. `GET /api/reports/shared/[token]` sert uniquement le PDF ciblé lorsque le bearer token est valide, non expiré et non révoqué. Le PDF reste stocké dans un bucket privé ; le partage ne donne ni accès aux données d'action, ni JSON/CSV. Ne jamais exposer le token dans les logs ou dans une réponse de listing de partages.

La migration existe dans Git au SHA de référence ; son état d'application distant reste **non vérifié**.

## 8. Export, sauvegardes et intégrité

Le script `apps/web/scripts/export-actions-backup.mjs` assemble un format d'archive Actions version 2 (`cleanmymap.action-backup`, via `action-backup-contract.mjs`), incluant actions, relations et conversations associées, ainsi que les délégations d'édition du formulaire et leur audit privé. Ces deux tables sont facultatives lors de la lecture d'une archive v2 historique et présentes ensemble dans les nouveaux exports. L'export parcourt des pages et chunks ; **l'exhaustivité d'une relation à forte cardinalité doit être prouvée** et un export incomplet ne doit jamais être accepté comme une archive valide.

La restauration de `cleanmymap.action-backup` version 2 est classée
`DISASTER_RECOVERY_RESTORE`. La commande opératoire est
`npm run restore:actions -w apps/web` : elle valide d'abord le format, le
payload et les références de ses relations avant tout plan d'écriture. Le mode
par défaut est un `dry-run`. Une mutation n'est autorisée qu'après confirmation
explicite et appelle la RPC atomique de restauration avec `service_role` dans
le CLI autorisé. Elle conserve les identités historiques et les champs
historiques sauvegardés. Le wrapper `restore_action_backup_with_form_editors`
compose les missions, l'attribution de collecte et les tables de délégation
dans la même transaction, sans créer une seconde voie de restauration. Cette
voie est distincte de l'import métier, ne passe
pas par `normalizeExternalActionImport` ni `createAction`, et ne doit pas être exposée sous un nom `import`.

Le format version 2 conserve aussi `actions.collectors_count` et
`action_participants.collection_status`. Pour ces archives, le CLI appelle le
wrapper `restore_action_backup_with_collection_attribution`, qui passe par le
restore versionné existant puis rétablit ces colonnes typées. Les archives
antérieures qui omettent ces champs restent restaurables via leur chemin
versionné historique.

## 9. Validation du schéma

Avant toute modification :

1. Identifier le dernier DDL versionné de chaque table, RPC, policy ou trigger concerné.
2. Lire les types et consommateurs web/mobile/scripts.
3. Vérifier privilèges, `search_path`, RLS, grants, nullabilité, clés et statut des migrations.
4. Produire une migration forward-only dans `apps/web/supabase/migrations/`.
5. Tester statiquement **et** sur PostgreSQL de test isolé dès que l'invariant dépend de la sémantique DB.
6. Ne pas déclarer la migration appliquée en production sans preuve distante.
7. Mettre à jour `data-governance.md` seulement en cas de changement réel de contrat durable.

## 10. Références

- `documentation/architecture/data-governance.md`.
- `documentation/database/README.md`, `supabase-table-optimization-playbook.md`.
- `documentation/security/authz-authn-regles.md`.
- `documentation/architecture/adr/ADR-004-companion-identity.md` et `ADR-006-supabase-migrations-source-of-truth.md`.
- `documentation/product/SCIENTIFIC_PROTOCOL.md` pour les facteurs et méthodes scientifiques.
- `apps/web/supabase/migrations/`.
- `apps/mobile/README.md` et `architecture_gps_companion.md`.
- `apps/web/scripts/action-backup-contract.mjs` et `export-actions-backup.mjs`.

## 11. Binômes d'une action future

Le domaine buddy est une extension privée de l'inscription future, introduite
par la migration append-only `20261030000030_action_buddy_matching.sql`.
`action_registrations` reste la seule source d'éligibilité : le demandeur et
le mentor doivent être `confirmed` dans la même action future. La table
`action_participants` décrit la présence finale et ne doit jamais être
consultée pour autoriser un binôme.

Les trois tables canoniques sont `action_buddy_availability`,
`action_buddy_requests` et `action_buddy_proposals`. La demande porte le
matching actif (`open | matched | cancelled`) ; aucune table de matching
supplémentaire n'est créée. Les index uniques partiels garantissent une seule
demande active par demandeur/action, une seule proposition `pending` par
mentor/demande et un seul mentor apparié par action. La disponibilité, les
demandes et les propositions restent des données privées et sont accessibles
aux routes serveur uniquement.

L'acceptation est une transaction PostgreSQL via
`accept_action_buddy_proposal(uuid)`. Elle verrouille les ressources dans un
ordre déterministe, revalide l'action publique future, les inscriptions, la
disponibilité et les statuts, puis accepte une proposition et décline les
concurrentes. Le verrou consultatif par action/mentor et les contraintes SQL
protègent l'invariant sous concurrence. Les erreurs de conflit annulent toute
la transaction ; les retraits et annulations conservent l'historique.

L'interface privée 6C2 réutilise ces trois entités sans annuaire : une
inscription confirmée est nécessaire avant l'affichage des CTA, les demandes
ouvertes et propositions ne contiennent aucune identité projetée, et le match
retourne seulement la projection minimale du partenaire aux deux acteurs. Un
signal d'historique final `action_participants.confirmed` peut mettre en avant
une première action connue ; il est informatif et ne participe jamais à
l'éligibilité future. Les notifications de proposition, acceptation et
annulation sont des événements `community` idempotents dans
`app_notifications`. Le bouton de contact réutilise `app_messages` ; le
serveur revalide l'appartenance au match à chaque envoi avec `buddyRequestId`.
Le mécanisme `action_share_contact_requests` conserve sa sémantique exclusive
de partage d'action.

Le briefing Jour J ne projette le nom du binôme qu'à un inscrit confirmé et
uniquement lorsque le match est accepté ; il ne retourne pas son identifiant
Clerk. Les demandes privées d'accompagnement fonctionnel restent accessibles
à leur auteur et aux organisateurs autorisés, séparées par audience et sans
cache partagé. Le suivi manuel n'est possible qu'après consentement, reste
réversible à « non renseigné » et ne constitue pas une preuve de présence.
Les changements de date d'action réconcilient la rétention privée dans la
même transaction : les demandes dont l'échéance de 90 jours précéderait leur
création ou serait déjà passée sont supprimées ; les autres reçoivent la
nouvelle échéance. L'insertion d'une demande et la modification de date restent
sérialisées par verrou de ligne.

Les aménagements de préparation sont `DECLARED`. Une ligne `OBSERVED` conserve
une identité stable de mesure, l'empreinte de sa définition, la nature de sa
preuve (observation de l'organisateur ou retour participant) et sa date, qui ne
peut être future. La mutation dédiée vérifie la révision de l'action et
fusionne uniquement l'attestation ; une modification concurrente produit un
conflit sans écriture. Les PATCH génériques, les mises à jour de formalités et
la publication préservent les attestations serveur et utilisent la révision
lue pour refuser une écriture devenue obsolète. Une preuve n'est projetée que
si la mesure et sa définition correspondent toujours à la préparation
actuelle ; modifier ou retirer une mesure, ou changer la version de route,
invalide son ancienne attestation. Les
rapports ne lisent pas les demandes privées et ne comptent que ces preuves
encore correspondantes. Une observation ne transforme pas la déclaration en
certification d'accessibilité ou en présence.

La persistance des révisions durables et les droits de claim ou de choix d'un
bénéficiaire restent `PLAN` (R6/R10). C1 ne crée ni bénéficiaire ni historique
de révision et n'en dépend pas.

## Effectif présent et collecte réellement effectuée

Le contrat de saisie, de provenance et de projection de l'effectif et de la
collecte est maintenu dans la section [Effectif présent et collecte réellement
effectuée — CURRENT](../product/methodologie-carte-actions.md#effectif-présent-et-collecte-réellement-effectuée--current).
Les facteurs et règles de calcul scientifiques restent définis dans
[`SCIENTIFIC_PROTOCOL.md`](../product/SCIENTIFIC_PROTOCOL.md).

Le pays du lieu d'action est un champ explicite distinct du pays de résidence, du lieu de travail, du
fuseau et de la langue. Les actions historiques sans code pays d'action restent inconnues : aucun
code postal ni libellé ne les requalifie. Une identité administrative française conserve la
source, le type, le code et le parent des niveaux disponibles (dont les codes INSEE, EPCI et
arrondissements résolus). Les règles françaises et parisiennes nécessitent toujours la preuve
existante d'un point métropolitain. Pour les autres pays, les territoires français hors de cette
preuve et les juridictions inconnues, le produit indique « Réglementation locale non documentée »
et demande de vérifier auprès de l'autorité compétente ; il ne crée ni obligation, ni dispense, ni
démarche. Une incohérence entre pays choisi et géocodage rend la localisation incertaine et retire
les identifiants administratifs contradictoires.

### Périmètres des données géographiques — CURRENT

| Capacité | Périmètre vérifié dans le code ou les instantanés | Limite de présentation |
|---|---|---|
| Carte publique d'actions et de signalements | Lignes publiées retournées par la projection publique et bornées par la fenêtre demandée | L'acceptation de coordonnées mondiales ne prouve aucune couverture mondiale ; une zone sans ligne reste vide |
| Recherche de lieu de préférence | Résultats Photon retenus seulement si le code pays de la réponse correspond au pays demandé | En l'absence de réponse conforme, le fallback de carte reste indisponible ; aucun centre français n'est substitué |
| Géocodage d'adresse d'action et enrichissement Géoplateforme | API Adresse et sonde Géoplateforme sous emprise française définie par `geo/territory.ts` | Les localités hors emprise métropolitaine peuvent ne pas être enrichies ; conserver pays/juridiction inconnus si l'identité n'est pas prouvée |
| Réseau piéton local importé et projections de risque de marche | Réseau et instantanés géographiques décrits dans les sections de gouvernance dédiées, notamment Île-de-France | Hors de la zone/version disponible, aucune donnée du réseau local ne doit être extrapolée |
| Infrastructures logistiques et points d'apport | Instantané logistique Cleanwalk limité à Paris ; les jeux nationaux sources ne rendent pas l'instantané mondial | Hors du périmètre de l'instantané, ne pas afficher de lieu substitué ni de corbeille fictive |
| Prévisions météorologiques | Requête Open-Meteo avec coordonnées du lieu et cache de requête existant | La réponse du fournisseur est la seule preuve de disponibilité ; une absence ou erreur reste indisponible |
| Références de pollution | La référence globale conserve sa population admissible ; la référence régionale française utilise pays + code COG et n'impose pas de minimum d'échantillon. L'audit admin lit une page bornée, sans donnée par action dans l'API publique | Le runtime consomme Global/Région et fournit au modèle temporel le score historique régional. V3 et l'audit restent soumis à la preuve de convergence distante; tant qu'elle manque, les références régionales et leur projection restent indisponibles |

Une emprise traversant l'antiméridien est représentée comme deux intervalles
longitude bornés pour ses lectures publiques. Les deux appels restent limités
au viewport et à la limite de lignes demandée ; ils ne constituent pas une
lecture de toutes les données du monde.
