# CleanMyMap : objectifs mesurables et progression collective

> **Statut : `PLAN`, hors chantier P0 des rapports mono-action.** Ce document regroupe la proposition prospective d'objectifs persistants, de campagnes et de progression. Rien ici ne prouve que les tables, liens ou écrans proposés sont implémentés.
>
> **Source antérieure :** sections « Objectifs mesurables » et « Deuxième onglet » de `reports-parameters-and-objectives.md`. Les paramètres de sélection des données sont décrits séparément dans [reports-generation-parameters.md](./reports-generation-parameters.md).

## Décision de périmètre

- Un **objectif** est une cible configurée, datée, rattachée à un périmètre et comparée à une mesure réelle ; ce n'est **pas** une valeur de référence codée en dur dans un rapport.
- L'objectif ne remplace ni les mesures terrain, ni les KPI canoniques, ni la qualité de données.
- Le lot P0 doit pouvoir générer un rapport fiable depuis une action terminée et admissible **sans table `impact_goals`**, sans campagne, sans nouveau flux communautaire.
- L'ancien document [« Objectifs non pertinents »](../../pages_site/routes/03-cartographie-impact/reports/reports-objectifs-non-pertinents.md) écarte les cibles figées et l'introduction des objectifs configurables **dans un lot de fiabilisation sémantique**. Il ne justifie pas à lui seul une interdiction définitive du futur projet ; un nouveau lot requiert néanmoins une décision produit explicite.

## Prérequis avant le développement

1. Justifier un usage réel de suivi d'objectif collectif et définir son propriétaire métier.
2. Auditer les sources existantes pour utilisateurs, organisations, campagnes, groupes, actions, événements, gamification et mesures, sans créer de doublons.
3. Définir les autorisations serveur de création, édition, consultation et agrégation, ainsi que les règles de données personnelles et de visibilité.
4. Définir la métrique avec unité, période, périmètre, provenance, limites et règle pour les valeurs absentes ou partiellement couvertes.
5. Décider où exposer les objectifs. La page `/reports` possède actuellement **Génération** et **Analyse** : ces onglets ne doivent pas être remplacés implicitement par la proposition ancienne de « deuxième onglet Objectifs & progression ».

## Spécification prospective des objectifs mesurables

### Principes : Logique d’objectifs

Les objectifs mesurables constituent une logique métier distincte des paramètres de génération.

Ils ne servent pas à décider quelles données existent, mais à définir **une cible à atteindre**, puis à comparer les résultats réels à cette cible.

Cette logique doit pouvoir être reliée à :

- la génération de rapports ;
- la gamification ;
- les campagnes et programmes ;
- les groupes de discussion communautaire ;
- les actions et événements associés.

---

### Principe

Un objectif doit être défini sur un périmètre métier explicite :

```text
Objectif
+ période
+ territoire
+ organisation
+ campagne ou groupe
+ métrique cible
+ valeur cible
```

Exemple :

```text
Objectif :
Collecter 1 000 kg de déchets

Période :
01/01/2026 → 31/12/2026

Organisation :
CleanMyMap

Campagne :
Programme dépollution 2026

Territoire :
Île-de-France
```

Le système calcule ensuite l’avancement à partir des données canoniques.

---

### Types d’objectifs proposés

| Objectif | Exemple |
|---|---|
| Nombre d’actions | réaliser 40 actions |
| Masse collectée | collecter 1 000 kg |
| Nombre de mégots | retirer 500 000 mégots |
| Nombre de bénévoles | mobiliser 1 500 bénévoles |
| Nombre de participants uniques | mobiliser 500 personnes différentes |
| Nouveaux bénévoles | recruter 200 primo-participants |
| Bénévoles récurrents | atteindre 100 bénévoles ayant participé à au moins 2 actions |
| Temps bénévole | atteindre 2 000 heures d’engagement |
| Territoires couverts | intervenir dans 15 communes |
| Signalements traités | résoudre 500 signalements |
| Taux de résolution | résoudre 80 % des signalements ciblés |
| Distance parcourue | couvrir 500 km de terrain |
| Surface couverte | traiter 1 000 000 m² si la mesure devient canonique |
| Événements organisés | organiser 20 événements |
| Participation événementielle | atteindre 1 000 présences réelles |
| Qualité des données | atteindre 95 % d’actions sans anomalie bloquante |

