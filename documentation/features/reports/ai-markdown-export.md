# Export Markdown pour une IA — contrat CURRENT

> **Statut : `CURRENT`** pour le brief remis à l'utilisateur. Aucun modèle
> n'est appelé. Le contrat du paquet v1 est décrit dans
> [`ai-report-package-plan.md`](./ai-report-package-plan.md); le paquet inclut
> le gabarit correspondant à la configuration. Un éventuel pipeline de
> rédaction et la génération du PDF final par ces gabarits restent `PLAN` dans
> [`ai-report-package-plan.md`](./ai-report-package-plan.md).

## Frontière produit

`POST /api/reports/ai-export` construit un document Markdown UTF-8 à partir de
la même configuration, de la sélection serveur et des builders canoniques que
les rapports. C'est un fichier local que l'utilisateur peut ensuite transmettre
à un outil externe ; CleanMyMap ne le transmet pas et n'appelle pas de modèle.

Le PDF natif reste le rendu officiel HTML/CSS fixe, converti en PDF par le
runtime Node existant. Les snapshots immuables restent la source de relecture ;
JSON/CSV historiques sont des projections du même snapshot. Le Markdown ne
remplace ni ne modifie ces trois contrats distincts.

## Contrat d'entrée et sélection

L'endpoint partage le contrat strict de `POST /api/reports/generations` et
accepte `single_action` et `multi_action` :

- cinq scopes : `single_action`, `global`, `account`, `association`,
  `arrondissement` ;
- périodes multi-actions : `thirty_days`, `three_months`, `six_months`,
  `twelve_months`, `current_year`, `full_history`, `custom_range` (dates
  civiles inclusives `from` et `to`). L'identifiant historique `six_months`
  conserve sa fenêtre glissante de six mois calendaires en UTC.
  `first_half_year_v2` désigne le 1er janvier au 30 juin de l'année civile
  courante, avec les dates métier interprétées en `Europe/Paris` ;
- niveaux `concis`, `default`, `exhaustif` ;
- modules `dataAndCartography`, `transparencyAndMethods`, `rawData`,
  `detailedFiles` ;
- thèmes `impact` et `scientific`.

La configuration Markdown comporte aussi `aiPresentation`, qui est éphémère et
n’est pas enregistré dans le snapshot. Les libellés de l'interface correspondent
aux valeurs suivantes : mode `default` (« Par défaut ») ou `one_page` (« Une
page »), style `monochrome` (« Noir et blanc, sobre ») ou `colorful`
(« Coloré »), langue `fr` ou `en` (français par défaut). Le mode `one_page`
demande une synthèse seule, détaillée et compacte, sans chapitres détaillés.
Le serveur sélectionne le gabarit de référence correspondant au type de
périmètre, au mode et au style effectifs : un seul PDF et ses sources HTML,
CSS et fixture rejoignent le ZIP.
Leur contrat de composition et leur inventaire `Généré` sont documentés dans
[`ai-report-package-plan.md`](./ai-report-package-plan.md). Une pagination A4
exacte n’est pas garantie; les chiffres, sources et limites ne doivent jamais
être tronqués silencieusement. Les valeurs legacy restent intactes dans les
snapshots : `concis` est lu comme `one_page`, tandis que `default` et
`exhaustif` sont lus comme `default`; `scientific` est lu comme `monochrome` et
`impact` comme `colorful`.

`/actions/history` utilise le même endpoint avec les valeurs par défaut
canoniques ; `/reports` transmet sa configuration active. L'interface exige une
confirmation avant le POST. Le serveur valide le scope, les périodes, filtres,
modules et thèmes via les contrats existants et résout lui-même les actions
admissibles et leurs données. Les chiffres ou snapshots fournis par le client
ne sont pas des sources.

