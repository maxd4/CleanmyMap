# Matrice de réception ENG

## Collectes Actions · projection inverse

| Cas | Attendu |
|---|---|
| Masse, orientation, incorporation et facteur compatibles | Même coefficient que le solveur direct, inversion cohérente |
| Matière inconnue, unité ou filière incompatible | NA et couverture partielle, aucun crédit résiduel |
| Paris 2024, tri multimatériaux | 77 695 / 106 364 ; 75 % et 54,78 % restent hypothétiques |
| Mégots et recyclage indépendants | 500 L/mégot comme équivalence de risque, traitement sans preuve d’incorporation |
| Action historique ou attribution indisponible | Historique conservé, nombre de quotes-parts inconnu |

**PLAN.** Cas à couvrir par tests unitaires, API, PostgreSQL/RLS/concurrence et E2E selon les frontières. Les chiffres ci-dessous sont uniquement des fixtures synthétiques. Ne pas annoncer PASS sans exécution ; rattacher les preuves au candidat exact et suivre R03/R05. Réutiliser les lanes existantes et les preuves compatibles ; ne pas lancer de Supabase local/Docker.

| ID | Lot | Cas | Attendu |
|---|---|---|---|
| B01 | ENG-14 | Calcul anonyme ou sans confirmation | Aucune persistance |
| B02 | ENG-14 | Déclaration 100 kg CO2e vers personnel puis réaffectation autorisée | Personnel 0, organisation 100 ; source unique et historique intact |
| B03 | ENG-14 | Deux déclarations distinctes même fournisseur/période, comptes indépendants | Pas de conflit artificiel |
| B04 | ENG-14 | Relevé collectif et détail inclus | Une seule couverture active ; conflits explicites si périmètre incertain |
| B05 | ENG-14 | Réimport identique, double clic, mutations concurrentes | Idempotence, aucun cumul supplémentaire |
| B06 | ENG-14 | Correction, exclusion, suppression, révision scientifique | Projections réconciliées ; aucune révision additionnée |
| B07 | ENG-14 | Membre ordinaire, responsable, site_manager, non-membre, adhésion révoquée | Droits positifs et négatifs par scope ; aucune lecture étrangère ni détail privé non autorisé |
| B08 | ENG-14 | Deux plans couvrent la même déclaration | Pas de double objectif automatique ; versions effectives uniques |
| B09 | ENG-14 | Cible 50 kg, réalisé 60 kg | Reste 0, surplus 10 ; empreinte IA inchangée |
| B10 | ENG-14 | Déclaration traverse une frontière mensuelle, eau inconnue | Pas de ventilation inventée, NA/couverture |
| B11 | ENG-14 | Ancien membre corrige sa source | Agrégat historique réconcilié sans réouverture de l'accès organisationnel |
| C01 | ENG-15 | 100 kg, deux structures, récupération personnelle de 10 kg puis apport à la première | Historiques 50/50, collectif 45/45 puis attribué 55/45, total physique 100 |