Les objectifs doivent conserver la distinction entre données mesurées, dérivées, estimées et indisponibles.

---

### Stockage recommandé

Les objectifs ne doivent pas être stockés dans le payload d’un rapport.

Ils doivent être des objets métier persistants.

Structure conceptuelle :

```text
impact_goals
- id
- title
- description
- metric_type
- target_value
- unit
- start_date
- end_date
- territory_scope
- organization_id
- campaign_id
- created_by
- status
- created_at
- updated_at
```

Relations possibles :

```text
goal_campaigns
goal_organizations
goal_community_groups
goal_actions
```

Le modèle exact devra être décidé après audit des entités existantes afin d’éviter toute duplication.

---

### Lien avec les campagnes

Une campagne peut porter plusieurs objectifs.

Exemple :

```text
Programme mégots — Paris 15

Objectifs :
- 100 actions
- 250 000 mégots retirés
- 500 bénévoles mobilisés
- 80 % des signalements ciblés résolus
```

Le rapport de campagne doit pouvoir présenter automatiquement l’avancement de ces objectifs.

---

### Lien avec la gamification

Les objectifs doivent pouvoir devenir des défis collectifs sans créer une seconde logique de calcul.

Principe :

```text
objectif métier canonique
        ↓
calcul d’avancement
        ↓
gamification
```

La gamification peut utiliser l’avancement pour :

- afficher une jauge collective ;
- déclencher des paliers ;
- attribuer des badges ;
- attribuer des récompenses ou XP lorsque les règles existantes le permettent ;
- créer des défis temporaires ;
- célébrer l’atteinte d’un objectif ;
- comparer la contribution individuelle au résultat collectif sans modifier la donnée source.

#### Invariant

Les règles de gamification ne doivent jamais devenir la source de vérité des métriques d’impact.

Elles consomment les mêmes métriques canoniques que les rapports.

---

### Lien avec les groupes de discussion communautaire

Un objectif doit pouvoir être associé à un groupe ou canal communautaire.

Exemple :

```text
Groupe :
Défi mégots — Paris 15

Objectif :
250 000 mégots retirés avant le 31 décembre

Progression :
187 420 / 250 000
```

Le groupe peut afficher automatiquement :

- la cible ;
- l’avancement ;
- les dernières actions contributrices ;
- les nouveaux paliers atteints ;
- les événements liés ;
- les prochains besoins ;
- les annonces de réussite.

#### Principe d’architecture

Le groupe communautaire ne calcule pas lui-même l’objectif.

Il consomme le même service d’avancement que :

- `/reports` ;
- la gamification ;
- les pages de campagne ;
- les éventuelles notifications.

---


## Présentation produit future : emplacement à arbitrer

La proposition historique plaçait « Rapports d’impact » et « Objectifs & progression » dans deux onglets. Elle omettait cependant l'onglet **Analyse** effectivement présent dans `/reports`. Cette composition à deux onglets ne doit donc pas être appliquée telle quelle.

Possibilités à évaluer après vérification des usages : un troisième onglet `Objectifs & progression` dans `/reports`, ou une surface dédiée reliée aux campagnes et aux groupes. Aucune route supplémentaire ni navigation définitive n'est décidée ici.

### Fonctionnalités attendues pour une future surface « Objectifs & progression »

La surface future sera dédiée à la création et au suivi d’objectifs mesurables. Son emplacement n’est pas décidé.

Fonctions cibles :

- créer un objectif ;
- choisir sa métrique ;
- définir sa valeur cible ;
- définir son unité ;
- choisir sa période ;
- définir son territoire ;
- l’associer à une organisation ;
- l’associer à une campagne ;
- l’associer à un groupe communautaire ;
- suivre sa progression ;
- voir les actions qui contribuent à l’objectif ;
- voir les événements qui contribuent à l’objectif ;
- voir les paliers de gamification associés ;
- visualiser les objectifs atteints, actifs, en retard ou archivés.