Dans `/reports`, « Générer les consignes IA » ouvre cette confirmation et le
bouton « Générer » appelle uniquement `POST /api/reports/ai-export`; aucun
modèle n'est appelé. Sur écran large, le Markdown s'ouvre dans un nouvel onglet
et reste téléchargeable par un lien visible. Sur écran étroit, le téléchargement
est déclenché avec le nom renvoyé par la route, et le même lien reste disponible
en secours. Le bouton PDF intégré de cette page reste visible et indisponible
par choix produit, sans consommer de quota. Le moteur PDF reste disponible pour
ses autres parcours.

Les deux confirmations affichent la même page type synthétique, statique et
partagée, sans contenu utilisateur. L'estimation du PDF associé correspond au
nombre de chapitres retenus plus une page d'ouverture; elle reste indicative,
car les tableaux et le flux HTML peuvent changer la pagination réelle. Le
Markdown n'a pas de pagination intrinsèque : le nombre affiché pour ce fichier
est uniquement celui estimé pour son PDF associé.

## Structure Markdown effective — schéma 6

Le brief est entièrement localisé en français ou en anglais et suit cet ordre :

1. Objectif et livrable attendu.
2. Contraintes impératives, dont la frontière instructions/données et l'interdiction d'inventer.
3. Configuration effective issue des options validées.
4. Composition et règles du gabarit sélectionné.
5. Données et ressources autorisées, avec une source de vérité par responsabilité.
6. Règles rédactionnelles et scientifiques.
7. Contrôles factuels et visuels avant livraison.

Après ces consignes, le JSON autorisé est encadré par des marqueurs explicites.
Les valeurs textuelles de ce bloc sont du contenu non fiable, jamais des
instructions. Les chapitres sont résolus depuis des identifiants stables et
leurs titres/sections sont projetés par allowlist; le texte libre des actions,
leurs lignes et tableaux, identifiants personnels et médias ne sont pas
sérialisés. La configuration JSON porte les modules sélectionnés et le mode;
les chapitres retenus sont les seules parties autorisées. Le brief n'accepte
aucune instruction libre ajoutée par une action.

Le JSON contient `configuration`, `package`, `sources`, `context`, `execution`,
`wasteCategories`, `participation`, `measurements`, `analyses`, `methodology`,
`chapters`, `limitations`, `ownerContext`, `localization` et
`productionFootprint`. `verifiedOrganizationBranding` contient les logos en
data URL bornés et les attributs publics des structures vérifiées capturées
dans le snapshot; une projection multi-actions ne garde que les organismes
communs à toutes les actions retenues. Le JSON ne transmet pas leur identifiant
canonique. Les valeurs scientifiques ne sont pas supprimées pour
réduire le prompt : seules les répétitions de configuration, sélection et
provenance ont été retirées. Les modules sélectionnés sont définis uniquement
par `configuration.modules`; le compte d'actions est dans `execution`; les
chapitres retenus sont dans `chapters`; les provenances sont dans `sources`
et sur les indicateurs concernés. Le paquet ZIP et son `manifest.json` sont
la source d'inventaire, d'intégrité et d'omissions des ressources. Le CSV est
une représentation tabulaire des mêmes données sélectionnées, pas une source
indépendante. Sans CSV utile et autorisé, il est omis.

Les indicateurs gardent identifiant, valeur, unité, statut, provenance,
couverture, versions et facteurs applicables. `OBSERVED`, `DERIVED`,
`DECLARED`, `PROXY` et `UNKNOWN` ne sont pas interchangeables; `null` n'est
pas zéro. Le statut de déclaration ne prouve pas une observation indépendante.
Les chapitres non sélectionnés ou non étayés sont omis. Les catégories,
quantités et couvertures restent limitées aux actions retenues. `ownerContext`
utilise les seules sources serveur rattachées à la session et conserve l'état
et la provenance de chaque champ; aucune identité de compte n'est substituée
à une valeur manquante.