| C00 | ENG-15 | Préparation avec zéro, une ou plusieurs structures, partenaire de soutien et fiche annuaire sans espace | Seules les structures sélectionnées partagent 1/N ; équipes mixtes et effectif global, rattachement opérationnel indépendant |
| C00b | ENG-15 | Réclamation après collecte puis choix personnel | Confirmation requise, choix indépendant ou structure déclarée, aucune adhésion ni droit créé ; liaison manuelle ordinaire refusée |
| C01b | ENG-15 | Structure sans espace, puis activation vérifiée | Part réservée puis retrouvée sans duplication |
| C01c | ENG-15 | Apport externe refusé puis autorisé, retrait ou correction concurrente | Autorisation active, révision unique, audit et conservation |
| C01d | ENG-15 | Métrique inconnue, collecteurs incomplets et arrondis | NA conservé, aucun crédit non démontré, somme conservée à la précision publiée |
| C02 | ENG-15 | Membre de deux entreprises choisit l'une | Une seule affectation effective ; concurrent refusé ou idempotent |
| C03 | ENG-15 | Action interne, sur invitation, externe publique, individuelle | Seules parts admissibles ; aucune publication privée, aucune substitution d'organisateur |
| C04 | ENG-15 | Inscription seule, présence en attente, non collecteur, action annulée | Aucun crédit de réalisation |
| C05 | ENG-15 | Part mesurée, estimée, manquante, source tronquée | Provenance, NA et couverture correctes ; aucune imputation arbitraire |
| C06 | ENG-15 | Révision d'une part de 5 à 3 kg | Une seule part effective de 3 kg, recalcul des objectifs |
| C07 | ENG-15 | Part affectée à l'entreprise, partage de preuve, changement de bénéficiaire | XP, badges, participation et total physique invariants ; partage distinct d'affectation |
| C08 | ENG-15 | Même part affectée à deux plans | Allocation totale limitée à la part admissible |
| C09 | ENG-15 | Adoption d’un objectif et collecte antérieure | Progression initiale nulle, aucune affectation automatique |
| C10 | ENG-15 | 100 kg disponibles, 60 puis 40 kg sur deux objectifs | Solde nul, dépassement et concurrence refusés |
| C11 | ENG-15 | Source réduite après mobilisation | Déficit corrigé sur les affectations récentes, audit et notification |
| C12 | ENG-15 | Publication et révocation, source modifiée | Agrégats autorisés uniquement, progression périmée masquée |
| B12 | ENG-14 | Rattachement personnel ou organisation active | Un seul bénéficiaire, anciens doublons à résoudre explicitement |
| D01 | ENG-16 | Don prévu 50 EUR, versé puis documenté | Une seule dépense de 50 EUR ; CO2e NA sans preuve compatible |
| D02 | ENG-16 | Don 50 EUR et 25 USD | Montants séparés, pas de conversion forcée |
| D03 | ENG-16 | Contribution annulée, corrigée ou transférée | Progression réconciliée et audit minimisé |
| D04 | ENG-16 | Démarche administrative terminée sans facteur | Jalon réalisé, impact physique NA |
| D05 | ENG-16 | Justificatif d'un autre membre, URL directe, identifiant falsifié | Accès refusé, pas de fuite ni de publication |
| D06 | ENG-16 | Réduction climatique identifiée déjà affectée | Pas de double revendication ; conflit détectable |
| D07 | ENG-16 | Sobriété future, quantité de réemploi, preuve absente | Séparation du bénéfice futur et des émissions passées |
| U01 | ENG-17 | Enregistrement personnel/entreprise depuis le calculateur | Consentement explicite, un seul moteur et un seul bilan effectif |
| U02 | ENG-17 | Changement rapide d'organisation/site, requête tardive, révocation | Pas de données obsolètes ou fuite interscope |
| U03 | ENG-17 | Action collective puis affectation volontaire d'une part externe | Historique, objectifs, part et organisateur cohérents |
| U04 | ENG-17 | Déclaration don et démarche, modification/annulation | Progression visible, niveaux de preuve distincts |
| U05 | ENG-17 | PDF/CSV privé membre/manager/site_manager/non-membre | Respect permissions, minimisation, ancienne génération historique ; aucune bibliothèque publique |
| U06 | ENG-17 | FR/EN, desktop/mobile, clavier, vide/NA/erreur | Parcours accessible sans faux succès |
| U07 | ENG-17 | Scénario annuel fictif de 20 milliards de tokens, horizon court puis long | Recommandations et suivi cohérents avec les versions reçues, aucun résultat IA recalculé par l'UI |

## Invariants transverses

### Valorisation ENG-15

| Cas | Vérification |
| --- | --- |
| V01 | Maintien et apport positifs confirmés donnent le même badge personnel sans XP. Une réclamation conserve son badge propre. |
| V02 | Les changements de destination, révocations et corrections reconstruisent une seule reconnaissance stable. Une lecture indisponible conserve les droits existants. |
| V03 | Deux structures contributives sélectionnées et résolues reconnaissent l’action. Un partenaire seul, un doublon ou une identité non résolue ne suffisent pas. |
| V04 | Les seuils 25, 50, 75 et 100 % reculent après correction ou révision de cible. Aucun XP ou badge supplémentaire. |
| V05 | Les historiques Mohs et XP restent fondés sur les mesures personnelles. Les vues publiques ne divulguent aucune destination individuelle. |

- Somme des parts physiques attribuables <= total source compatible ; somme des allocations de progression <= part effective. Une vue opérationnelle n'est pas une source de crédit additionnelle.
- Un événement réalisé, une source IA ou une contribution financière possède une seule identité effective ; révision et correction ne sont pas une deuxième réalisation.
- Aucun retrait de l'empreinte historique ; pas de conversion euro, litre de risque hydrique, kg de déchets ou énergie fossile en compensation IA.
- Absence d'accès non autorisé par API, RLS, exports, changement de scope, pagination, erreurs, caches ou filtres permettant une réidentification. Les droits restent dérivés du serveur.
- Aucun commit non attesté, aucune migration distante non autorisée, aucune modification hors lot. Après réception, mise à jour des owners et retrait des candidats consommés.

## Frontière Actions et collecte

La réception du formulaire de collecte relève des owners Actions et déchets.
Vérifier aux frontières la conservation du total hors mégots, les zéros
explicites, les modes indépendants, les quatre combinaisons d'orientation et
l'absence de prix privé dans les projections publiques. Une orientation
déclarée ne constitue aucune preuve d'incorporation et n'altère pas les
déclarations historiques d'empreinte IA. Les preuves de migration et de
permissions du prix privé restent à vérifier dans la lane PostgreSQL.
