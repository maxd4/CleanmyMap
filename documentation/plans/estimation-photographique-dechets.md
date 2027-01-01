# Pilote d’estimation photographique des déchets

**Statut : `PLAN` — ACT-004 / A1.** Cette fiche est l’unique cadrage du
pilote. Elle ne décrit pas une capacité disponible et n’autorise ni
l’implémentation, ni l’activation, ni un appel à un modèle. Le garde-fou
runtime reste `ACTION_VISION_ESTIMATION_ENABLED = false` ; les photos ne
complètent et ne modifient aucune valeur du bilan.

## Portée et limites de mesure

Le pilote futur pourrait proposer, à la demande explicite d’une personne
autorisée, **une seule estimation facultative de masse en kg des déchets hors
mégots** à partir d’au plus trois photos, plafonnées à 5 Mo chacune. Ce
plafond reprend le contrat de préparation des photos d’action décrit dans la
[fiche `/actions/new`](../pages_site/routes/02-agir/actions-new/actions-new-README.md).
Le parcours photo actuel ne déclenche pas d’analyse.

Le contexte peut préciser la présence de sacs, leur remplissage, un récipient,
la matière ou une échelle. Ces déclarations aident à interpréter une image,
mais ne prouvent pas la masse. Un sac opaque sans mesure complémentaire ne
permet pas une masse fiable : le résultat doit s’abstenir. Plusieurs lots
distincts doivent rester séparés. Les images exactes ou quasi identiques sont
repérées afin d’éviter leur double comptage ; une photo ne doit pas être
réutilisée comme preuve de plusieurs lots sans distinction explicite.

La sortie future se limiterait à une valeur de masse proposée, à la méthode et
aux limites observables, à un indicateur qualitatif de suffisance de preuve de
0 à 5 **non calibré** et à une abstention explicite. Cet indicateur ne serait
ni une probabilité, ni une précision statistique, ni une confiance calibrée.
Une personne doit vérifier et accepter toute valeur avant sa persistance ou
tout impact en aval. Le résultat ne remplace jamais la saisie réellement
donnée ou mesurée.

**Interdiction absolue :** aucune estimation visuelle ou par IA du nombre, de
la masse ou du volume de mégots. Les comptages, pesées et volumes effectivement
déclarés restent séparés de l’estimation de masse hors mégots. Leurs
conversions canoniques et leur provenance restent celles des contrats Actions
et du [protocole scientifique](../product/SCIENTIFIC_PROTOCOL.md) ; aucune
conversion ou mesure n’est redéfinie ici.

## Évaluation avant toute décision d’activation

L’évaluation requiert un corpus constitué avec consentement explicite et une
référence de pesée pour les déchets hors mégots. Si les mégots ne peuvent pas
être séparés de la pesée, l’échantillon est exclu de cette cible ou marqué
comme non comparable ; aucune masse de mégots n’est inférée. Les lots ou
événements, et non les images seules, sont séparés entre développement et
évaluation afin que des vues du même lot ne se retrouvent pas des deux côtés.

Le protocole doit enregistrer, pour chaque lot admissible, la masse de
référence, son protocole et sa provenance, les photos et leur qualité, le
contexte déclaré, les doublons, les lots multiples, la proposition éventuelle
et l’abstention. Les résultats rapportent au minimum :

- l’erreur absolue moyenne en kg et le biais signé, globalement et par strates
  de qualité d’image, de contenant, de contexte et de masse lorsque
  l’effectif le permet ;
- la calibration de l’erreur et de l’indicateur 0–5, uniquement si un protocole
  de calibration est ensuite défini ;
- la couverture et le taux d’abstention, avec l’erreur observée selon la
  couverture retenue ;
- les résultats sur flou, occultation, éclairage, échelle absente, sacs
  opaques, doublons, plusieurs lots et contexte contradictoire.

Aucune valeur de performance n’est présumée. Avant un test aveugle, les owners
Actions et scientifique doivent fixer les limites acceptables d’erreur et de
biais, les strates indispensables, la couverture minimale et la règle
d’abstention. Sans corpus consenti, seuils préenregistrés et résultats
conformes sur le jeu aveugle, le pilote ne peut pas passer à une décision
d’activation.

## Architecture à étudier, sans activation

Toute proposition ultérieure devra réutiliser les owners existants des photos
d’action et de leur provenance ; elle ne doit pas introduire de table,
stockage ou moteur concurrent par défaut. La frontière à recevoir est le
contrat de provenance ACT-020 : **ce plan reste à compléter à cette frontière
avant qu’il puisse servir de spécification d’implémentation**. Aucun statut de
provenance, persistance, export ou attribution de valeur ne peut être anticipé
ici.

Les exigences futures à valider avec ces owners sont :

- invocation explicite depuis un parcours authentifié, contrôles AuthN,
  AuthZ, ownership et RLS ; aucune analyse déclenchée par sélection, upload,
  enregistrement ou relecture d’une photo ;
- photos privées isolées du fournisseur et des autres utilisateurs, avec
  rétention et suppression définies ; logs minimisés et entraînement désactivé
  par défaut ;
- idempotence et cache bornés par identité d’entrée, méthode et version,
  sans réutilisation d’un résultat périmé après modification des photos ou du
  contexte ; quotas atomiques par utilisateur et ressource, et limite dure
  d’appels, de tokens et de dépenses avant toute invocation ;
- délais d’attente, nombre de tentatives et charge maximale bornés, erreurs
  explicites et abstention plutôt qu’une valeur inventée.

Un benchmark API et local devra comparer, sur les mêmes données autorisées, la
qualité, la latence, le coût réellement mesuré, les tokens, la confidentialité
et la robustesse. Aucun fournisseur, prix, empreinte ou avantage n’est choisi
ou affirmé dans ce plan. Les résultats et leurs conditions devront être
documentés avant toute proposition d’architecture retenue.

## Dépendances et portes de décision

1. Recevoir et appliquer le contrat de provenance ACT-020 aux entrées, sorties
   et éventuelle persistance ; maintenir le pilote désactivé jusque-là.
2. Faire approuver par les owners Actions, scientifique et sécurité le corpus,
   le consentement, les références de pesée, les seuils et les règles de
   rétention.
3. Exécuter le benchmark et l’évaluation aveugle selon ce protocole, sans
   exposer de photos privées ni modifier de données d’action.
4. Soumettre une décision distincte d’architecture et d’activation après
   examen des preuves. Ce PLAN ne vaut pas cette autorisation.

## Owners et état actuel

- Cartographie et prédiction de pollution, chantier 04 : [index des chantiers
  fonctionnels](../product/index-chantiers-fonctionnels.md).
- Itinéraires intelligents et sciences participatives, chantier 05 :
  [calibration scientifique du planner](./calibration-scientifique-planner.md).
- Empreinte environnementale de l’IA, chantier 11 : [index des chantiers
  fonctionnels](../product/index-chantiers-fonctionnels.md).
- Parcours et contrat actuel des photos d’action : [fiche
  `/actions/new`](../pages_site/routes/02-agir/actions-new/actions-new-README.md).

Ces liens désignent les owners à coordonner ; ils ne déplacent pas dans leurs
contrats le périmètre de ce pilote. L’état `CURRENT` reste inchangé : aucune
estimation n’est affichée ou injectée dans le formulaire actif.