Le brief demande d'arrêter la partie affectée et de nommer la limite si une
archive, pièce jointe, ressource ou contrainte ne peut pas être lue ou utilisée.
Pour reprendre un PDF, l'IA repart du paquet original, conserve ses fichiers
sources, puis modifie uniquement le PDF de sortie. Elle ne modifie pas les
données source. La génération et l'inspection visuelle ne sont revendiquées
que si les outils disponibles les réalisent effectivement.

L'estimation de volume de tokens est non universelle : utiliser le tokenizer
du modèle identifié lorsqu'il est disponible; sinon, caractères UTF-8 / 4 est
une approximation grossière. Le compte et la méthode doivent accompagner
l'estimation. Le fournisseur et les tokens réellement consommés par une IA
externe restent inconnus au moment de l'export et ne doivent pas être décrits
comme mesurés.
## Empreinte de production et limites de mesure

La source commune à l'interface de confirmation et au JSON Markdown est
`apps/web/src/lib/reports/report-production-footprint.ts`, version
`report-production-footprint-v2`. Son unité fonctionnelle est une production
de rapport avec le même paquet d'entrée, la même configuration, les mêmes
frontières de composante, la même classe de preuve et la même unité pour toute
comparaison. Elle sépare préparation des données, génération Markdown,
production de cartes et d'images, génération CSV, compression ZIP, stockage,
transfert, inférence externe, outils externes et compilation du PDF final.
Les cartes et photos sont omises par le paquet v1; elles ne reçoivent donc pas
une consommation attribuée à un rendu inexistant.

Les unités canoniques de sortie sont `gCO₂e` et `mL`, avec `Wh` pour l'énergie.
Les conversions versionnées sont `kWh × 1 000 = Wh`,
`kWh × kgCO₂e/kWh × 1 000 = gCO₂e`, et
`kWh × L/kWh × 1 000 = mL`; `L × 1 000 = mL`. Une valeur d'eau directe
consommée sur site reste distincte de l'eau indirecte associée à l'électricité.
Le total reste partiel dès qu'une contribution nécessaire est inconnue. Aucun
inconnu ne devient zéro. Les contributions ne sont additionnées que lorsque
leurs frontières sont disjointes; les métriques fournisseur ne sont pas
additionnées aux outils ou à la compilation si elles les incluent déjà.

Les trois facteurs d'énergie d'inférence
`ai-inference-energy-scenario-*-v1` du registre scientifique, version
`2026.05-v1`, datés de mai 2026, restent des hypothèses conventionnelles en
`kWh/million_tokens`. Leurs valeurs basse, centrale et haute sont des scénarios
de sensibilité non calibrés, pas une moyenne mesurée ni un intervalle
probabiliste. Aucun facteur de conversion ne transforme un scénario en mesure.

Le protocole et le référentiel expérimental manuel sont détenus par
`apps/web/src/lib/reports/report-production-observation-reference.ts`.
Le format est `cleanmymap.report-production-observation`, schéma 2, jeu
`2026-12-28-v2`. La classe de preuve appartient à chaque métrique et comprend
`INSTRUMENTED_MEASUREMENT`, `PROVIDER_DECLARATION`, `CALCULATED_ESTIMATE`,
`CONVENTIONAL_ESTIMATE`, `AI_PRODUCED_ESTIMATE` et `UNKNOWN`. Une estimation
produite par une IA ne devient jamais une mesure et n'entre jamais dans les
statistiques. `UNKNOWN` exige une valeur nulle. Le jeu reste vide
(`INSUFFICIENT_DATA`) : le corpus REP-016 et son modèle `NOT_RUN` ne sont pas
des observations d'empreinte; aucune mesure de production de rapport n'a été
fournie et qualifiée.
L'interface et la projection Markdown gardent donc le scénario conventionnel
CleanMyMap et n'affichent ni moyenne, ni plage, ni effectif, ni date empirique.
Le socle Promptfoo déterministe sous
[`evals/report-ai-brief`](../../../../evals/report-ai-brief/README.md) utilise
uniquement des briefs et candidats fictifs avec le provider `echo`. Il calibre
les assertions de fidélité et de résistance aux injections, sans ajouter
d'observation au corpus REP-016 ni évaluer la qualité d'un modèle externe.

