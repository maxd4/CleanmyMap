# Règlement externe et questions ouvertes

> Module associé à [spogomi.md](./spogomi.md). Statut : `AUDIT` / référence réglementaire datée (clauses d'évolution conditionnelles `PLAN`).

## 17 bis. Addendum public vérifié — contrat à intégrer (PLAN)

> **Statut : PLAN documentaire.** Cet addendum intègre des informations
> publiques consultées le 12 octobre 2026. Il ne transforme pas ces
> informations en règlement contractuel de CleanMyMap et ne fait pas foi pour
> une édition française tant que SPOGOMI France n'a pas confirmé le règlement
> et les données applicables à l'événement concerné.

### 17 bis.1 Sources et niveaux de portée

Les sources suivantes sont séparées par portée :

| Source | Portée utilisable | Limite de preuve |
| --- | --- | --- |
| [Fédération japonaise — règles](https://spogomi.or.jp/rule/) | Règles générales publiées : format de base, zone désignée, sécurité, déplacement groupé et principes de score | La page précise que les règles sont localisées selon chaque tournoi ; elle ne fixe pas le règlement français de chaque édition. |
| [Fédération japonaise — organiser un tournoi](https://spogomi.or.jp/organize/) | Sélection de la zone, règles de tri, remise d'un règlement adapté et déroulement avec pesée | Il s'agit d'un cadre d'organisation, pas d'un barème ou d'une délégation juridique pour CleanMyMap. |
| [World Cup — site officiel](https://en.nf-spogomiwc.com/) | Contexte World Cup, équipes de trois, une heure de compétition + vingt minutes de tri, et édition 2027 annoncée comme prévue | Le calendrier 2027 reste présenté comme prévisionnel ; les qualifications locales doivent être confirmées par leur organisateur. |
| [World Cup — conditions de participation](https://en.nf-spogomiwc.com/terms/) | Conditions propres au contexte World Cup 2027 : équipe de trois, mineurs, représentation, voyage, remplacements et équipes gagnantes précédentes | Ces conditions ne s'appliquent pas automatiquement à `casual` ni à tout événement français. La page est une règle d'édition/contexte, pas une décision de SPOGOMI France. |
| [ARTEMA — règles de participation](https://www.artema-network.com/participer-spogomi) | Exemple français publié : une heure de collecte, vingt minutes de tri, zone désignée, retard, avertissements et sécurité | Exemple et communication de l'organisateur français ; l'édition et le règlement applicables doivent être identifiés pour chaque événement. |
| [ARTEMA — SPOGOMI Nice 2024](https://www.artema-network.com/spogomi-nice) | Exemple d'édition : trois personnes, horaires opérationnels, retard de plus de dix minutes, avertissements et rôles de bénévoles, dont Excel et pesée | Données propres à Nice 2024 ; elles ne constituent pas une règle universelle ni un contrat pour une autre édition. |
| [ARTEMA — World Cup 2025 France](https://www.artema-network.com/spogomiwc2025) | Exemple daté de qualification française et de déroulement d'une édition World Cup | Archive d'édition 2025 ; ne pas en déduire les règles de 2027 ou d'un Casual. |

La version ou la date d'une règle doit être conservée dans la configuration de
l'événement. Lorsqu'une page publique n'expose pas de numéro de version, le
contrat doit enregistrer au minimum l'URL, la date de consultation, l'édition
et la confirmation reçue du partenaire, sans inventer une version.

### 17 bis.2 Chronométrage et phases

Les contrats d'événement doivent prévoir une configuration versionnée des
phases, au lieu d'une durée globale codée en dur :

- début officiel de la collecte et heure limite de collecte ;
- fin effective de collecte, si elle est constatée séparément ;
- fin du tri ;
- heure réelle de retour de chaque équipe ;
- début/fin de pesée et validation des résultats ;
- auteur, horodatage et motif de toute correction ultérieure.

Le format général publié par la Fédération japonaise indique 60 minutes,
composées de 40 minutes de collecte et 20 minutes de tri, avec possibilité de
réduction liée à la météo ou d'adaptation en deux périodes. Le site World Cup
décrit 60 minutes de compétition suivies de 20 minutes de tri ; ARTEMA publie
également une modalité française d'une heure de collecte et vingt minutes de
tri. Ces éléments sont des références de cadre ou des exemples d'édition, pas
un réglage automatique.

Le chronométrage officiel doit être contrôlé par un responsable autorisé de
l'événement et rester corrigeable avec une trace. Les durées World Cup ne sont
jamais appliquées automatiquement à un événement `casual`. La durée, la
tolérance de retard et leurs conséquences sont versionnées avec le règlement
de l'événement.

### 17 bis.3 Déplacement, sécurité et infractions

La fiche de consignes destinée aux équipes doit pouvoir reprendre, lorsque le
règlement de l'édition le confirme, les règles suivantes : ne pas courir ;
rester groupé avec un écart maximal de 10 mètres entre le premier et le dernier
membre ; respecter les piétons et la circulation ; collecter uniquement dans
la zone autorisée et sur les surfaces autorisées ; ne pas prendre les déchets
dans les poubelles ou lieux de collecte ; ne pas récupérer d'objet
vraisemblablement détenu par autrui ; ne pas entrer dans une propriété privée,
un cours d'eau ou la chaussée dangereusement ; ne pas soulever de plaques de
caniveau ; ne pas prendre de seringue, liquide inconnu, objet dangereux ou
encombrant interdit.

Un arbitre ou responsable sécurité peut enregistrer une infraction catégorisée
avec l'équipe concernée, l'heure, le lieu éventuellement déclaré, la
justification, l'auteur et la version du règlement. Le système ne tente pas de
déduire automatiquement toutes les infractions d'un GPX, d'une zone ou d'une
trace GPS. La sécurité reste une décision opérationnelle et non un score
numérique autonome.

### 17 bis.4 Arbitrage, pénalités et bilan physique

Le contrat d'arbitrage doit permettre au règlement d'une édition de représenter
au moins : avertissement, pénalité en points lorsqu'un montant est effectivement
publié, correction du tri, disqualification, révision et annulation d'une
décision. Chaque décision conserve son motif, son acteur, son horodatage, sa
valeur éventuelle et la version du règlement.

Les pages françaises consultées mentionnent une déduction pour retour tardif,
une disqualification après plus de dix minutes de retard dans les exemples
concernés et une disqualification possible après avertissements répétés. Ces
modalités restent attachées aux pages/éditions qui les publient : aucun `-10`,
`-100` ou autre montant ne doit être inventé pour un événement qui n'a pas
confirmé son barème.

Le score brut, les pénalités et le score final doivent être stockés et affichés
comme trois notions distinctes. Une disqualification sportive ne supprime pas
les déchets réellement collectés du bilan environnemental ; elle modifie
l'éligibilité ou la publication sportive selon le règlement certifié.

### 17 bis.5 Rôles opérationnels et séparation des pouvoirs

L'exemple ARTEMA de Nice décrit des fonctions de sécurité, de pointage des
masses dans Excel, de contrôle du retour des équipes, de pesée et de
préparation des cérémonies. Le parcours organisateur doit donc pouvoir
attribuer, à l'échelle de l'événement et non comme six rôles globaux Clerk :

- gestion de l'événement ;
- arbitrage et sécurité ;
- chronométrage ;
- pesée ;
- saisie/import des résultats ;
- lecture des résultats publiés.

Une même personne peut cumuler des fonctions si le règlement et l'organisateur
l'autorisent. Les contrôles serveur doivent toutefois empêcher une équipe de
certifier sa propre pesée ou de modifier les pénalités d'une autre équipe.
L'attribution et la révocation des droits doivent être auditées et s'appuyer
sur la relation organisateur canonique et un scope d'événement.

### 17 bis.6 Interopérabilité des classeurs de pesée

L'import des inscrits reste distinct de l'import des mesures. Un futur import
de classeur de pesée doit fournir :

- aperçu des lignes et colonnes avant validation ;
- confrontation aux équipes connues et signalement des mesures déjà saisies ;
- résolution explicite des conflits ;
- provenance `import_excel` ;
- historique, empreinte et reprise idempotente.

Un import ne certifie jamais une pesée sans autorisation explicite de la
personne habilitée. Aucun schéma de classeur français n'est inventé à partir
des pages publiques : un exemplaire anonymisé et les règles de correspondance
doivent être demandés à SPOGOMI France.

### 17 bis.7 Périmètre officiel, GPX et traces observées

Trois objets sont indépendants :

1. le périmètre officiel de collecte, qui peut être une zone ou une carte ;
2. un itinéraire GPX officiel, uniquement s'il est effectivement fourni ;
3. une trace GPS réellement parcourue, uniquement si elle est collectée et
   conservée avec cette provenance.

Lorsque le GPX est absent, l'interface peut représenter une zone officielle
fiable sans la présenter comme un trajet observé. Avant de créer un nouveau
modèle géométrique, l'écart avec les contrats de géométrie existants de
CleanMyMap doit être documenté. Le domaine ne doit pas convertir une distance
théorique en distance parcourue.

### 17 bis.8 Conditions World Cup 2027 et mineurs

Les [conditions World Cup publiées](https://en.nf-spogomiwc.com/terms/) font
apparaître, pour ce contexte d'édition, une équipe exactement composée de
trois membres, un consentement parental/tuteur pour les mineurs, un adulte
responsable si un membre a moins de 12 ans, des conditions de représentation
du pays, la capacité à voyager pour une finale internationale, des règles de
remplacement et une restriction de reconstitution d'une équipe gagnante.

Ces conditions sont qualifiées `world_cup`, édition 2027, et ne sont pas
appliquées à `casual` par défaut. Le modèle doit permettre une vérification
manuelle et une trace avant/après des remplacements. Il ne demande pas par
défaut de passeport, justificatif de nationalité ou document parental et ne
conserve pas de copie de document sensible sans nécessité, base légale et
durée de conservation approuvées.

### 17 bis.9 Consentements, publication et identité juridique

Les notions suivantes restent indépendantes : inscription, présence,
éligibilité sportive, consentement à la participation, droit à l'image,
consentement à la publication de résultats individuels et liaison volontaire à
un compte CleanMyMap. Le classement par équipes peut être public avec des noms
d'équipe autorisés, sans publier les noms, âges, emails ou nationalités des
membres. La présence possible de mineurs impose une minimisation et une
publication prudentes.

ARTEMA publie et présente des événements français dans les sources consultées,
mais cela ne suffit pas à conclure que « SPOGOMI France » est une personne
morale distincte ni à lui attribuer automatiquement l'action CleanMyMap. Avant
de figer l'organisateur canonique, confirmer la dénomination juridique, le rôle
exact d'ARTEMA et des autres partenaires, l'autorité de partage des données et
les comptes autorisés à administrer les événements. Le nom public d'un événement
peut différer de l'identité juridique de son organisateur.

### 17 bis.10 Cas de validation à conserver pour les lots concernés

Les contrats et écrans qui implémenteront ces capacités devront couvrir, sans
les simuler dans ce document : durée configurable et correction tracée ; retard
et sanction versionnée ; disqualification sans suppression du bilan physique ;
droits distincts de pesée, arbitrage et chronométrage ; import de résultats
Excel idempotent avec conflits ; périmètre sans GPX ; éligibilité World Cup
distincte de `casual` ; mineur et consentement ; liaison de compte indépendante
des conditions sportives.

## 18. Grille décisionnelle à confirmer auprès de SPOGOMI France

Cette grille sépare les faits accessibles publiquement, les valeurs de travail
retenues pour préparer une édition, et les décisions qui restent à obtenir de
SPOGOMI France. Les pages externes ci-dessous ont été consultées le
26 décembre 2026. Une référence publique n'est pas une confirmation du
règlement français 2027 ; chaque défaut `PROVISOIRE` est modifiable par édition
et ne devient pas une règle officielle par sa seule présence dans CleanMyMap.

| Sujet | Référence publique vérifiée (consultée le 26/12/2026) | Défaut `PROVISOIRE`, modifiable par édition | Décision attendue | Impact dans CleanMyMap (paramètre ou écran concerné) | Preuve / format attendu | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| Règlement et catégories par division | [Fédération japonaise — règles](https://spogomi.or.jp/rule/) : équipes de 2 à 5, catégories de référence et adaptation par tournoi. [Conditions World Cup](https://en.nf-spogomiwc.com/terms/) : équipe de 3 exactement. Ces sources ne donnent pas un barème français 2027. | `world_cup` : 3 personnes exactement ; `casual` : 2 à 5. Cinq catégories de base — brûlable, non brûlable, verre/canettes, bouteilles PET, mégots — avec masse en grammes et comptage direct des mégots séparé et facultatif. Aucun coefficient numérique figé. | Confirmer les catégories, unités, arrondis, départages, critères d'éligibilité et tout coefficient applicable à chaque division. | Règlement et catégories par édition dans `/spogomi/[eventSlug]/espace?section=settings`. | Règlement écrit identifié par édition, avec source, version ou date d'effet et valeurs applicables. | **À CONFIRMER — défaut PROVISOIRE** |
| Phases, durées et retards | [Fédération japonaise — règles](https://spogomi.or.jp/rule/) : 40 min de collecte + 20 min de tri, soit 60 min au total. [ARTEMA — règles de participation](https://www.artema-network.com/participer-spogomi) : 60 min de collecte + 20 min de tri et disqualification après 10 min de retard. Les durées publiques divergent. | Pour préparer l'exemple français : 60 min de collecte + 20 min de tri, fuseau `Europe/Paris`, seuil de retard de 10 min. Ce choix suit l'exemple ARTEMA et reste modifiable par édition ; il ne résout pas la divergence des sources. | Faire confirmer les phases, horaires, fuseau, tolérance et traitement du retard par édition. | Horaires et phases dans `/spogomi/[eventSlug]/espace?section=operations`. | Calendrier opérationnel écrit, rattaché à une édition et validé par son responsable. | **À CONFIRMER — défaut PROVISOIRE** |
| Avertissements, pénalités et disqualification | [ARTEMA — règles de participation](https://www.artema-network.com/participer-spogomi) : disqualification après 10 min de retard et après deux avertissements restés sans correction. Ce sont des règles publiées par ARTEMA, pas une décision générale pour tous les événements. | Disqualification possible après deux avertissements non corrigés. Une disqualification ne retire pas les déchets déjà collectés du bilan environnemental. Aucun autre montant de pénalité sportive n'est fixé ici. | Confirmer les motifs, seuils, pénalités éventuelles, effet sportif, révision et corrections. | Décisions et motifs dans `/spogomi/[eventSlug]/espace?section=arbitration` ; résultats et bilan dans `?section=results` et `?section=bilan`. | Barème ou consigne d'arbitrage écrite par édition, avec effets sur le classement et le bilan. | **À CONFIRMER — défaut PROVISOIRE** |
| Import des inscriptions | Aucune source publique ne définit le format d'export réel de la billetterie française. Les CSV présents dans le dépôt sont des exemples synthétiques, pas un export fournisseur confirmé. | Réutiliser les schémas CSV déjà présents jusqu'à réception d'un export réel ; conserver l'import en aperçu et ne pas inférer de correspondance ambiguë. | Confirmer colonnes, identifiants stables, doublons, valeurs absentes et règles de rapprochement à partir du vrai export. | Aperçu d'import, équipes et affectation des membres dans `/spogomi/[eventSlug]/espace?section=teams`. | Export représentatif anonymisé, dictionnaire de colonnes et cas de doublons ou de valeurs absentes. | **À CONFIRMER — défaut PROVISOIRE** |
| Import des pesées et mesures | [Fédération japonaise — règles](https://spogomi.or.jp/rule/) : le résultat dépend des types et quantités de déchets, adaptés au tournoi. Aucune source publique ne fixe le classeur de pesée français. Les CSV du dépôt sont synthétiques. | Garder les colonnes du schéma local existant jusqu'à réception du classeur réel ; saisir les masses en grammes et distinguer valeur nulle de catégorie non mesurée. Le comptage direct des mégots reste séparé et facultatif ; aucun coefficient final n'est figé. | Confirmer colonnes, unités, identifiants d'équipe, comptages, conflits, corrections et sens des cellules vides. | Saisie/import dans `/spogomi/[eventSlug]/espace?section=operations` ; contrôle du bilan dans `?section=bilan`. | Classeur anonymisé représentatif, dictionnaire des colonnes et exemples de zéro explicite et de valeur absente. | **À CONFIRMER — défaut PROVISOIRE** |
| Conditions World Cup 2027, mineurs et remplacements | [Conditions World Cup 2027](https://en.nf-spogomiwc.com/terms/) : consentement du représentant légal avant candidature pour les moins de 18 ans ; si un membre a moins de 12 ans, présence d'un représentant légal de 18 ans ou plus ; remplacement en qualification jusqu'à l'accueil ; jusqu'à deux remplacements pour le déplacement en finale, avec passage de l'équipe deuxième si les trois membres sont empêchés. | Séparer ces conditions du mode `casual`. Ne stocker ni pièce d'identité ni justificatif parental ; consigner seulement le contrôle nécessaire par l'organisateur, sous réserve de la confirmation française. | Confirmer les conditions World Cup applicables à la qualification française, les contrôles requis et le moment limite des remplacements. | Composition et éligibilité dans `/spogomi/[eventSlug]/espace?section=teams` ; présence dans `?section=attendance`. | Confirmation écrite pour la qualification française 2027, avec consigne de contrôle et substitutions applicables. | **À CONFIRMER — défaut PROVISOIRE** |
| Identité juridique et comptes habilités | [ARTEMA — mentions légales](https://www.artema-network.com/mentions-legales) : ARTEMA, édité par Rie Guilleux, SIRET `835 323 460 00013`, TVA non applicable (art. 293 B CGI). Cette page publique identifie son éditeur ; elle ne confirme pas le rôle de l'organisateur français 2027. | Défaut `PROVISOIRE` : consigner ARTEMA comme référence publique à reconfirmer pour 2027. Ne pas en déduire l'organisateur, le responsable de traitement ni les comptes autorisés. | Confirmer l'entité organisatrice, les rôles partenaires, le responsable des données et la matrice des comptes habilités. | Organisateur et habilitations de l'édition dans `/spogomi/[eventSlug]/espace?section=settings`. | Confirmation de l'entité et de ses rôles, puis matrice écrite des comptes et délégations. | **À CONFIRMER — défaut PROVISOIRE ; référence à reconfirmer 2027** |
| Périmètre officiel, GPX et traces | [Fédération japonaise — règles](https://spogomi.or.jp/rule/) : une zone désignée est prévue et son détail peut être communiqué le jour de l'événement. Aucune obligation publique de fichier GPX ou de trace GPS n'a été trouvée dans ces sources. | Zone officielle facultative dans CleanMyMap ; aucun fichier GPX ni trace GPS requis. Renseigner une zone seulement si l'organisateur en fournit une référence exploitable. | Confirmer la zone faisant foi, le niveau de détail public et la nécessité éventuelle d'une carte ou d'une trace pour l'édition. | Zone et référence cartographique dans `/spogomi/[eventSlug]/espace?section=settings`, puis rendu public `/spogomi/[eventSlug]`. | Référence de zone approuvée pour l'édition ; fichier GPX seulement s'il est explicitement requis et fourni. | **À CONFIRMER — défaut PROVISOIRE** |
| Validation, correction et publication des résultats | Aucune source publique trouvée ne définit les rôles, la procédure de correction ou le moment de publication pour CleanMyMap. Les exemples de compétition ne remplacent pas une procédure validée de l'édition. | Toute correction exige un motif. Le classement reste masqué par défaut jusqu'à une publication explicite par un compte habilité. | Définir les responsables de validation, corrections après proclamation, trace requise, effet sur le bilan et autorité de publication. | Arbitrage, visibilité des résultats et bilan dans `/spogomi/[eventSlug]/espace?section=arbitration`, `?section=results` et `?section=bilan`. | Procédure écrite, rôles habilités et règle de publication après correction. | **À CONFIRMER — défaut PROVISOIRE** |
| RGPD, consentements et conservation | [CNIL — minimisation](https://www.cnil.fr/fr/definition/minimisation) : ne traiter que les données nécessaires aux finalités. [CNIL — durée de conservation](https://www.cnil.fr/fr/cnil-direct/question/dois-je-fixer-une-duree-de-conservation-des-donnees-dans-mon-fichier) : fixer une durée justifiée par la finalité et les obligations applicables. Aucune politique publique propre à l'édition française 2027 n'a été trouvée. | Minimisation stricte ; seuls les noms d'équipe sont publics. Ne collecter aucun identifiant ni justificatif parental dans ce parcours. Ne pas inventer de durée : la fixer par catégorie et finalité avant collecte, selon les obligations applicables. | Faire approuver les finalités, bases légales, champs nécessaires, consentements, durées, accès et processus de demandes de droits. | Données d'équipe et de présence, puis visibilité publique dans `/spogomi/[eventSlug]/espace?section=teams`, `?section=attendance` et `/spogomi/[eventSlug]`. | Politique approuvée et tableau de conservation par catégorie, avec justification, accès, suppression et demandes de droits. | **À CONFIRMER — défaut PROVISOIRE** |

### Paramètres laissés ouverts et modifiables par édition

- dates exactes de 2027 ;
- lieu ;
- parcours, périmètre détaillé et éventuel GPX ;
- liste des équipes ;
- coefficients numériques finaux.

Ces valeurs ne sont pas déduites des sources générales ou d'exemples
d'événements antérieurs. Aucun barème numérique n'est certifié par cette
grille ; les défauts `PROVISOIRE` ne remplacent pas la confirmation écrite de
l'organisation.
