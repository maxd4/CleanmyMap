# Déclarations d'accessibilité et d'inclusion — GOUVERNANCE / NON ACTIVÉ

## État

**NON ACTIVÉ — aucune déclaration de handicap ou d'insertion n'est demandée,
enregistrée, partagée ou calculée par le produit.** La rubrique Réglages
présente cet état et renvoie vers les bilans individuels indépendamment de
toute déclaration. Ce document est une évaluation préalable du projet de
traitement, pas une base légale approuvée ni une AIPD achevée.

L'éditeur identifié dans la politique de confidentialité est une personne
physique éditant le service à titre non professionnel. Le dépôt ne contient
pas d'approbation DPO/juridique de ce nouveau traitement, de base légale
documentée, de durée de conservation définie ni de décision de gouvernance sur
les mineurs. Ces éléments interdisent l'activation de collecte, de partage et
de statistiques nominatives ou agrégées.

## Données envisagées et nécessité à justifier

Le projet de réglages porte sur trois indicateurs facultatifs, indépendants et
cumulables : situation de handicap, parcours d'insertion professionnelle et
parcours d'insertion sociale. Ils ne doivent pas avoir de valeur par défaut,
ne nécessitent aucun justificatif et ne doivent jamais être inférés depuis une
participation, un profil, une demande d'aide ou une action. Aucune déclaration
ne doit créer un besoin d'accessibilité opérationnel.

La déclaration de handicap est susceptible de révéler des données concernant
la santé et doit être traitée comme une catégorie particulière tant qu'une
analyse juridique documentée n'établit pas le contraire. Les deux déclarations
d'insertion ne sont pas automatiquement des catégories de l'article 9 du RGPD,
mais demeurent des données personnelles présentant un risque de stigmatisation
et de discrimination. La mise en relation avec l'identité, les participations
et les heures augmente les risques d'atteinte et de réidentification.

La nécessité de chacun des trois indicateurs doit être démontrée pour une
finalité distincte. À évaluer avec le responsable de traitement :

| Finalité envisagée | Données minimales candidates | Décision nécessaire avant activation |
| --- | --- | --- |
| Permettre au bénévole de choisir une déclaration | Trois booléens nullable, identité canonique, version et horodatage du consentement à l'enregistrement | Démontrer que chaque champ sert effectivement au service et fixer une durée |
| Autoriser un accompagnement pour une action donnée | Identifiant du bénévole, de l'action, catégories expressément partagées, version et période de validité | Définir les destinataires habilités par action, l'expiration et une révocation immédiate |
| Produire des indicateurs de pilotage | Compteurs agrégés de personnes uniques, participations vérifiées et heures réellement enregistrées | Définir périmètre, source, déduplication et suppression des petites cellules sans publier de valeur réidentifiante |

Le consentement à l'enregistrement et l'autorisation de partage doivent rester
distincts. Le retrait de l'un ne peut pas être bloqué par l'autre. Le partage
doit être propre à une action, lisible par son titulaire, limité aux personnes
chargées de l'accompagnement qui ont une habilitation vérifiable et révoqué à
la fin de sa finalité. Aucun rôle `admin` général ne doit donner un accès
nominatif transversal. Un organisateur ne peut pas modifier la déclaration
personnelle d'un bénévole. Les besoins opérationnels propres à l'action
continuent d'utiliser `action_accessibility_support_requests`.

## Base légale, consentement et mineurs — À VALIDER

La base de l'article 6 du RGPD doit être choisie et justifiée par finalité. Si
la déclaration de handicap révèle une donnée de santé, il faut en plus établir
une exception applicable à l'article 9. Le consentement explicite prévu par
l'article 9(2)(a) peut être étudié, sans présumer qu'il est valide : caractère
libre, spécifique, éclairé, distinct, démontrable et révocable doivent être
évalués au regard du contexte d'accompagnement et de la possibilité de refuser
sans désavantage.

Les mesures du dépôt sur l'âge pour certains traitements facultatifs ne
constituent pas une règle universelle applicable à cette finalité. Avant tout
traitement concernant un mineur, déterminer le public admissible, la règle de
consentement, le rôle de l'autorité parentale, la vérification proportionnée et
les conséquences de l'accès/effacement lorsque la personne devient majeure.
Jusqu'à cette décision, aucune collecte ne peut être ouverte aux comptes dont
l'âge est inconnu ou inférieur au seuil applicable.

