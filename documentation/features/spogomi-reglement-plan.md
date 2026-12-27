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

Cette grille sert à recueillir les décisions de l'organisation ; elle ne fixe
aucune règle d'édition. Les impacts d'écran indiquent les surfaces CleanMyMap
concernées si la décision est confirmée, sans affirmer qu'un paramètre ou une
preuve partenaire existe déjà. Toutes les lignes restent **À CONFIRMER**.

| Sujet | Décision attendue | Impact dans CleanMyMap (paramètre ou écran concerné) | Preuve / format attendu | Statut |
| --- | --- | --- | --- | --- |
| Règlement et catégories par division | Fournir le règlement applicable à `casual` et à `world_cup` : catégories, unités, coefficients, arrondis, départages et critères d'éligibilité, en indiquant explicitement les différences entre divisions. | Règlement versionné par division, catégories et paramètres de calcul dans `/spogomi/[eventSlug]/espace?section=settings`. | Règlement écrit identifié par édition, avec source, version ou date d'effet, et tableau des catégories et valeurs applicables. | **À CONFIRMER** |
| Phases, durées et retards | Confirmer le format des phases, leurs heures ou durées, le fuseau, la tolérance de retard et le traitement attendu lorsqu'une équipe dépasse cette tolérance. | Horaires et phases de l'édition dans `/spogomi/[eventSlug]/espace?section=operations`. | Calendrier opérationnel écrit par édition et mode, avec durée, heure limite, fuseau, seuil de retard et responsable de validation. | **À CONFIRMER** |
| Avertissements, pénalités et disqualification | Confirmer les infractions concernées, le nombre ou seuil d'avertissements, les pénalités chiffrées lorsqu'elles existent, les motifs de disqualification et le circuit de révision ou d'annulation. | Décisions et motifs dans `/spogomi/[eventSlug]/espace?section=arbitration` ; conséquences sportives et bilan physique dans `/spogomi/[eventSlug]/espace?section=results` et `?section=bilan`. | Barème d'arbitrage écrit, versionné et rattaché à l'édition, avec exemples de décision, d'effet sportif et de correction. | **À CONFIRMER** |
| Import des inscriptions | Fournir le schéma du fichier d'inscriptions : colonnes obligatoires ou facultatives, identifiant externe stable, doublons, valeurs absentes et résolution des conflits. | Aperçu et confirmation de l'import, équipes et affectation des membres dans `/spogomi/[eventSlug]/espace?section=teams`. | Classeur ou CSV représentatif **anonymisé**, dictionnaire des colonnes et règles de rapprochement, doublon et correction. | **À CONFIRMER** |
| Import des pesées et mesures | Fournir le schéma du classeur de pesée et préciser les catégories, unités, mesures de masse ou de comptage, identifiants d'équipe, conflits et corrections attendues. | Saisie, aperçu et import des mesures de terrain dans `/spogomi/[eventSlug]/espace?section=operations` ; vérification du bilan dans `/spogomi/[eventSlug]/espace?section=bilan`. | Classeur représentatif **anonymisé** et consignes de mapping des colonnes, avec unités et cas de doublon ou de valeur manquante. | **À CONFIRMER** |
| Conditions World Cup 2027, mineurs et remplacements | Confirmer les conditions qui s'appliqueront réellement aux événements français : âge, consentement et accompagnement des mineurs, représentation, remplacements et éventuelles restrictions d'équipe. Séparer ces décisions des règles `casual`. | Éligibilité, composition et vérifications d'équipe dans `/spogomi/[eventSlug]/espace?section=teams` ; éventuels contrôles de présence dans `/spogomi/[eventSlug]/espace?section=attendance`. | Confirmation écrite de l'organisateur World Cup pour 2027, indiquant les règles applicables en France et les preuves minimales à vérifier. | **À CONFIRMER** |
| Identité juridique et comptes habilités | Confirmer la personne morale organisatrice, le rôle d'ARTEMA et des partenaires, l'autorité responsable des données, les représentants habilités et les délégations permises. | Rattachement de l'organisateur à l'édition et habilitations événementielles ; surfaces de gestion sous `/spogomi/[eventSlug]/espace?section=settings`. | Dénomination légale et rôle documentés, plus une matrice écrite des comptes, pouvoirs de décision et délégations autorisés. | **À CONFIRMER** |
| Périmètre officiel, GPX et traces | Confirmer le périmètre de collecte faisant foi et si un GPX officiel ou des traces réellement parcourues seront fournis et conservés ; préciser leur provenance sans les confondre. | Carte et parcours de référence dans `/spogomi/[eventSlug]/espace?section=settings` et rendu public de l'édition `/spogomi/[eventSlug]`. | Référence cartographique ou fichier **officiel** transmis pour l'édition, avec source, version et qualification séparée du périmètre, du GPX et des traces. | **À CONFIRMER** |
| Validation, correction et publication des résultats | Définir qui valide les résultats sportifs et le bilan environnemental, l'ordre de certification, les corrections après proclamation, leur traçabilité et la personne autorisée à publier. | Arbitrage dans `/spogomi/[eventSlug]/espace?section=arbitration`, visibilité et publication dans `/spogomi/[eventSlug]/espace?section=results`, consolidation dans `/spogomi/[eventSlug]/espace?section=bilan`. | Procédure écrite de validation et de correction, rôles habilités, modèle de trace et règle de publication après correction. | **À CONFIRMER** |
| RGPD, consentements et conservation | Confirmer finalités, base légale, responsable de traitement, données nécessaires, consentements, publication de noms d'équipe ou d'individus, durées de conservation par catégorie et traitement des demandes de droits. | Import et gestion des participants dans `/spogomi/[eventSlug]/espace?section=teams`, présences dans `/spogomi/[eventSlug]/espace?section=attendance` et publication dans `/spogomi/[eventSlug]` ; tout nouveau champ ou flux reste à décider après validation. | Politique approuvée et tableau de conservation par catégorie de données, avec règles de minimisation, accès, suppression et gestion des demandes. | **À CONFIRMER** |

Ces incertitudes ne bloquent pas les contrats généraux, mais **interdisent** de figer un barème « officiel », un effectif observé non attesté ou une conversion physique non justifiée.