---


### Vue synthétique proposée

Chaque objectif peut être affiché sous forme de carte :

```text
Programme mégots — Paris 15

187 420 / 250 000 mégots
74,9 %

Échéance : 31/12/2026

[Voir le détail]
```

Une carte peut également afficher :

- état : en avance / dans le rythme / en retard / atteint ;
- contribution des dernières actions ;
- nombre de contributeurs ;
- campagne associée ;
- groupe communautaire associé.

---

### États d’un objectif

États proposés :

```text
draft
active
completed
paused
cancelled
archived
```

Un objectif ne doit être considéré comme atteint que par le calcul canonique de sa métrique.

---

### Progression

La progression doit être déterministe :

```text
progress = valeur comparable et admissible du périmètre / valeur cible
```

avec gestion explicite :

- des unités ;
- de la période ;
- du périmètre ;
- de la provenance des données ;
- des valeurs indisponibles ;
- des données estimées ;
- des limites méthodologiques.

Aucun objectif ne doit transformer une donnée manquante en zéro si le modèle canonique considère la donnée comme indisponible.

---

## Extensions prospectives des contributions environnementales

**Statut `PLAN / PROPOSITION`.** Ces extensions restent à arbitrer. Les variantes
d'autorisation, le mécénat et les pilotes sont `CONDITIONAL`. Les exemples
ci-dessous sont hypothétiques et ne prouvent aucun partenariat, versement ou
résultat environnemental. Le socle est décrit par
[ENG-14](../../specs/empreinte-ia/ENGAGEMENTS_IA_ORGANISATIONS/ENG-14_BILANS.md),
[ENG-15](../../specs/empreinte-ia/ENGAGEMENTS_IA_ORGANISATIONS/ENG-15_COLLECTES.md)
et [ENG-16](../../specs/empreinte-ia/ENGAGEMENTS_IA_ORGANISATIONS/ENG-16_CONTRIBUTIONS.md).
Les objectifs d'équivalence de l'empreinte IA constituent le premier usage
prévu. Les propositions suivantes ne modifient pas le périmètre des lots
ENG-14/15 et ne demandent aucune table, route ou permission anticipée.

### Deux modes de suivi

| Mode | Règle |
|---|---|
| Suivi statistique non consommant | Un bilan annuel, une campagne opérationnelle ou une vue territoriale décrit les faits de son périmètre. Une action peut figurer dans plusieurs vues. Les consolidations physiques dédupliquent les actions et aucun solde n'est débité. |
| Affectation exclusive | Une quantité admissible est volontairement consacrée à une cible. Le solde disponible du propriétaire diminue du même montant et cette quantité ne peut plus alimenter une autre cible exclusive. |

Une campagne peut afficher les deux modes avec des libellés distincts. Ne pas
additionner leurs valeurs. Réafficher une affectation existante dans un bilan
ne crée aucun débit supplémentaire. Un rapport RSE ordinaire ne consomme aucun
solde.

### Quantités et provenance

| Projection | Signification et effet d'une affectation |
|---|---|
| Impact physique | Mesure canonique de l'action, inchangée par l'affectation. |
| Historique personnel | Quote-part des participations confirmées, conservée avec les reconnaissances terrain. |
| Historique organisationnel | Quote-part des collectes organisées ou coorganisées, distincte des apports externes. |
| Impact attribué | Quantités détenues après distribution et transferts autorisés. La mobilisation seule ne les modifie pas. |
| Impact mobilisé | Quantités affectées aux objectifs exclusifs. Augmente à hauteur de l'affectation valide. |
| Solde mobilisable | Quantités attribuées encore admissibles et non mobilisées. Diminue du montant affecté. |
| Progression des engagements | Quantités admissibles reçues par la cible exclusive, distinctes des statistiques d'activité. |

