# Business model - CleanMyMap

> **Statut documentaire : `PLAN` (hypothèses économiques, non déployées).**
>
> **Référence de cadrage : 17 octobre 2026.** Les fourchettes, tarifs pilotes, scénarios et priorités commerciales ci-dessous sont des propositions de travail, **pas** des prix acceptés par des clients, des contrats conclus, des recettes observées ou une promesse de financement.
>
> **Mise à jour du modèle hybride : 10 novembre 2026.** La séparation association / activité professionnelle reste `PLAN / TARGET` et ne modifie pas les hypothèses chiffrées sans nouvelle preuve.
>
> **Synthèse visuelle (26 décembre 2026) :** [`CleanMyMap_Business_Model_Canvas.pdf`](./CleanMyMap_Business_Model_Canvas.pdf) (`PLAN`, 1 page A4 paysage) résume visuellement le présent document sans constituer une seconde source de vérité.
>
> **Source canonique économique :** ce document. **Source des priorités produit :** [`roadmap-priorisee.md`](./roadmap-priorisee.md). Les comportements effectivement livrés relèvent du code sur `main` et des fiches `CURRENT` des pages. La doctrine juridique et fiscale relève de [`../legal/README.md`](../legal/README.md) et du [plan de transition associative](../legal/association-ess-transition-plan.md). Ne pas dupliquer ces contrats ici.

## 1. Objectif et principes

CleanMyMap vise un modèle économique hybride qui préserve **l'accès citoyen gratuit aux fonctions essentielles** (signaler, rejoindre et organiser une action, consulter la carte, accéder aux données publiques autorisées et à une lecture intelligible des résultats), tout en finançant durablement :

- l'infrastructure web/mobile, l'hébergement, la sécurité et la maintenance ;
- la fiabilité scientifique, la vérification des données et les livrables ;
- la coordination de bénévoles et d'organisations ;
- les collectes terrain, la logistique, le matériel et l'animation ;
- l'accompagnement de collectivités, entreprises, établissements et partenaires.

**Positionnement proposé :** vendre une **prestation, un accompagnement, une configuration, une restitution personnalisée ou un service continu**, et non la donnée personnelle, le pouvoir de modération, la priorité artificielle d'un partenaire ou l'exclusivité d'un code open source.

Les programmes territoriaux constituent une hypothèse de déploiement à tester
avec les collectivités et les réseaux associatifs, en complémentarité avec les
services publics. Ils peuvent nécessiter des conventions de projet, des
soutiens matériels ou logistiques, et, selon le portage et le besoin réels,
une prestation, une subvention ou un mécénat. Ces mécanismes restent des
hypothèses soumises aux règles ci-dessous : aucun partenaire, financement,
convention ou moyen municipal n'est acquis. L'expérimentation parisienne et
ses conditions sont détaillées dans l'[ambition territoriale de référence](./ambition-territoriale-paris.md).

Publicité, cagnotte de dons et achat de visibilité publicitaire ne sont **pas** les axes retenus pour cette étude. Le mécénat, les subventions et les financements fléchés restent pertinents car ils diffèrent d'une simple cagnotte publique.

## 2. État actuel et frontières de vérité

### 2.1 Statut juridique et financement

Selon les sources canoniques du dépôt consultées pour ce cadrage :

- CleanMyMap est actuellement édité par une **personne physique à titre non professionnel**. L'association loi 1901 et son exploitation juridique du service sont `TARGET`, **non acquises** ;
- le plan de transition associatif prévoit gouvernance, formalités, assurance, compte bancaire, SIRET éventuel, inventaire des actifs, conventions d'exploitation, contrats cloud et revue RGPD ;
- la page de financement prévoit la cagnotte externe OnParticipe lorsqu'elle est configurée ; le backend Stripe est `IMPLEMENTED / NOT CURRENTLY EXPOSED` pour initier une contribution depuis cette UI ;
- aucun reçu fiscal, avantage fiscal, agrément ESUS ou statut d'organisme d'intérêt général n'est acquis ;
- aucune prestation vendue, volonté de payer, recette récurrente, subvention ou convention commerciale n'est démontrée par le dépôt.

**Condition opérationnelle :** une association future ne doit pas facturer ni se présenter comme exploitante de CleanMyMap avant sa constitution et les conventions nécessaires. Toute expérimentation antérieure doit préciser honnêtement le véritable cocontractant et respecter son régime légal et fiscal.

### 2.2 Capacités techniques mobilisables, sans présumer une offre commercialisable

| Brique actuelle | Utilité économique possible | Frontière / limite à respecter |
| --- | --- | --- |
| Actions, inscriptions, préparation, coordination, données post-action | Exécuter une cleanwalk et en documenter le résultat | Valider le parcours réel, la persistance, la présence et les preuves terrain |
| `/reports`, PDF/CSV, historique et snapshots | Livrer un bilan exploitable à un partenaire | Résolution serveur des scopes, provenance, qualité des observations et versionnement ; ne pas promettre une certification |
| `/actions/map`, signalements, suivi de zones | Aider à préparer et suivre un programme territorial | Historique et projection ne sont pas une mesure actuelle exhaustive de pollution |
| `/pilotage` | Coordination d'actions effectivement organisées | Périmètre limité aux relations métier autorisées, pas à toutes les données d'une structure |
| `/sponsor-portal` | Présenter des synthèses et un espace privé d'organisation aux membres autorisés | Le workspace organisationnel et le bilan agrégé/CSV sont des capacités produit; ils ne définissent pas une offre payante, une analyse territoriale exhaustive ni une certification |
| Réseau, annuaire et outils de partenariat | Relation avec les structures et prospection | Aucun classement, niveau de confiance ou modération ne doit être acheté |
| Apprentissage, quiz, pédagogie | Préparer des ateliers accompagnés | L'animation humaine et son contenu constituent la prestation, pas un accès payant aux guides généraux |
| Domaine événementiel SPOGOMI (`CURRENT PARTIEL`) | Aide à l'organisation d'événements, selon les droits réels | Ne pas revendiquer de licence ou partenariat officiel, d'homologation ou de règlement non vérifié |
| Mobile GPS (`NOT_PRODUCTION_READY`) | Extension future du suivi terrain | Pas de promesse commerciale dépendant de sa disponibilité en production |