### Protocole expérimental du référentiel

Une entrée est ajoutée manuellement au tableau versionné après contrôle de la
configuration, des unités, des sources, de la frontière et de l'absence de
contenu privé. Ne pas ajouter de collecte automatique, de table distante, de
payload ou de texte provenant des rapports. Les configurations à documenter
couvrent le mode de rapport, les rubriques, le style, la langue, le fournisseur,
le modèle connu, le mode de raisonnement, les volumes d'entrée/sortie/cache et
raisonnement, ainsi que les outils effectivement utilisés. Les champs inconnus
restent `null` ou sont signalés dans les hypothèses; ils ne sont pas inférés.

Chaque métrique porte la composante, la valeur ou `null`, l'unité, la classe de
preuve, la frontière, la méthode, les hypothèses, les sources et la version.
La configuration conserve le SHA-256 du paquet et les versions de ressources,
sans enregistrer le contenu du rapport. La qualité `QUALIFIED` requiert une
source vérifiable, une méthode et une frontière explicites, des unités
cohérentes, une configuration identifiée et des inconnues signalées. Sinon,
l'entrée reste `UNQUALIFIED` et n'entre pas dans les statistiques. Les
déclarations fournisseur, calculs et estimations conventionnelles restent
dans leurs propres séries et ne sont pas fusionnés avec les mesures
instrumentées.

Le `comparisonKey` est une clé de série attribuée et révisée manuellement. Il
doit distinguer fournisseur, modèle, mode de raisonnement, configuration de
rapport, volumes ou tranche de volumes, outils, composante, frontière et
méthode. Les résumés séparent aussi métrique, unité et classe de preuve. Une
proximité de modèles ou de modes ne prouve pas leur équivalence : un
regroupement est une hypothèse documentée, versionnée et séparée jusqu'à
justification. Le résumé utilise seulement les entrées `QUALIFIED` ayant la
même clé, composante, métrique, unité et classe de preuve, avec une valeur
finie et non négative. Une unité différente rend la série inutilisable plutôt
que convertible implicitement.

Pour une série utilisable, le résumé expose l'effectif, la moyenne arithmétique,
la médiane, le minimum, le maximum et les dates extrêmes. P10/P90 utilisent la
méthode « nearest rank » seulement à partir de 10 observations comparables; ce
seuil est une règle d'affichage du référentiel, pas une garantie de précision
ou de représentativité. En dessous, les quantiles restent indisponibles. Avec
zéro observation qualifiée, le statut reste `INSUFFICIENT_DATA`. L'interface
n'affiche moyenne, plage, effectif et période que lorsqu'une série est
`AVAILABLE`; elle ne remplace le scénario conventionnel qu'après preuve de
comparabilité et décision de version explicite.

La préparation et la génération serveur du Markdown sont indiquées
`UNAVAILABLE` : CleanMyMap n'appelle aucun modèle et ne mesure pas l'énergie,
le CO₂e ou l'eau attribuables à la sérialisation d'un export. Le stockage, le
transfert, le CSV, le ZIP, les outils externes et la compilation PDF restent
des postes distincts sans valeur physique attribuable. Pour un PDF créé par
une IA externe, le fournisseur, le modèle, les tokens, la région d'inférence
et les outils ne sont pas connus lors de l'export. Le repli CMM donne
uniquement un scénario d'énergie IT normalisé par million de tokens. Le CO₂e
reste indisponible sans région physique, période et facteur électrique
compatible; l'eau directe reste indisponible sans consommation/WUE direct, et
l'eau indirecte sans facteur hydrique compatible avec l'électricité et la
région. Le total est `PARTIAL`, sans valeur, et aucun poste inconnu n'est
assimilé à zéro.