Conserver la provenance par source, métrique, propriétaire et révision.
La distribution de la quote-part entière d'un participant reste distincte
de l'utilisation éventuellement partielle de son solde. Pour chaque source
et métrique, allocations effectives + reliquat non attribué = quantité
admissible. Pour chaque propriétaire, mobilisé + disponible = quantité
attribuée admissible, sans double affectation.

Exemple hypothétique pour une association, en masse hors mégots. Son
historique organisé de 1 200 kg reste inchangé après distribution et apports
externes aboutissant à 1 000 kg attribués.

| Destination | Quantité |
|---|---:|
| Objectif IA | 300 kg |
| Campagne solidaire | 200 kg |
| Engagement RSE volontaire | 150 kg |
| Programme de mécénat distinct | 100 kg |
| Disponible | 250 kg |
| Total attribué | 1 000 kg |

Les 750 kg mobilisés ne peuvent alimenter une autre cible exclusive. Les
actions sources restent visibles dans les rapports opérationnels autorisés.

### Extensions proposées

#### P1 — Campagnes environnementales solidaires

Un porteur habilité pourrait ouvrir une campagne à des contributions de
collectes externes. Exemples hypothétiques, un million de mégots en 2027,
dix tonnes hors mégots, une campagne universitaire commune ou la protection
des océans. Le parcours envisagé présente cible, période, porteur, périmètre
et conditions, puis permet de sélectionner un solde admissible, confirmer
l'affectation et suivre sa progression avec une confirmation traçable.
Une contribution depuis Lyon à une campagne parisienne reste une collecte
réalisée à Lyon.

Réutiliser les engagements et les campagnes organisationnelles
(`organization_campaigns`) décrites dans le
[contrat des organisations](../enterprise-organizations-CURRENT.md).
Deux variantes restent à arbitrer. Un apport préalable peut créditer le solde
du porteur, dont le responsable habilité le mobilise ensuite. Une affectation
directe volontaire vers une campagne ouverte débite le solde de l'émetteur
sans créditer le solde libre du porteur. Cette seconde variante exige un
contrat futur d'autorisation entre propriétaires. Ne jamais comptabiliser
les deux chemins pour la même quantité.

#### P1 — Soutien numérique aux associations

Un bénévole pourrait conserver son historique de participation et les
récompenses terrain tout en apportant sa quote-part entière à une structure
admissible, organisatrice ou tierce, sous réserve de ses droits de réception.
Une structure sans espace conserve son historique collectif et ses attributions
réservées à son identité. Elle ne reçoit pas de nouveaux apports individuels
hors contrat autorisé. Le porteur peut présenter les apports reçus, les
quantités mobilisées et les projets soutenus avec leur provenance.

#### P1 — Attestations numériques de contribution

Un relevé ou une attestation d'affectation pourrait préciser le propriétaire,
la période, la nature des activités, l'historique, les affectations actives
par type, la date de génération, la provenance, la qualification des données
et le caractère historique ou courant du document. Exemple hypothétique pour
un bénévole, sous réserve que l'affectation directe soit autorisée et qu'aucune
autre part ne reste non distribuée.

| Indicateur | Valeur |
|---|---:|
| Historique personnel | 150 kg |
| Quotes-parts apportées à des associations | 60 kg |
| Quantité attribuée personnellement | 90 kg |
| Mobilisée pour une campagne | 30 kg |
| Mobilisée pour l'objectif IA | 40 kg |
| Disponible | 20 kg |

Réutiliser les PDF historiques et liens de partage révocables des rapports
si leurs contrats le permettent. Séparer l'instantané du statut actuel de
validité des sources. Le document ne crée aucun crédit et ne déplace aucune
quantité. Le partage exclut présences, estimations IA, affiliations, preuves
privées et identifiants techniques non nécessaires. Aucun label de certification
indépendante, reçu fiscal ou attestation de neutralité n'est présumé.

#### P2 — Défis coopératifs interstructures

