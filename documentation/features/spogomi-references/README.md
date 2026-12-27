# Références SPOGOMI 2026

> Statut documentaire : `REFERENCE / SNAPSHOT`. Ces fichiers sont des supports
> d’intégration et de test synthétique ; ils ne constituent pas une source de
> vérité runtime ni un règlement officiel.

Le contrat métier durable reste [`../spogomi.md`](../spogomi.md). Les règles de
gamification restent dans [`../gamification/GAMIFICATION_ENGINE.md`](../gamification/GAMIFICATION_ENGINE.md)
et dans le runtime. Aucun futur export Excel ou parcours d’import n’est codé
par la présence de ce kit.

## Contenu intégré

Le dossier contient 19 fichiers versionnés : ce README et 18 artefacts de
référence issus du kit conservé localement.

- `CONTRATS_ET_MAPPING.md` — correspondance historique et décisions de
  modélisation du kit.
- `sources_manifest.json` — manifeste d’empreintes des sources observées,
  incluant la mention explicite que la billetterie réelle n’est pas distribuée.
- `config/` — catégories et coefficients observés, non certifiés comme
  règlement universel.
- `fixtures/` — jeux de données synthétiques et anonymes, dont
  `world_cup_mesures_SYNTHETIQUES.csv`, dérivé des mesures World Cup des deux
  manifestes du scénario.
- `fixtures/scenario_cachan_cleanmymap_mixed.json` — manifeste déterministe
  d'une démonstration mixed à une action parent et deux divisions, qui référence
  les 37 places existantes sans les recopier.
- `fixtures/scenario_cachan_cleanmymap_mixed_closure_SYNTHETIQUE.json` — extension
  additive de clôture : chronologie fictive Europe/Paris, présences et
  compositions vérifiées synthétiques, comptages directs de mégots et mesures
  complémentaires de WC-04 à WC-06. Elle ne recopie ni les places ni les
  mesures historiques du manifeste canonique.
- `schemas/` — contrat JSON du paquet de référence.
- `templates/` — cinq trames CSV d’entrée ou de projection.
- `visuels/` — modèle Excel et formulaire PDF vierges, conservés sans
  transformation.

Les fixtures utilisent uniquement des identifiants synthétiques (`PLACE-*`,
`TEAM-*`, `ORD-*`, `SLOT-*`). Les fichiers originaux de billetterie, leurs
identités, coordonnées, codes-barres et valeurs de production ne sont pas dans
ce dossier.

## Scénario mixed — démonstration CleanMyMap

`scenario_cachan_cleanmymap_mixed.json` est le manifeste canonique du scénario
synthétique **SPOGOMI Cachan, démonstration CleanMyMap**. Il conserve une seule
action parent, deux divisions et une partition complète des références
`PLACE-001..037` du CSV existant : 18 places en six trios World Cup et 19 places
en quatre équipes Casual de quatre membres plus une équipe de trois.

Les deux règlements sont explicitement fictifs et non officiels. Les catégories,
coefficients, arrondis `half_up` à deux décimales, obligation de mesure de toutes
les catégories et départage par masse sont des paramètres de simulation du
manifeste ; ils ne valident aucun barème réel. Les mesures restent en grammes,
`null` représente une absence de mesure et `0` une mesure zéro explicitement
constatée. Pour les mesures Casual, `source_row` conserve la ligne historique
utile au rapprochement documentaire, tandis que `provenance_ref` vaut
`scenario:CAS-xx` et décrit la provenance réelle du vecteur synthétique ; la
ligne historique ne constitue donc pas une preuve des masses. Le classeur brut
n'est pas intégré.

Le manifeste conserve également, sans les résoudre, les divergences historiques
de décompte `37/47/50` participants et de totaux `13925.3/14000.3/14001/14002`
points. Le test de contrat
`apps/web/src/lib/spogomi/reference-fixtures.contract.test.ts` vérifie la
partition des places, les effectifs, les catégories, les coefficients, les
scores attendus et l'absence de PII.

### Intégration exécutable sur Supabase éphémère