**Point de vigilance vérifié dans `apps/web/src/app/(app)/sponsor-portal/page.tsx` au cadrage :** plusieurs `deltaPercent` sont littéralement codés (`+12%`, `+8%`, `+24%`, `+15%`), et le bouton « Exporter le bilan certifié » n'est pas raccordé à un export probant. Ces éléments **ne peuvent pas servir de support contractuel ni de preuve RSE certifiée**. Toute correction fait l'objet d'un lot technique distinct ; le présent document ne prescrit aucune mutation runtime.

Les indicateurs dérivés de CleanMyMap restent des **proxys méthodologiques**. Notamment, la masse collectée et le nombre de mégots ne permettent pas d'affirmer une quantité mesurée de CO2 évitée ou d'eau dépolluée. Voir [`SCIENTIFIC_PROTOCOL.md`](./SCIENTIFIC_PROTOCOL.md).

### 2.3 Modèle cible à deux portages (`PLAN / TARGET`)

La décision stratégique retenue est un modèle hybride, sans création juridique
accomplie à ce stade :

| Portage cible | Mission et ressources | Dépenses et responsabilités à isoler |
| --- | --- | --- |
| **Association loi 1901 CleanMyMap** | Dons, cotisations, subventions, appels à projets, mécénat et autres financements d'intérêt collectif pour les cleanwalks citoyennes, les ateliers scolaires, les événements bénévoles, la sensibilisation et l'infrastructure au service de l'objet associatif | Budget, comptabilité, banque, contrats, assurances, décisions de gouvernance et responsabilités propres ; excédents affectés à l'objet et non distribués aux membres |
| **Microentreprise personnelle du fondateur** | Développement informatique, intégration, déploiement, maintenance, configuration et adaptations commandées ; cleanwalks, team buildings et ateliers de sensibilisation commandés par des entreprises | Relations clients, devis, facturation, recettes, charges, assurances et obligations fiscales/sociales propres à l'activité professionnelle |

Le portage d'un flux dépend de son **contrat réel, de son bénéficiaire économique,
de l'objet financé et de la structure qui s'engage**. L'identité du financeur,
la présence du nom CleanMyMap ou l'utilisation du même logiciel ne suffisent pas
à attribuer automatiquement une recette à l'association ou à la microentreprise.
Les financements associatifs ne sont pas librement transférables vers l'activité
commerciale ; les dépenses doivent rester rattachées au projet, au contrat et à
la structure qui les porte.

Une prestation de la microentreprise à l'association n'est qu'une possibilité
`PLAN / TARGET`, jamais une dette née des heures de développement passées. Elle
exige au minimum un besoin réel, un prix justifié, un contrat écrit, une décision
indépendante, la déclaration du conflit d'intérêts et l'abstention du fondateur
pour la décision qui le concerne. La qualification fiscale et la conformité de
l'opération restent `LEGAL_REVIEW_REQUIRED`.

Les droits doivent être distingués avant toute convention : code sous
AGPL-3.0-only, contributions tierces, marque et logos, domaine, hébergement,
comptes fournisseurs, documentation et données personnelles. Une convention
peut encadrer les droits d'exploitation et les responsabilités sans transférer
automatiquement la titularité d'un actif.

## 3. Segments, acheteurs et mécanismes de financement

| Segment | Problème susceptible de justifier un budget | Acheteur ou financeur potentiel | Modèle à tester |
| --- | --- | --- | --- |
| PME et grandes entreprises | Animation RSE, cohésion d'équipe, programme local, restitution | Direction RSE, RH, communication, établissement | Prestation par événement, forfait de programme |
| Collectivités et établissements publics | Coordination d'actions, mobilisation, connaissance territoriale, bilans | Service propreté, transition écologique, jeunesse, vie associative | Marché/prestation, convention de projet ou subvention selon la réalité juridique |
| Associations, collectifs et coordinateurs | Organisation et reporting avec peu de moyens | Association, tête de réseau, fondation financeuse | Socle gratuit ; accompagnement ou support optionnel financé |
| Écoles et universités | Sensibilisation, engagement étudiant, restitution pédagogique | Établissement, partenaire, dispositif de projet | Atelier, programme ou subvention |
| Fondations et mécènes | Financement d'un programme environnemental d'intérêt général | Fondation, entreprise, fonds dédié | Mécénat à vérifier, financement pluriannuel |
| Recherche / enseignement supérieur | Suivi d'un protocole, restitution méthodologique | Laboratoire, projet financé, établissement | Convention spécifique, expertise et services, sans privatiser la donnée ouverte |

L'utilisateur, le bénéficiaire et le payeur peuvent être des acteurs différents. **Aucun segment ne dispose d'une volonté de payer prouvée** à ce stade.

### Distinctions juridiques

- **Prestation** : besoin commandé, livrable défini, prix et obligations contractuelles. Une association peut exercer une activité commerciale mais n'est pas automatiquement exonérée d'impôts commerciaux.
- **Abonnement** : prestation continue (service hébergé, assistance, configuration, support, suivi), nécessitant engagements, coûts de support et règles de résiliation.
- **Mécénat** : soutien sans contrepartie commerciale équivalente. Une reconnaissance sobre est envisageable dans les limites applicables ; l'avantage fiscal n'est jamais présumé.
- **Parrainage / sponsoring** : financement assorti d'une véritable visibilité promotionnelle ; à qualifier comme activité commerciale, et non comme don ouvrant automatiquement un droit fiscal.
- **Subvention** : soutien à un projet d'intérêt général initié et mis en oeuvre par l'association, sans paiement d'une prestation individualisée correspondant au besoin de l'administration ; ne pas confondre avec un marché public.
- **Cotisation et contribution volontaire** : financement associatif distinct des achats professionnels, non central dans cette stratégie. Les reçus fiscaux restent conditionnels.