Associations, entreprises, collectifs et établissements pourraient partager
une cible sans classement individuel ni rassemblement physique obligatoire.
Réutiliser campagnes et engagements pour les jalons et retours de progression.
Une action coorganisée compte une fois dans le total physique, tandis que les
affectations suivent les allocations effectives.

#### P2 — Engagements RSE annuels

Une entreprise pourrait suivre collectes, apports reçus et engagements
volontaires annuels ou pluriannuels. Les KPI historiques restent non
consommants. Une cible exclusive volontaire utilise le solde attribué. Les
vues par établissement, campagne et période respectent les permissions et
dédupliquent les consolidations entre sites. Les bilans RSE existants restent
distincts d'une certification ESG, d'une conformité CSRD automatique ou d'un
crédit réglementaire.

#### P2 — Programmes pédagogiques

Un établissement ou porteur habilité pourrait proposer un programme de
sensibilisation soutenu par des contributions. Quantités consacrées, ateliers
réalisés et participants aux ateliers restent trois indicateurs distincts.
Aucune conversion automatique de kilogrammes en heures d'enseignement ou en
élèves sensibilisés. Privilégier les projections collectives minimisées,
sans données nominatives de mineurs ni nouveau type de compte scolaire anticipé.

#### P2 — Engagements environnementaux événementiels

Un festival, une course ou un événement associatif pourrait porter une
campagne volontaire. Présenter séparément les collectes autour du site et
les apports externes. L'organisation de l'événement, les collectes et les
engagements restent des faits distincts. Aucune compensation de l'événement
ni collecte sur place ne peut être déduite des apports externes.

#### P3 — Mécénat environnemental participatif (CONDITIONAL)

Un partenaire pourrait s'engager à financer un projet selon les réalisations
admissibles d'une campagne. Exemple entièrement hypothétique, 2 EUR par kg
hors mégots consacré à la campagne, plafonné à 5 000 EUR.

```text
Montant déclenché = min(plafond, taux contractuel × quantité admissible)
```

Pour une cible de 2 500 kg et 1 800 kg admissibles, la progression est de
72 % et le montant théorique déclenché de 3 600 EUR. Le montant effectivement
versé reste inconnu sans preuve adaptée. Le taux décrit une condition de
financement. Il ne représente ni un prix des déchets, ni un facteur physique,
ni la valeur monétaire d'une quote-part. Le bénévole ne vend rien, ne reçoit
aucun paiement et n'acquiert aucune créance. Le financeur peut déclarer son
soutien documenté sans s'attribuer le résultat physique.

- Un mécénat indépendant auquel une quantité est consacrée consomme le solde
  comme toute affectation exclusive.
- Si un partenaire finance une campagne existante selon sa progression, le
  montant dérive de cette progression canonique. Aucun second débit ni seconde
  revendication de masse. Le financement reste une métrique distincte en EUR.

Définir financeur, bénéficiaire, période, métriques admissibles, plafond,
conditions écrites, corrections, preuves et accord du partenaire. Distinguer
prévu, engagé, déclenché selon les conditions, versé et justifié. Une correction
de collecte n'efface pas un versement effectué. Traiter les écarts selon les
conditions convenues. Examiner la faisabilité juridique et financière avant
un pilote. Réutiliser les contrats pertinents d'ENG-16 et le domaine de
financement approprié sans détourner les flux destinés à CleanMyMap. Aucun
encaissement automatique, intermédiaire de paiement ou avantage fiscal présumé.

### Architecture, sécurité et limites

Réutiliser le futur moteur commun de distribution des quotes-parts et de
mobilisation des soldes pour les cibles exclusives. Éviter un moteur ou des
tables propres à chaque type d'objectif. Les rapports, campagnes, attestations
et vues communautaires lisent les projections canoniques avec leurs droits.

Seul le propriétaire ou son responsable habilité peut mobiliser son solde.
Une adhésion à un engagement ne donne aucun droit de gestion. Une affectation
externe future exige une campagne ouverte et une autorisation explicite.
Vérifier les droits côté serveur et appliquer RLS et grants. Aucun agrégat
ne doit révéler une action privée ou des données nominatives sans droit.
Un retrait de publication ne supprime pas automatiquement les données internes
encore valides.