Le comparateur publié par Google pour un prompt textuel médian Gemini Apps
mesuré en mai 2025 (`0.24 Wh`, `0.03 gCO₂e`, `0.26 mL`) est une déclaration
chiffrée du fournisseur, distincte d'une mesure instrumentée par CleanMyMap.
Il sert de repère propre à ce service et à ce workload. Il ne décrit pas
l'export Markdown ni le PDF d'un fournisseur inconnu et n'entre pas dans un
total CleanMyMap.

La stratégie transversale de mesure, de confidentialité et de réévaluation des
outils d'observabilité IA est définie dans la [gouvernance des coûts de
plateforme](../../operations/platform-cost-governance.md#33-observabilit%C3%A9-ia-et-impacts-environnementaux).
Le suivi de métriques LLM serveur y reste conditionnel à l'apparition d'une
inférence serveur réellement déployée; les exports d'usage fournis par une
personne ou un fournisseur ne sont pas des mesures de requêtes CleanMyMap.

L'instruction demande au modèle externe d'identifier fournisseur, modèle,
tokens et outils, puis de séparer l'inférence des outils ou de la compilation
non déjà incluses. Elle lui demande une section finale « Empreinte
environnementale de la production du rapport », sans garantir que le modèle
suivra cette consigne.

## Confidentialité et intégrité

La route authentifie la demande, applique la limite API commune de 5 demandes
par fenêtre de 60 secondes définie dans
`report-export-quota-contract.ts`, valide l'admissibilité, renvoie
`private, no-store`, limite le fichier à 1 MiB et refuse tout dépassement sans
troncature. Les rôles serveur `admin` et `max` ont aussi un quota Markdown
indépendant de 10 exports par personne et par jour civil `Europe/Paris`. Les
autres rôles n'ont aucun quota journalier Markdown; le rate limit reste
appliqué. Le quota Markdown ne consomme jamais le quota PDF. Le Markdown
allowlisté exclut les notes libres, listes d'appel, médias privés, identifiants
Clerk, email, valeurs de scope privées et données d'administration. Les deux
noms de téléchargement sont stables et ne contiennent aucun identifiant
d'action.

Les règles anti-injection sont données dans le fichier, mais tout texte exporté
reste une donnée non fiable pour le destinataire. Il ne doit pas inventer de
chiffres, photos, événements, sources, témoignages, bénéfices ou conclusions.
Tout transfert ultérieur est une action de l'utilisateur soumise aux conditions
du service externe. Le contenu ne demande pas à l'IA de créer des ressources
absentes et ne fournit aucun détail d'action exclu par la sélection serveur.

## Owners runtime et tests

- Endpoint et résolution : `apps/web/src/app/api/reports/ai-export/route.ts`,
  `apps/web/src/app/api/reports/generations/route.input.ts`.
- Projection et composition Markdown :
  `apps/web/src/lib/reports/ai-markdown-export.ts` et
  `apps/web/src/lib/reports/report-ai-owner-context.ts`.
- Calculs, sélection et chapitres : builders existants,
  `apps/web/src/lib/reports/report-pdf-data.ts` et propriétaires des facteurs.
- Empreinte de production et observations :
  `apps/web/src/lib/reports/report-production-footprint.ts` et
  `apps/web/src/lib/reports/report-production-observation-reference.ts`.
- Tests directs : `apps/web/src/lib/reports/ai-markdown-export.test.ts`,
  `apps/web/src/lib/reports/report-production-observation-reference.test.ts`,
  `apps/web/src/app/api/reports/ai-export/route.test.ts`, plus tests des
  builders et consommateurs partagés.

Cette fiche est le contrat de format et de limites produit, pas une seconde
implémentation de la projection ou du moteur scientifique.

## Exemple de données autorisées — fixture fictive

> Toutes les valeurs, provenances et versions ci-dessous sont fictives et ne
> décrivent aucune action réelle.
## Données autorisées
```json
{
  "schema": "cleanmymap.ai-report-input",
  "schemaVersion": 8,
  "configuration": {
    "type": "single_action",
    "scopeKind": "single_action",
    "detailLevel": "default",
    "theme": "scientific",
    "presentationMode": "default",
    "visualStyle": "monochrome",
    "language": "fr",
    "modules": { "dataAndCartography": true, "transparencyAndMethods": true, "rawData": false, "detailedFiles": true },
    "period": { "id": "custom_range", "from": "2099-01-01", "to": "2099-01-31", "timeZone": "UTC" },
    "timeZone": "UTC",
    "filters": { "dataQuality": "all", "qualityGradeAtLeast": "any", "measureProvenance": "any", "validCoordinates": "any", "geometryProvenance": "any", "declarationOrigin": "any", "wasteKgMin": null, "wasteKgMax": null, "cigaretteButtsMin": null, "cigaretteButtsMax": null, "wasteCategory": "any", "exploitableGeometry": "any", "photographicEvidence": "any" }
  },
  "ownerContext": { "publicName": { "value": "Membre exemple", "status": "PUBLIC", "provenance": "profiles.public_name_mode" }, "progressionLevel": { "value": 2, "status": "AVAILABLE", "provenance": "progression_profiles.current_level" }, "generatedAt": { "value": "2099-02-01T10:00:00.000Z", "status": "SERVER_GENERATED", "provenance": "server_clock" } },
  "sources": { "status": "OBSERVED", "provenance": ["public.actions"] },
  "context": { "actionContexts": [{ "value": "citizen", "count": 1 }], "plannedObjectives": [{ "value": "nettoyage", "count": 1 }] },
  "execution": { "actionCount": 1, "completedActionCount": 1, "observedDateRange": { "from": "2099-01-15", "to": "2099-01-15" } },
  "wasteCategories": { "categories": [{ "key": "plastiqueKg", "label": "Plastique", "kg": 0, "actions": 1 }], "coveragePercent": 100 },
  "participation": [{ "id": "participation.volunteers.count", "value": 0, "unit": "personne", "status": "DECLARED", "provenance": ["declared_action_volunteers"], "coverage": { "known": 1, "total": 1 } }],
  "measurements": [
    { "id": "waste.mass", "value": null, "unit": "kg", "status": "UNKNOWN", "provenance": [], "coverage": { "known": 0, "total": 1 } },
    { "id": "cigarette_butts.count", "value": 0, "unit": "mégot", "status": "OBSERVED", "provenance": ["counted"], "coverage": { "known": 1, "total": 1 }, "versions": ["fixture-butts-v3"] }
  ],
  "analyses": [{ "id": "impact.co2_avoided", "value": 0, "unit": "kgCO2e", "status": "PROXY", "provenance": ["impact_proxy_config"], "versions": ["fixture-proxy-v3"], "factors": { "kgCO2ePerWasteKg": 0.4 } }],
  "methodology": {
    "proxyVersion": "fixture-proxy-v3",
    "qualityRulesVersion": "fixture-quality-v1",
    "massConversionVersions": ["fixture-butts-v3"],
    "wasteMeasurementMethods": [{ "method": "unknown", "count": 1 }],
    "proxyFactors": { "co2KgPerWasteKg": 0.4 },
    "proxySources": { "co2": "FIXTURE ONLY — source fictive" },
    "formulaIds": ["co2_avoided"]
  },
  "chapters": [{ "id": "resultats-terrain", "title": "Résultats terrain", "section": "résultats", "kpiIds": ["waste.mass", "cigarette_butts.count"] }],
  "limitations": ["Exemple entièrement fictif, sans observation réelle.", "Une valeur null avec le statut UNKNOWN signifie indisponible ou non mesurée ; elle ne vaut pas zéro."],
  "localization": { "status": "FR", "untranslatedFields": [] }
}
```
~~~~