Les textes d'information préalables doivent préciser, dans un langage
accessible : responsable, données, chaque finalité et base, caractère
facultatif, destinataires par action, durée ou critères de conservation,
transferts applicables, droits, retrait, contact RGPD et conséquences
concrètes du refus. La présente note ne remplace pas ces textes.

## Accès, sécurité, conservation et droits

Si le traitement est approuvé, les données ne doivent résider que dans une
source privée dédiée, indexée par l'identifiant Clerk canonique. Elles sont
exclues de `public_profiles`, des métadonnées publiques Clerk, des JWT, des
projections publiques, des journaux, des PDF, des attestations et des exports
partageables. Les lectures serveur doivent contrôler l'identité du titulaire
ou l'autorisation explicite et active dans le contexte précis de l'action.

Les garanties requises comprennent RLS fail-closed, grants minimaux, routes
authentifiées et autorisées côté serveur, absence d'accès direct public,
audit sans valeur déclarée, révocation transactionnelle des partages et tests
inter-comptes négatifs. Les recherches et statistiques administratives doivent
être bornées à un périmètre territorial explicitement habilité et une finalité
documentée. La réduction des données rares doit être définie avant toute
publication ; le code ne doit pas inventer un seuil. Un administrateur général
seul ne suffit pas à autoriser l'identification.

La durée est **à fixer avant activation** pour chaque source et copie technique
inévitable : déclarations, traces de consentement, autorisations, sauvegardes,
exports et agrégats. La suppression de la déclaration doit supprimer ses
autorisations de partage et empêcher immédiatement tout nouvel accès. Le
parcours RGPD doit savoir accéder, rectifier, retirer le consentement, exporter
les données applicables et effacer les déclarations, sous réserve d'une
obligation légale documentée distincte. Ne pas conserver une copie dans chaque
registre d'action.

## AIPD et critères d'activation

La CNIL indique qu'une AIPD doit précéder un traitement susceptible de créer
un risque élevé. Le dépistage initial de ce projet relève plusieurs critères
potentiels : données sensibles/hautement personnelles, personnes vulnérables
ou mineurs possibles, rapprochement de jeux de données (déclarations et
participations) et échelle encore inconnue. Ce constat est une **inférence de
risque à confirmer**, pas une décision juridique définitive. Une AIPD complète
doit décrire le traitement, sa nécessité et sa proportionnalité, les risques,
les mesures, les risques résiduels et la validation formelle du responsable.
Le DPO doit être consulté s'il est désigné ; si un risque résiduel élevé
subsiste, examiner la consultation préalable de la CNIL.

L'activation est interdite jusqu'à approbation formelle des points suivants :

1. nécessité et finalité propre de chaque déclaration, bases des articles 6 et
   9, information et consentement valides ;
2. public admissible et règles de consentement pour mineurs ;
3. habilitations territoriales, accompagnateurs, périmètres et procédure de
   révocation ;
4. durée de conservation et effacement vérifiable, y compris les sauvegardes ;
5. analyse du risque/AIPD achevée et risques résiduels acceptés ;
6. agrégation, déduplication, définition des heures, seuil anti-réidentification
   et exclusion des inférences d'impact d'insertion ;
7. contrats API communs web/mobile, RLS/grants, droits RGPD et preuves de
   tests PostgreSQL éphémères positifs et négatifs ;
8. mise à jour et validation des informations juridiques publiques.

## Références officielles

- [RGPD — règlement (UE) 2016/679, articles 5, 6, 9, 12 à 17 et 35 à 36](https://eur-lex.europa.eu/eli/reg/2016/679/oj/fra)
- [CNIL — Analyse d'impact (AIPD)](https://www.cnil.fr/fr/definition/analyse-dimpact-aipd)
- [CNIL — Ce qu'il faut savoir sur l'AIPD](https://www.cnil.fr/fr/ce-quil-faut-savoir-sur-lanalyse-dimpact-relative-a-la-protection-des-donnees-aipd)