`e2e/spogomi-cachan-integration.mjs` exécute le scénario par les routes et
services SPOGOMI réels : création idempotente de l'édition parent, règlements
des deux divisions, import des 37 places, composition, présences, opérations
terrain, sessions d'équipe, soumissions et correction auditée, arbitrage,
clôture, consolidation, classements, export XLSX et projection publique. Le
runner construit la formation de confirmation à partir des équipes de ce
manifeste et des UUID des places importées ; il ne confirme pas la proposition
automatique telle quelle. Il vérifie ensuite chaque affectation persistée avant
d'associer les mesures et scores. Il vérifie aussi les séparations de divisions, les scores de référence,
`null` contre zéro, les masses contre les nombres de mégots, la révocation de
session et le refus d'une capacité terrain absente.

Cette intégration applicative est volontairement exécutable uniquement dans le
job GitHub Actions `e2e-supabase-ephemeral`; la preuve PostgreSQL complète
relève du workflow indépendant `supabase-sql-proof-ephemeral`. Elle exige
`CMM_SUPABASE_TEST_ENVIRONMENT=ephemeral` et
`CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION=I_UNDERSTAND_EPHEMERAL_ONLY`,
refuse toute URL Supabase distante, démarre deux serveurs Next locaux avec des
clés Clerk Development et ne crée aucun projet Supabase payant. La date
opérationnelle est paramétrable avec `SPOGOMI_OPERATIONAL_DATE` ; sa valeur par
défaut est `2030-06-01`. Le runner interprète les horaires annoncés dans
`Europe/Paris` via les règles IANA, convertit les instants UTC envoyés aux
routes et refuse une date civile invalide, une heure inexistante ou une heure
ambiguë lors d'un changement d'heure. Les clés d'idempotence des soumissions
sont déterministes, uniques par équipe et version, et respectent la longueur
minimale de l'API. Une exécution réussie imprime un résultat par étape et le
marqueur `EXECUTED_SPOGOMI_INTEGRATION`.

La clôture fictive est ajoutée uniquement par
[`fixtures/scenario_cachan_cleanmymap_mixed_closure_SYNTHETIQUE.json`](./fixtures/scenario_cachan_cleanmymap_mixed_closure_SYNTHETIQUE.json).
La projection typée `apps/web/src/lib/spogomi/cachan-closure.ts` fusionne cette
extension avec le manifeste historique, réutilise le moteur de scoring et
calcule les classements sportifs, les ratios de mégots/participant et les
agrégats environnementaux sans double comptage. Les scores sont présentés
comme `synthetic_final` et ne constituent jamais une certification réelle.

## Templates CSV — défauts provisoires