Une correction, récupération ou annulation de source réconcilie les
affectations concernées en conservant les historiques valides et les identités
logiques. Une révocation restitue uniquement le disponible encore admissible.
Prévoir audit minimisé et notifications sans bloquer injustement le droit du
participant. Une révision ou un rattachement multiple ne crée aucune seconde
source.

Seules les unités additives compatibles sont mobilisables. Séparer masses hors
mégots, mégots et autres unités. Une durée d'action ne prouve pas les heures
individuelles. Actions, personnes uniques, territoires et ratios relèvent de
projections dédiées. Conserver couverture, méthode, statut de mesure et valeurs
NA. Aucun bénéfice hydrique ou énergétique, crédit carbone ou compensation
climatique ne peut être déduit sans démonstration. Exclure monnaies d'impact,
jetons échangeables, NFT, marketplaces, revente de quotes-parts et conversions
monétaires automatiques.

### Présentation et gamification

Après une synchronisation réussie, l’enrichissement des ventilations reste
facultatif. Si sa lecture échoue ou si les références sont incompatibles,
l’API conserve le résultat de la mutation et renvoie les ventilations concernées
à `null`, affichées `NA`. Une lecture ultérieure peut les rétablir. Les refus
d’autorisation et conflits de la synchronisation restent des erreurs. La lecture
des ventilations ne déclenche aucune nouvelle affectation.

Afficher séparément historique, attribué, disponible et mobilisé. Présenter
sur la campagne le porteur, la cible, la période, les conditions, l'origine
des contributions et les quantités effectivement affectées. La confirmation
indique le débit et le restant. Les valeurs prévisionnelles, incomplètes ou
indisponibles restent qualifiées comme telles.

Le [moteur de gamification](../gamification/GAMIFICATION_ENGINE.md) et la
[doctrine non compétitive](../../product/gamification-non-competitive.md)
restent les références. Esprit collectif reconnaît une décision personnelle
explicite et positive. Coopération interstructures reconnaît l'action admissible
avec deux structures contributives canoniques. Première mobilisation et
Engagement réalisé sont des indications contextuelles. Les paliers 25/50/75/100 % sont
réversibles. Aucun point par kg, bonus lié à l'argent, classement des dons ou
récompense pour fractionnements, transferts et révocations répétés. Aucune
reconnaissance ne rend publiques des données privées.

### Roadmap conditionnelle et réception future

| Ordre | Chantier | Condition d'ouverture et décision |
|---|---|---|
| P0 | Réception ENG-14/15 et gamification associée | Démontrer la cohérence des distributions, soldes, affectations et historiques. |
| P1 | Campagne solidaire pilote et soutien associatif | Porteur identifié, usage réel et accord sur le mode d'affectation. Vérifier calcul et autorisations avec une campagne existante. |
| P1 | Relevé ou attestation | Provenance, partage et révocation fiables, document compréhensible sans double attribution. |
| P2 | Défis interstructures, RSE, pédagogie, événement | Retour du pilote et demande documentée, réutilisation du socle. |
| P3 | Mécénat participatif | Partenaire et projet identifiés, conditions écrites et faisabilité examinée, plafond et preuve de versement. |

Préparer pour chaque lot des scénarios de réception couvrant la même action
dans deux rapports non consommants, le refus d'une seconde affectation,
les apports hors territoire, les deux chemins de contribution, les comptes
multi-organisations, les annulations et récupérations concurrentes, les
révisions des objectifs et attestations, le plafond de mécénat, la distinction
engagement financier/versement, la perte d'autorisation et les badges non
dupliqués. Les preuves transactionnelles et de persistance restent distinctes
des tests de calcul et d'affichage.

Cette roadmap reste conditionnelle. L'intérêt utilisateur, la couverture des
données et la charge opérationnelle restent à éprouver. Aucun lancement,
partenariat ni financement n'est acquis.