Sources de cadrage : [Service-Public, activité commerciale associative](https://www.service-public.fr/particuliers/vosdroits/F31838), [gestion désintéressée](https://www.service-public.fr/particuliers/vosdroits/F31839), [Associations.gouv.fr, différence subvention et marché public](https://associations.gouv.fr/subvention-et-marche-public-quelles-differences), [définition de la subvention](https://associations.gouv.fr/quest-ce-quune-subvention) et [modèle officiel de rescrit pour organisme recevant des dons](https://www.service-public.fr/particuliers/vosdroits/R47828). Ces références encadrent la décision, sans constituer un avis fiscal individuel.

## 4. Catalogue d'offres hypothétiques et fourchettes

Les chiffres suivants sont des **hypothèses de prix à tester en France** et non des tarifs publiés par CleanMyMap. Les montants sont exprimés **hors taxes éventuelles** par convention de comparaison ; le traitement réel de TVA et le montant facturé dépendront de la structure et de son régime. Les périmètres proposés ne sont pas tous livrables en autonomie aujourd'hui.

| Offre | Modèle | Fourchette à tester | Maturité commerciale | Priorité de validation |
| --- | --- | ---: | --- | --- |
| Cleanwalk d'entreprise avec animation et bilan | Prestation ponctuelle | **500 à 2 000 EUR / événement** | Capacité applicative partielle, intervention humaine et validation terrain nécessaires | **P0 commercial** |
| Atelier déchets, prévention, tri, sensibilisation | Prestation | **250 à 800 EUR / séance** | Offre humaine possible ; programme à formaliser | **P0 commercial** |
| Programme d'une collectivité | Convention / prestation | **2 000 à 12 000 EUR / an** | Nécessite cadrage, périmètre fiable, capacité de réalisation | **P1 commercial** |
| Espace de gestion professionnel | Abonnement hébergé et support | **39 à 199 EUR / mois** | `TARGET`, pas de tenancy organisationnelle payante prouvée | **P2 conditionnel** |
| Rapport environnemental personnalisé | Prestation | **300 à 1 500 EUR / rapport** | Moteur existant ; validation des données et travail éditorial à prévoir | **P0 commercial** |
| Programme de nettoyage d'une zone | Parrainage / programme financé | **1 000 à 5 000 EUR / an** | Nécessite programme opérationnel et indépendance des choix | **P1 commercial** |
| Mécénat d'entreprise | Financement affecté ou général selon convention | **500 à 10 000 EUR / an** | Dépend de la structuration légale et de l'intérêt du mécène | **P0 structuration** |
| Hébergement, mise en place et support | Contrat de service, non licence exclusive | **500 à 3 000 EUR / an** | À limiter au vrai service rendu et à sa capacité de maintenance | **P2 conditionnel** |
| Programme scolaire ou universitaire multi-séances | Prestation / projet financé | **300 à 2 000 EUR / programme** | Hypothèse générique distincte de la grille de lancement par intervention ci-dessous ; besoin de pédagogie adaptée, encadrement et sécurité | **P1 commercial** |
| Campagne territoriale multi-acteurs | Convention / projet | **3 000 à 20 000 EUR / campagne** | Dépend de coordination, partenaires, autorisations et preuves | **P2 conditionnel** |

Une grande fourchette n'est pas une preuve de demande. Définir un **prix test** et un périmètre de prestation avant chaque proposition commerciale.

### Offre scolaire parisienne et prospection (`PLAN`)

#### Établissements, décideurs et achat

- **Collège ou lycée public (EPLE)** : le conseil d'administration vote le budget. Le principal ou proviseur dirige l'établissement et valide le projet selon ses délégations; l'adjoint gestionnaire prépare le volet administratif, budgétaire et matériel, et l'agent comptable intervient dans l'exécution comptable. Le référent éducation au développement durable (EDD), les éco-délégués et les enseignants identifient le besoin et construisent le contenu, mais ne sont pas présumés signataires ni détenteurs du budget. Les compétences de la Ville de Paris pour les collèges et de la Région Île-de-France pour les lycées concernent notamment bâtiments et fonctionnement; elles ne signifient pas que ces collectivités paieront directement chaque atelier. Sources : [organisation financière des collèges](https://www.education.gouv.fr/le-college-4940), [lycées](https://www.education.gouv.fr/reussir-au-lycee/le-lycee-41642), [compétences parisiennes sur les collèges](https://mairie10.paris.fr/pages/1-le-fonctionnement-des-colleges-15045).
- **Privé sous contrat** : l'État rémunère les enseignants et les collectivités financent le fonctionnement selon le contrat et les règles applicables; ces concours ne constituent pas une enveloppe garantie pour l'atelier. **Privé hors contrat** : l'établissement relève de son organisme gestionnaire pour le financement et l'achat, sans déduire du seul statut la disponibilité d'un budget. Dans un établissement catholique, l'OGEC porte souvent la gestion économique, financière et matérielle, sous réserve de ses statuts et délégations; il ne représente pas tous les établissements privés. Dans chaque cas, demander qui porte le projet, qui signe le devis et à quel nom facturer. Voir [Éducation nationale, établissements privés](https://www.education.gouv.fr/les-etablissements-d-enseignement-scolaire-prives-2942) et [Enseignement catholique, acteurs de la communauté éducative](https://enseignement-catholique.fr/wp-content/uploads/2016/08/acteurs-communaute-educative.pdf).
- **Label E3D** : il atteste une démarche globale d'établissement et peut révéler un réseau de porteurs de projets; il n'est ni une autorisation d'achat ni un financement automatique. La labellisation est ouverte aux établissements engagés dans une démarche EDD avec participation des élèves. Un établissement non labellisé peut aussi avoir un projet environnemental ou des éco-délégués. Repérer le référent EDD, les enseignants impliqués, le CVC/CVL et les groupes d'éco-délégués plutôt que filtrer uniquement sur le label. Sources : [Académie de Paris, EDD et E3D](https://www.ac-paris.fr/l-education-au-developpement-durable-et-les-etablissements-labellises-e3d), [Éduscol, éco-délégués](https://eduscol.education.gouv.fr/4322/les-eco-delegues).

Circuit de commande à vérifier établissement par établissement : (1) envoyer au référent EDD et à la direction une fiche d'une page avec objectifs, niveaux, durée, taille de groupe, besoins matériels, rôle de l'enseignant et modalités de sécurité; (2) préciser si l'établissement veut acheter une intervention, solliciter une aide publique ou accueillir un partenaire financé; (3) confirmer avec la direction et l'adjoint gestionnaire le budget, l'acheteur légal, le signataire, le calendrier d'engagement et les pièces de référencement fournisseur; (4) établir un devis au nom du véritable prestataire, avec objet, effectifs, dates, durée, prix, frais, régime de TVA applicable et conditions d'annulation; (5) obtenir une acceptation écrite par une personne habilitée et, si nécessaire, le bon de commande ou la convention avant intervention; (6) réaliser la séance, transmettre le bilan prévu et la facture au destinataire et au format demandés. Une intention pédagogique ou un accord oral d'un enseignant n'est pas une commande ni une recette acquise.

#### Financeurs et offres de lancement

Le premier financement à tester est une dépense de projet ou de fonctionnement de l'établissement, après arbitrage budgétaire et autorisation. Des financements complémentaires peuvent provenir d'un appel à projets, d'une collectivité, d'un partenaire ou mécène; ils ont leurs propres critères, calendriers, dépenses admissibles et obligations de bilan. La Ville de Paris peut soutenir des projets éducatifs de collèges et la Région anime des dispositifs EDD pour les lycées; l'accès à un dispositif n'est pas un droit au financement. L'Académie accompagne les démarches EDD et l'encadrement éducatif mais ne constitue pas un payeur automatique. La Région décrit notamment un programme de sensibilisation à l'environnement et des interventions opérées par ses réseaux partenaires : vérifier les appels et conditions en cours avant de proposer CleanMyMap ([Ville de Paris](https://mairie10.paris.fr/pages/1-le-fonctionnement-des-colleges-15045), [Région – lycées éco-responsables](https://www.iledefrance.fr/aides-et-appels-a-projets/lycees-eco-responsables), [Région – sensibilisation environnement](https://lycees.iledefrance.fr/en/sensibilisation_a_lenvironnement-depot_des_candidatures)).

| Prestation de lancement envisagée | Durée | Prix indicatif hypothétique |
| --- | ---: | ---: |
| Atelier découverte | 1 h | 60 EUR |
| Atelier EcoBac | 1 h 30 | 90 EUR |
| Atelier scientifique | 2 h | 120 EUR |
| Atelier et cleanwalk | 3 h | 180 EUR |
| Deux ateliers successifs | 3 h | 160 EUR |
| Journée pédagogique | 6 h | 300 EUR |

Ces montants sont des **hypothèses commerciales de lancement**, non des tarifs adoptés, devis acceptés, recettes acquises ou prix comparables sans périmètre. Ils supposent un format de groupe à préciser; déplacement, matériel, nombre d'animateurs, taille de classe, préparation, TVA et contraintes du site doivent être chiffrés avant tout devis. Le tarif groupé de deux ateliers est inférieur au cumul des prix unitaires et devra être testé sur ses coûts réels.

Comparaison indicative des offres repérées (vérifier les conditions au moment de la prospection) : [World Cleanup Day France](https://www.worldcleanupday.fr/je-suis-une-ecole-2/) met à disposition des ressources pédagogiques gratuites pour les 6–18 ans; cela ne signifie pas qu'une animation humaine sur place soit gratuite. [Zero Waste Paris, catalogue 2025 valable en 2026](https://zerowasteparis.fr/wp-content/uploads/Catalogue-de-Prestations-2025-1.pdf) affichait 250 EUR TTC pour 1 h 30 en collège/lycée et 350 EUR TTC pour 3 h avec éco-délégués : le périmètre et les prix doivent être reconfirmés après 2026. [GreenMinded](https://www.greenminded.fr/actions-educatives-zero-dechet/) indique des séances théoriques/participatives sans contribution financière dans les conditions décrites, et une contribution pour des ateliers pratiques, sans prix public; son offre annonce un minimum de quatre classes. La [Ville de Paris](https://www.paris.fr/pages/que-devient-le-contenu-de-mon-bac-jaune-36008) indique que ses équipes de sensibilisation interviennent dans les écoles; disponibilité et conditions sont à confirmer auprès du service compétent. Le [catalogue parisien d'actions de sensibilisation](https://cdn.paris.fr/paris/2025/11/17/a5-catalogueactionssensibilisation-v05092025-compresse-IFlA.pdf) recense des animations de propreté principalement scolaires/périscolaires; le [Syctom](https://www.syctom-paris.fr/prevention-et-sensibilisation/visites-des-centres-de-traitement.html) propose aussi des parcours pédagogiques pour scolaires, dont collégiens et lycéens. Les sources publiques citées ne publient pas de tarif directement comparable. Ces offres ne sont pas strictement équivalentes en durée, public, effectif, matériel ou financement; ne pas en déduire une demande ou un prix juste.

#### Ciblage et adaptation pédagogique

1. Construire une liste à jour des collèges et lycées parisiens depuis l'[annuaire officiel de l'Éducation nationale](https://data.education.gouv.fr/explore/dataset/fr-en-annuaire-education/table/) et les [sites d'établissements de l'Académie de Paris](https://www.ac-paris.fr/sites-des-etablissements-ecoles-circonscriptions-125838). Croiser avec la [carte/liste E3D de l'Académie](https://www.ac-paris.fr/l-education-au-developpement-durable-et-les-etablissements-labellises-e3d); noter source, date de consultation, statut public/privé/contrat, coordonnées publiques et signaux de projet. Le label seul ne renseigne ni le budget ni le payeur.
2. Contacter d'abord le référent EDD et un enseignant porteur, puis la direction et l'adjoint gestionnaire pour valider calendrier, acheteur et dossier administratif. Présenter une offre courte avec objectifs pédagogiques, programme, encadrement requis, prix indicatif clairement marqué, frais et livrable.
3. Proposer un pilote seulement après accord écrit sur le porteur, les autorisations, l'assurance et le financement. Un pilote exploratoire avec la [Brigade Verte Paris](https://www.brigadeverteparis.fr/) et un établissement volontaire est une piste à discuter, **sous réserve de l'accord de la Brigade et de l'établissement**; aucun partenariat ni financement n'est acquis.
4. Après chaque intervention, suivre les devis envoyés/acceptés, factures et encaissements, temps bénévole, achats et déplacements, taille/public, assiduité, objectifs atteints, retours de l'enseignant et éventuels incidents. Ne publier aucun résultat nominatif d'élève; distinguer dépenses, recettes encaissées et valorisation du bénévolat.

Adapter la séance au niveau : au **collège**, privilégier formats actifs et concrets du catalogue (quiz, EcoBac proposé, tri/prévention, pollution de l'eau avec objets factices, biodiversité, cleanwalk encadrée, lecture simple de carte et vérification des sources); au **lycée**, proposer débat et démarche scientifique (protocole d'observation, cartographie et limites de couverture, unités et incertitudes, exploitation agrégée des données de cleanwalk, comparaison d'hypothèses et restitution). Le [catalogue documentaire des ateliers](../plans/ateliers-sensibilisation/README.md) est un inventaire `PLAN`, pas une preuve de séances réalisées : EcoBac reste une extension proposée du quiz, et aucune fonctionnalité ou offre pédagogique ne doit être promise sur la seule base du catalogue. Voir aussi l'[ambition territoriale parisienne](./ambition-territoriale-paris.md).

Benchmark et dispositifs vérifiés le 25 décembre 2026; les pages d'offres et appels peuvent évoluer.

### Référence de marché partielle

À la consultation du 17 octobre 2026, [Happy Unity](https://www.happy-unity.com/team-building/atelier-eco-responsable) affichait, pour **un atelier différent** de fabrication de produits écoresponsables, une grille publiée de **990 EUR HT jusqu'à 10 personnes, 1 190 EUR HT jusqu'à 20 et 1 390 EUR HT jusqu'à 30**, limitée aux Hauts-de-France, avec un devis ailleurs. C'est un repère du marché de l'animation RSE, **pas une preuve du juste prix d'une cleanwalk CleanMyMap**. Les prix ci-dessus restent des hypothèses internes à tester, et ne découlent pas mécaniquement de ce comparateur.

## 5. Trois offres pilotes prioritaires

### A. « Cleanwalk entreprise » : prix test 900 EUR par événement

**Hypothèse de périmètre** : groupe d'environ 20 personnes, événement local, préparation logistique raisonnable, animation, matériel de collecte défini, consignes de sécurité, collecte des mesures disponibles et bilan factuel de l'action.

**À chiffrer au devis** : déplacement, consommables, autorisations, assurance, nombre d'animateurs, traitement et filière des déchets, équipement de protection, accès du site, taille et durée du groupe, photos consenties, restitution.

**Livrable** : compte rendu daté, participants effectivement recensés selon la source, quantité de déchets selon la mesure disponible, photos autorisées, limites méthodologiques et rapport. Ne pas promettre un résultat physique garanti, un nettoyage intégral ou une certification RSE.

**Critère de vente** : au moins un organisateur accepte un devis écrit et un périmètre livrable ; relevé du temps et de la marge après réalisation.

### B. « Programme territorial » : prix test 4 000 EUR par an

**Hypothèse de périmètre** : accompagnement d'une commune ou d'un réseau local pour préparer plusieurs opérations, exploiter les données publiques autorisées, produire des points de situation périodiques et un bilan annuel. **Ce prix ne comprend pas** une surveillance exhaustive des rues, une garantie de propreté, un service d'astreinte ni une plateforme dédiée avec toutes les données privées du territoire.

**Livrables** : calendrier et résultats des opérations suivies, cartographies contextualisées, limites de couverture, synthèses de mobilisation, propositions de priorisation clairement présentées comme recommandations.

**Condition** : déterminer au cas par cas si le financement relève d'un marché/prestation ou d'une subvention, selon le besoin et l'initiative réels. Valider le périmètre géographique et les données admissibles avant toute affirmation.

### C. « Partenaire fondateur » : contribution test 2 000 EUR par an

**Hypothèse de périmètre** : soutien à l'infrastructure, au matériel ou à un programme environnemental précis, avec communication factuelle limitée à l'existence du soutien et un compte rendu des dépenses et activités financées.

**Condition** : qualifier séparément mécénat ou parrainage selon les contreparties réelles. Pas de promesse de réduction fiscale, de publicité déguisée en don, de droit de regard éditorial ou de logo imposé dans les espaces citoyens.

### Pourquoi les prestations avant l'abonnement ?

- Les fonctionnalités nécessaires à une **offre accompagnée** sont en partie présentes, et les lacunes peuvent être compensées explicitement par un travail humain contractualisé.
- Un **abonnement professionnel** exige des droits d'accès organisationnels vérifiés, une capacité de support récurrent, des conditions contractuelles et une valeur démontrée chaque mois.
- Les petites associations disposent souvent de budgets limités ; elles ne sont pas le meilleur segment à facturer dès le lancement. Préserver un socle gratuit augmente la compatibilité avec la mission d'intérêt collectif.


### Lecture commerciale : autonomie, accompagnement et engagement local durable

**PLAN / PROPOSITION, 28 novembre 2026.** La [stratégie de différenciation entreprise](./persona-entreprise-rse.md#différenciation-face-aux-campagnes-nationales-et-aux-outils-rse) explicite le concept pilote « Adoptez un territoire », la complémentarité avec World Cleanup Day et le Mégothon, les besoins à tester et les limites scientifiques. Les trois modes d'engagement suivants regroupent les offres déjà définies dans ce modèle, sans nouveaux tarifs ni priorité de développement.

| Mode | Valeur testée | Financement de référence |
| --- | --- | --- |
| Entreprise autonome | Utiliser les parcours essentiels existants pour organiser ses actions sans accompagnement individuel ni service garanti | Gratuit pour le socle essentiel ; aucune extension privée ou service professionnel promis |
| Entreprise accompagnée | Préparation, animation, matériel défini, sensibilisation et bilan d'une action | Offre A et fourchette cleanwalk de la section 4 ; prix test 900 EUR, fourchette 500 à 2 000 EUR / événement |
| Entreprise engagée | Financer ou co-construire un programme local récurrent avec les acteurs de terrain, éventuellement sans présence de salariés | Programme de nettoyage d'une zone (section 4), fourchette exploratoire 1 000 à 5 000 EUR / an ; ou mécénat/prestation selon le contrat réel |

Le scénario annuel de quatre collectes et deux ateliers du persona ne constitue pas un forfait garanti dans cette fourchette. Chiffrer séparément le temps humain, la logistique, le matériel, l'assurance, le suivi des mesures, les ateliers, les rapports et le support ; ajuster le volume ou le prix à la capacité et au coût complet. Les prix test des offres A, B et C ne s'additionnent pas automatiquement ; ne pas facturer deux fois une activité financée. Un programme pour une entreprise financeuse n'est pas identique à un marché communal.

Tester d'abord l'usage réel et le renouvellement, en respectant les conditions de portage des sections 2 et 3. La qualification d'une aide d'entreprise dépend de sa contrepartie, de son bénéficiaire et de sa convention. Le financement associatif, les prestations commerciales et les contributions en nature restent distincts ; aucune réduction fiscale, certification RSE, garantie de propreté ou attribution exclusive des résultats n'est promise. Le mécénat de compétences et la mise à disposition de salariés sont à qualifier avec les employeurs et les organisateurs. La validation économique reste soumise aux sections 9 et 12.


## 6. Abonnements : pistes, pas chantier immédiat

| Client | Hypothèse tarifaire | Contenu finançable | Dépendance principale |
| --- | ---: | --- | --- |
| Citoyen, bénévole, association ordinaire | Gratuit | Parcours essentiels et données publiques autorisées | Maintien des fonctions gratuites |
| Entreprise organisant plusieurs collectes | **79 à 149 EUR / mois** à tester | Accompagnement, historique propre, support et rapports récurrents | Scope d'organisation réel, budget support, consentements |
| Collectivité, réseau multi-organisations | **2 000 à 8 000 EUR / an** à tester | Mise en place, support, exports et suivi convenus | Contrats de territoire, propriété des données et AuthZ serveur |

Les offres « espace professionnel » et « hébergement + support » ne doivent pas être additionnées comme si elles représentaient nécessairement des marchés indépendants. Choisir une seule formule claire pour chaque client.

**Règle AGPL-3.0-only :** vendre l'hébergement, le déploiement, l'assistance, l'intégration ou une prestation liée au logiciel est possible ; ne pas promettre une licence **exclusive** sur le code déjà librement distribué. Respecter les obligations de l'AGPL pour les versions modifiées accessibles par réseau, les droits des contributeurs et les licences tierces. Références : [`../../LICENSE`](../../LICENSE), [`../legal/README.md`](../legal/README.md), [GNU AGPL](https://www.gnu.org/licenses/agpl-3.0.html).

**Décision de développement :** pas de paywall, d'abonnement Stripe, de facturation récurrente ni de nouvelle table `organizations` uniquement « parce que l'offre pourrait se vendre ». Revenir à ce chantier après au moins deux cas réels de besoin récurrent documentés, avec sécurité et coûts compatibles.

## 7. Simulation des recettes annuelles : trois scénarios

**Méthode** : scénarios de volume × prix, purement exploratoires, sur 12 mois complets. Tous les montants en EUR, hors TVA éventuelle, **avant charges**. Un « partenaire » désigne ici une contribution annuelle ; sa qualification comptable/fiscale dépendra de la convention. Les offres sont alternatives lorsque leurs périmètres se recouvrent : ne pas facturer deux fois une même prestation.

| Flux et hypothèses | Prudent | Intermédiaire | Développement soutenu |
| --- | ---: | ---: | ---: |
| Cleanwalks | 6 × 750 = **4 500** | 12 × 1 100 = **13 200** | 24 × 1 300 = **31 200** |
| Ateliers | 4 × 400 = **1 600** | 8 × 500 = **4 000** | 12 × 600 = **7 200** |
| Conventions territoriales | 1 × 2 500 = **2 500** | 2 × 4 000 = **8 000** | 4 × 6 000 = **24 000** |
| Partenaires financiers | 2 × 750 = **1 500** | 3 × 2 000 = **6 000** | 5 × 3 000 = **15 000** |
| Rapports spécifiques | 0 | 3 × 750 = **2 250** | 5 × 900 = **4 500** |
| Abonnements professionnels | 0 | 0 | 4 × 99 × 12 = **4 752** |
| **Total brut annuel hypothétique** | **10 100 EUR** | **33 450 EUR** | **86 652 EUR** |

Ces totaux sont des sommes arithmétiques de **scénarios arbitraires**, pas des estimations de probabilité, une analyse de marché, ni un budget sécurisé. Le scénario soutenu suppose notamment une capacité d'animation, de prospection et de support significative, **non prouvée**. Le scénario prudent est un exemple d'objectif d'expérimentation, pas un minimum prévisible.

Distinguer dans la comptabilité : chiffre d'affaires commercial éventuel, mécénat, cotisations, subventions, trésorerie encaissée et contributions en nature. Le « total de ressources » ne doit pas devenir indifféremment un « chiffre d'affaires ».

## 8. Économie unitaire et coûts complets

Exemple **hypothétique** d'une cleanwalk facturée 1 000 EUR :

| Poste | Hypothèse |
| --- | ---: |
| Matériel et consommables | 80 EUR |
| Transport et logistique | 90 EUR |
| Assurance imputée à l'événement | 30 EUR |
| Préparation, animation, coordination et rapport : 12 h × 30 EUR/h | 360 EUR |
| **Coût direct et temps valorisé** | **560 EUR** |
| **Contribution après ces coûts** | **440 EUR** |

Ce solde **n'est ni un bénéfice net ni une trésorerie automatiquement disponible** : prospection, administration, maintenance, hébergement, renouvellement du matériel, fiscalité éventuelle et imprévus restent à imputer. Le temps bénévole est une ressource rare, même lorsqu'il ne génère pas de décaissement.

Pour chaque pilote, relever `prix signé`, `recette encaissée`, `frais variables`, `heures bénévoles`, `heures rémunérées`, `coût logistique`, `temps de préparation`, `satisfaction`, `incident`, `livrable livré`, `réachat ou renouvellement`. Ne jamais convertir implicitement la valeur du bénévolat en recettes de trésorerie.

## 9. Priorités économiques pour orienter la roadmap

Le document produit [`roadmap-priorisee.md`](./roadmap-priorisee.md) reste **l'unique source de l'ordre de développement**. Le tableau ci-dessous énonce les **arguments économiques** à y intégrer, pas une seconde roadmap autonome. La priorité commerciale ne remplace jamais la sécurité, les contrats d'accès, la fiabilité des données et les P0 terrain/rapports.

| Opportunité | Délai potentiel avant première vente | Effort technique supplémentaire | Hypothèse de revenu | Orientation |
| --- | --- | --- | --- | --- |
| Offre accompagnée cleanwalk et atelier | Court si opérateurs, assurance et autorisations disponibles | Faible à modéré ; réutiliser Actions et Reports | 250 à 2 000 EUR par opération | **Tester d'abord** |
| Rapport personnalisé ponctuel | Court si source admissible et document honnête | Faible à modéré ; consolider le livrable existant | 300 à 1 500 EUR par rapport | **Tester d'abord** |
| Mécénat et soutien de programmes | Variable, dépendant du statut et du partenaire | Faible en logiciel, fort en gouvernance/commercial | 500 à 10 000 EUR / an | **Préparer en parallèle** |
| Convention de suivi territorial | Moyen ; vente institutionnelle et cadrage | Moyen ; intégration humaine et scope de données | 2 000 à 12 000 EUR / an | **Après preuve pilote** |
| Portail payant multi-organisations | Moyen à long | Élevé : AuthZ, modèle organisation, support, facturation | 39 à 199 EUR / mois à tester | **Différer** |
| API/données privées payantes ou exclusivité territoriale | Non retenu | Élevé et risqué | Non évalué | **Exclure** |

**Séquence de validation commerciale recommandée** (jalons de preuve, sans calendrier ou revenu garanti) :

1. **Jalon 0, portage et sécurité** : clarifier la structure qui peut signer et facturer, les droits du logiciel et des données, le contrat et l'assurance. Aucune anticipation de la création de l'association.
2. **Jalon 1, offre minimale** : rédiger deux fiches de prestation simples, avec périmètre, coût complet estimé, exclusion de certification et conditions de sécurité, sans développer de nouveau produit.
3. **Jalon 2, découverte du payeur** : échanger avec plusieurs responsables RH/RSE, associations et collectivités ; noter problème, fréquence, budget, processus d'achat, objections et conditions nécessaires.
4. **Jalon 3, pilotes contractuels** : obtenir des accords écrits, réaliser au moins un événement et une restitution, comptabiliser coûts et temps, enregistrer les retours.
5. **Jalon 4, récurrence** : chercher un deuxième événement, un renouvellement, une convention ou un partenaire financeur réel.
6. **Jalon 5, industrialisation conditionnelle** : prioriser uniquement les fonctions demandées à plusieurs reprises et dont la réalisation humaine devient trop coûteuse ; envisager alors périmètres organisationnels et abonnements.

Aucun seuil quantitatif ci-dessus n'est un KPI observé ; ce sont des **critères de décision proposés**. La roadmap peut détailler leur vérification sans figer une livraison technique anticipée.

### Critères avant de développer une fonction potentiellement payante

Exiger une réponse étayée aux questions suivantes :

1. Quel acheteur précis la demande et pour quel problème ?
2. Quel budget, preuve de volonté de payer et fréquence de réutilisation ?
3. Pourquoi les fonctions et exports existants avec assistance humaine ne suffisent-ils pas ?
4. Quelles dépendances AuthN/AuthZ, RGPD, contrat de données, assurance, fiscalité, licences, maintenance et support ?
5. Quelle amélioration attendue du temps de travail, de la qualité du livrable ou de la marge ?
6. Quel test pilote et quel critère d'arrêt si la demande ne se matérialise pas ?

Ne pas déplacer les P0 fiables du parcours bénévole ou des rapports au profit d'une fonctionnalité spéculative. Prioriser la qualité du livrable et l'usage réel sur le nombre de pages, les mécanismes de paiement ou le perfectionnement esthétique.

## 10. Conditions juridiques, scientifiques et éthiques

### Transparence et indépendance

- Aucun client, mécène ou partenaire n'achète un rôle privilégié, une capacité de modération, une priorité des signalements, une modification des méthodes ou des classements.
- Aucun contrat n'autorise à afficher des mesures fictives, des volumes « économisés » non mesurés, des labels « certifiés » non établis ou des comparaisons de pollution présentées comme observations temps réel.
- Aucune vente de données personnelles ni d'accès non autorisé aux données de participation, photos, GPS, messagerie ou identité. Les données ouvertes restent accessibles selon les contrats de publication et les droits tiers.
- Les soutiens financiers et contreparties sont traçables et compréhensibles pour les usagers. Les partenaires ne dictent ni la modération ni la qualité des données.

### Gouvernance et conformité avant encaissement

- Vérifier statuts, gouvernance désintéressée, capacité à facturer, compte bancaire au bon nom, assurance RC et modalités de sécurité terrain.
- Séparer les circuits de l'association et de la microentreprise : compte, budget, comptabilité, contrats, factures, recettes et dépenses ne doivent pas être confondus. Pour chaque flux mixte, conserver le cocontractant réel, le bénéficiaire économique et la justification de l'affectation.
- Si la microentreprise fournit une prestation à l'association, documenter le besoin, le prix, le contrat, la décision indépendante, le déport du fondateur et la preuve du service rendu. `LEGAL_REVIEW_REQUIRED` avant signature ou paiement.
- Examiner activité lucrative, impôts commerciaux et TVA. Le montant d'une prestation n'établit pas à lui seul le traitement fiscal.
- Séparer mécénat, parrainage, subvention, prestations et cotisations dans les conventions et la comptabilité. Aucun reçu fiscal sans éligibilité légalement établie ; rescrit si pertinent.
- Clarifier la titularité de la marque, la licence du logiciel, les conventions d'exploitation, les fournisseurs et les responsabilités RGPD avant transfert vers une future association.
- Pour SPOGOMI, tester seulement la possibilité d'un contrat professionnel de développement, de configuration ou d'assistance événementielle ; ne pas présenter de partenariat signé, de licence officielle ou de revenu acquis.
- Éviter de déclarer un statut ESS, ESUS, partenaire officiel SPOGOMI, programme certifié ou autorisation territoriale non acquis.

Sources internes : [`../legal/association-ess-transition-plan.md`](../legal/association-ess-transition-plan.md), [`../legal/README.md`](../legal/README.md), [`../architecture/data-governance.md`](../architecture/data-governance.md), [`../security/authz-authn-regles.md`](../security/authz-authn-regles.md), [`SCIENTIFIC_PROTOCOL.md`](./SCIENTIFIC_PROTOCOL.md). Pour le cadrage à revalider : [Service-Public, cumul d'activités du micro-entrepreneur](https://entreprendre.service-public.fr/vosdroits/F33339), [Associations.gouv.fr, rémunération des dirigeants](https://associations.gouv.fr/faq/thematiques/dirigeants/remuneration) et [guide officiel sur les conflits d'intérêts](https://associations.gouv.fr/sites/default/files/2025-10/Investir-2.pdf).

## 11. Budget de fonctionnement à documenter

Distinguer dépenses observées, devis, hypothèses et inconnues pour :

- domaine, infrastructure, API, services et stockage ;
- qualité/sécurité, supervision, maintenance et développement ;
- assurance, banque, comptabilité, obligations légales ;
- matériel et logistique de terrain ;
- transport, animation, achats, gestion des déchets et sécurité ;
- communication, prospection, préparation de dossier et relation partenaire ;
- prestataires externes, éventuels emplois et rémunérations ;
- bénévolat valorisé **hors trésorerie** ;
- réserve opérationnelle et imprévus.

Aucun budget de dépenses annuel global n'est fixé tant que des coûts observés ou devis n'ont pas été réunis.

## 12. Questions à valider et critères de stabilisation

### Questions

1. Quel segment rencontre le problème le plus fréquent et le plus coûteux ?
2. Qui utilise CleanMyMap, qui en bénéficie et qui dispose réellement d'un budget ?
3. Quelle fonction produit assez de valeur pour justifier un contrat plutôt qu'une simple aide gratuite ?
4. Quelle part doit rester un commun accessible et quelle part peut devenir un service financé ?
5. Quelle combinaison de ressources réduit la dépendance à un financeur unique ?
6. À quelles conditions une activité économique reste-t-elle compatible avec la structure juridique retenue ?

### Passage de `PLAN` à une stratégie étayée

Le modèle pourra être stabilisé lorsqu'existeront au minimum :

- des entretiens avec des acheteurs documentés ;
- au moins une proposition de valeur et un périmètre testés sur un besoin réel ;
- des prix ou devis réellement acceptés, distincts des prix hypothétiques ;
- un budget de coûts fondé sur des mesures et des devis ;
- une analyse juridique, fiscale, assurantielle et contractuelle adaptée ;
- au moins un scénario de recettes avec des clients et conventions **identifiés**, sans le confondre avec des recettes déjà encaissées ;
- une mesure du temps et de la qualité des prestations pilotes.

**Critère d'arrêt :** si les acheteurs ne valorisent pas la prestation, si les risques contractuels dépassent les moyens disponibles ou si la contribution après coûts est trop faible, **ne pas construire un module payant pour compenser l'absence de demande**. Réduire le périmètre, proposer une prestation adaptée ou rechercher un financement de projet plus cohérent.

## 13. Concurrence, SWOT synthétique et approche IA (cadrage 26 décembre 2026)

> **Statut : `PLAN / SYNTHÈSE` — synthèse de présentation alignée sur l'état du dépôt et des vérifications publiques du 26 décembre 2026.** Elle ne remplace ni les contrats techniques, ni les règles juridiques, ni les critères de validation ci-dessus.

### 13.1 Concurrence et positionnement

- **Utilisateurs (accès gratuit)** : bénévoles citoyens, associations environnementales locales, étudiants et établissements scolaires.
- **Clients et financeurs cibles (`PLAN`)** : entreprises (RSE, RH, team building), collectivités territoriales, fondations, mécènes et laboratoires de recherche (conventions spécifiques).
- **Concurrents directs** : plateformes et applications de cartographie, de signalement ou d'organisation de cleanwalks (**Cleanwalk.org**, **Trash Spotter**, **Litterati**, **Clean4Green / Clean4Public**), ainsi que les dispositifs propres aux grands réseaux de collecte (Cleanwalker, World Cleanup Day France).
- **Concurrents indirects** : plateformes généralistes de bénévolat (**JeVeuxAider.gouv.fr**), prestataires d'animation et de team building RSE, et **outils informels** (réseaux sociaux, formulaires et tableurs Excel).
- **Avantages différenciants** : gratuité pour les citoyens, code open source (`AGPL-3.0-only`), autonomie technique, boucle terrain réunie dans une même plateforme (carte, itinéraires piétons multi-groupes, suivi de collectes, bilans PDF/CSV/Markdown, module événementiel type SPOGOMI et supports pédagogiques), sans vente de données personnelles ni de priorité de modération.

### 13.2 SWOT synthétique

| Dimension | Points retenus |
| --- | --- |
| **Forces** | Autonomie et faibles coûts de développement, code open source (`AGPL-3.0-only`), connaissance du terrain, premiers relais locaux, complémentarité numérique et pédagogique |
| **Faiblesses** | Maintenance et développement assurés seul, ressources financières limitées, notoriété et adoption de la plateforme encore faibles, application mobile en développement, modèle économique non encore prouvé |
| **Opportunités** | Essor de l'ESS et des démarches RSE, dynamique des sciences participatives, politiques publiques de prévention des déchets, mutualisation des ressources associatives (matérielles et humaines), outillage événementiel type SPOGOMI |
| **Menaces** | Difficulté à mobiliser et fidéliser les utilisateurs dans la durée, financement incertain des projets bénévoles, concurrence des plateformes établies, dépendance aux services numériques tiers (hébergement, auth, base de données), méfiance de l'écosystème écologique vis-à-vis de l'IA générative |

### 13.3 Approche IA sobre et optionnelle (`PLAN`)

L'IA générative **n'est pas intégrée** dans le site web courant. Dans l'écosystème des cleanwalks, elle suscite une méfiance légitime (empreinte énergétique et hydrique, crainte de greenwashing). CleanMyMap reste donc **100 % utilisable sans IA** et exclut tout usage imposé ou gadget.

Seules trois pistes optionnelles, sobres et validées par l'humain sont retenues pour évaluation :

1. **OCR sur photos terrain (`PLAN`)** : lecture assistée d'écrans de balance, tickets de pesée et fiches papier (ex. événements SPOGOMI) afin de réduire la ressaisie et les erreurs, avec validation humaine obligatoire.
2. **Estimateur de tokens et d'empreinte IA (socle présent, enrichissements `PLAN`)** : aider à visualiser et réduire le coût et l'empreinte des usages IA (transparence, choix de modèles plus légers, sobriété).
3. **Aide à la synthèse de bilans (`PLAN`)** : produire des synthèses adaptées au public cible à partir de données vérifiées (via l'export structuré existant), uniquement si le gain réel et la sobriété sont prouvés.

### 13.4 Propriété intellectuelle et sécurité (renvois synthétiques)

- **Propriété intellectuelle** : code source propre à CleanMyMap sous **`AGPL-3.0-only`** ([`../../LICENSE`](../../LICENSE)), composants tiers sous leurs licences d'origine, données personnelles exclues de la licence ouverte, nom/logo/identité visuelle réservés.
- **Sécurité et qualité** : authentification Clerk, politiques RLS Supabase, contrôle serveur par rôle, principes du RGPD (minimisation, consentements, séparation privé/public) ; contrôles CI automatisés (CodeQL, OWASP ZAP, SonarQube, OpenSSF Scorecard, Zizmor, détection de secrets, vulnérabilités des dépendances, sauvegardes Supabase avec preuve de restauration) et objectif qualité de 80 % de couverture de tests. Références canoniques : [`../security/README.md`](../security/README.md) et [`../development/TESTING.md`](../development/TESTING.md).