Aucun schéma Excel officiel français n’a été transmis ou confirmé. Les cinq
templates ci-dessous constituent le format de référence `PROVISOIRE` et
modifiable par édition ; ils n’établissent ni une règle officielle 2027, ni un
barème, ni un format fournisseur. Les identifiants `PLACE-*` et `TEAM-*` des
exemples sont synthétiques. Le défaut 2027 retient cinq catégories de base —
brûlable, non brûlable, verre/canettes, bouteilles PET et mégots — avec saisie
des masses en grammes ; `category_code` suit le règlement de chaque édition et
aucun coefficient n’est inscrit dans ces templates. Voir la grille
[`spogomi-reglement-plan.md`, section 18](../spogomi-reglement-plan.md#18-grille-décisionnelle-à-confirmer-auprès-de-spogomi-france).

| Template | Contrat provisoire |
| --- | --- |
| `templates/tickets_places.csv` | Une ligne par place, avec `place_id` stable. `person_display_name` est facultatif et reste vide dans la fixture ; ne pas recopier le nom d’un acheteur comme identité des participants. Aucun contact n’est requis. |
| `templates/composition_equipes.csv` | Une affectation par couple `team_id` / `place_id`. Le template ne certifie pas une composition et ne fige pas la taille d’équipe. |
| `templates/mesures_pesees.csv` | `mass_grams` et `direct_object_count` sont deux mesures distinctes ; le comptage des mégots ne se déduit jamais de leur masse. Pour une catégorie de masse, `status=no_initial_measurement` avec cellule vide signifie absence de mesure ; `status=measured` et `mass_grams=0` signifie zéro mesuré. Les masses sont exprimées en grammes. |
| `templates/penalites.csv` | `penalty_code` identifie le type de décision ; `decision_reason` porte son motif, `proof_reference` sa référence de preuve, et `decision_status` son état. Ces colonnes ne fixent aucun barème. |
| `templates/classement_export_lignes.csv` | Projection de résultat équipe/catégorie pour export. Ce n’est pas un import de pesées, de pénalités ou une source de classement faisant autorité. |

Ces en-têtes ne contiennent pas de colonnes de courriel, téléphone, code-barres,
pièce d’identité, nationalité, âge ou localisation. Les références d’acteurs et
de preuve doivent rester des références maîtrisées ; les valeurs d’exemple ne
doivent pas contenir d’identité réelle. Le schéma d’inscription garde le champ
facultatif `person_display_name`, mais les données synthétiques le laissent
vide.

Le CSV standalone
`fixtures/cachan_2026_composition_world_cup_SYNTHETIQUE.csv` décrit les 37
places de cette fixture : 12 trios `TEAM-*` (36 places) et `PLACE-029` non
affectée. Le scénario mixed canonique réutilise les mêmes places avec 18 places
dans six trios World Cup `WC-*` et 19 places réparties dans cinq équipes Casual.
Ces deux compositions de démonstration sont distinctes et ne doivent pas être
fusionnées.

## Séquence d’aperçu d’import World Cup

Le conducteur imprimable de la réunion, avec son déroulé minuté et les décisions
à recueillir, est dans [spogomi-exploitation.md](../spogomi-exploitation.md).

Pour une démonstration isolée sur un événement de test déjà préparé avec les
catégories du scénario et six équipes World Cup numérotées de 1 à 6 :

1. Sélectionner `fixtures/cachan_2026_places_SYNTHETIQUES.csv` dans l’aperçu
   des inscriptions (`/imports/preview`). Le service reconnaît ses références
   de place et statuts ; garder les 37 lignes, puis former/valider la proposition
   de composition dans l’écran de préparation.
2. `fixtures/cachan_2026_composition_world_cup_SYNTHETIQUE.csv` sert à contrôler
   la proposition : ses 12 trios `TEAM-*` couvrent 36 places et laissent
   `PLACE-029` en attente. Ce CSV n’est pas un fichier d’entrée de
   `/imports/preview` : la composition est validée par le service de préparation
   à partir des places sélectionnées.
3. Après avoir configuré les équipes et les catégories correspondantes,
   sélectionner `fixtures/world_cup_mesures_SYNTHETIQUES.csv` dans l’aperçu des
   opérations terrain (`/field-operations/import/preview`). Les numéros 1–6
   correspondent respectivement à `WC-01`–`WC-06` et les cinq codes de catégorie
   sont ceux du règlement fictif du scénario. L’aperçu réserve une importation
   et enregistre ses lignes d’aperçu ; ne pas confirmer cet import sur un
   événement de production.

Le CSV de mesures est strictement synthétique et dérivé des deux manifestes
`scenario_cachan_cleanmymap_mixed*.json`. Il ne contient que des masses ; le
champ générique `direct_object_count` n’est pas consommé par l’aperçu terrain
actuel. Le modèle `templates/penalites.csv` n’a pas de parseur d’aperçu CSV
dédié : ne pas le sélectionner comme import de pénalités. Les validations de
chaque ligne restent celles du runtime et requièrent un événement, une division,
des équipes et des catégories compatibles.

## Limites d’usage

Les catégories, coefficients, arrondis, pénalités, compositions et résultats
observés restent à confirmer par un règlement ou une décision certifiée. Ils
peuvent servir à tester un mapping ou une présentation, mais ne doivent pas
être importés comme données de production ni recopiés dans le contrat runtime.