## Architecture logique cible

```text
Sources canoniques d'actions et de participations
                  │
                  ▼
          Métriques dérivées
                  │
                  ▼
    Objectif métier persistant (futur)
          │        │         │
          ▼        ▼         ▼
       Rapports  Communauté  Gamification
```

L'interface `/reports` conserve ses onglets `Génération` et `Analyse` tant qu'aucune décision de navigation distincte n'est validée.

## Invariants

1. Les objectifs sont des objets métier distincts des filtres de rapport et des snapshots PDF.
2. Une seule source canonique fournit chaque métrique. Les vues communautaires et la gamification la consomment sans recalcul concurrent.
3. L'état `atteint` exige une mesure admissible et comparable, sur la période et le périmètre de l'objectif.
4. Le rapport ne fabrique jamais un zéro, un nombre de participants uniques ou une performance lorsque les données sont absentes, tronquées ou incohérentes.
5. Une division de progression n'est calculable que si la valeur cible est strictement positive et que les unités sont compatibles. Sinon la progression est indisponible, et non égale à 0 %.
6. Les nouveaux liens vers groupes, campagnes et structures passent par leurs propriétaires canoniques et leur AuthZ serveur.
7. Une éventuelle place des objectifs dans la navigation reste une décision UX distincte ; ne pas effacer l'onglet Analyse existant.
8. Les tables et relations esquissées ci-dessus restent des hypothèses d'architecture jusqu'à l'audit et la décision d'intégration.

## Condition de lancement d'un lot ultérieur

Ouvrir ce chantier seulement après démonstration du parcours d'action, de la génération fiable et de la relecture historique du rapport. Le lot devra produire un contrat de données vérifié, un cas d'usage pilote, un contrôle d'AuthZ et un calcul de progression testable avant tout changement d'interface.

## ENG-16 — Contrat intégré au bilan

Les contributions sont déclarées dans leur périmètre personnel ou organisationnel autorisé. Une identité canonique possède un seul bénéficiaire et au plus une affectation à une version d’objectif. Une correction libère l’affectation précédente. Un transfert autorisé révoque l’affectation et conserve les versions dans leur périmètre historique. Les requêtes répétées réutilisent leur résultat et les références d’activité identiques sont exclusives lorsqu’elles sont fournies.

Les actions du catalogue conservent leurs quantités, unités, temps et jalons. Les états prévu, déclaré, documenté et annulé restent distincts. Le statut vérifié est réservé à une preuve et une autorité indépendantes. Le parcours de déclaration ne confère aucun statut vérifié. Les références privées de justificatifs sont accessibles à leur auteur selon le périmètre courant et sont masquées aux autres gestionnaires.

Un versement déclaré utilise les unités monétaires mineures de sa devise. Une référence tarifaire compatible, datée et versionnée permet une équivalence conventionnelle de comparaison pour un objectif volontaire. Le tarif historique est conservé lors d’une correction du même projet et de la même devise. Sans tarif compatible, seul le montant est suivi. Les projets restent des alternatives budgétaires. Aucun bénéfice physique, retrait certifié, paiement ou neutralité climatique ne découle du versement. Les scénarios conditionnels de collecte restent séparés de la progression admissible et de l’empreinte historique.


## Présentation et rapports privés

Les bilans affichent les quantités physiques attribuées, mobilisées et mobilisables avec leur couverture. Les nouveaux rapports RSE privés peuvent conserver un chapitre des objectifs de l’organisation entière à la génération. Les scopes établissement et campagne ne reçoivent aucun objectif global sans association explicite. Le PDF et le CSV utilisent le même snapshot de génération. Les rapports historiques restent inchangés.

Le chapitre utilise le contrat de réconciliation physique commun aux bilans. Les sources historiques inéligibles ne contribuent pas aux quantités actives, quel que soit leur nombre. Si les sources ou la progression ne respectent pas ce contrat, les quantités physiques sont signalées indisponibles dans les deux exports et les autres indicateurs restent disponibles.
