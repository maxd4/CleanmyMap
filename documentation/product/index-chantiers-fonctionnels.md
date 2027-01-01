# Index de découverte des 13 chantiers fonctionnels

**Rôle :** index documentaire thématique, distinct de la [file d'exécution](../../AI_WORKFLOW.md#file-opérationnelle-de-prompts) et des [plans de référence](../plans/README.md).

> **Statut : `CURRENT` / index documentaire**, mise à jour du 1er décembre 2026 après deux passes hybrides, sur `1200d6c312e7151581debdc3d768de98784cce88` (revue initiale du 27 novembre sur `47db47ea289cbdcbfac77483d18e818ba2a2d5a0`). Le statut `CURRENT` porte uniquement sur le rôle d'indexation documentaire et ne constitue ni une preuve de fonctionnalité livrée, ni une nouvelle roadmap, ni une autorisation de lancer simultanément tous les chantiers. Les propriétaires spécialisés restent les seules sources de leurs contrats et arbitrages. Les points ci-dessous sont des résumés de routage, non des spécifications concurrentes.

## Mode d'emploi

Partir de la [roadmap priorisée](roadmap-priorisee.md) pour décider de l'ordre, puis de l'[index des routes](../pages_site/INDEX.md) et des sources spécialisées ci-dessous. Les plans temporaires de réception sont indexés dans [specs/README.md](../specs/README.md). Lire les contrats réellement consommés et leurs tests avant de qualifier une capacité comme manquante, de modifier une source ou de préparer un lot.

- **Socle documenté** : capacité décrite dans une source CURRENT au SHA de référence. Son fonctionnement, sa CI et son déploiement doivent être prouvés séparément. Ne pas recréer le socle.
- **Backlog à requalifier** : idée dans un inventaire, une liste ouverte ou une ancienne spécification ; son absence effective du code n'a pas été auditée.
- **PLAN / CANDIDATE / conditionnel** : périmètre que sa source qualifie explicitement de futur ou de candidat ; la présence de fichiers préparés ne démontre pas leur intégration.
- **NON_PERTINENT / NON_GAMIFIED / HISTORY** : décisions négatives ou anciens états à respecter, et non tâches à réouvrir.
- Les fiches indiquent les dépendances et les résultats attendus à la lecture des plans. Les suggestions de séquencement et de réception sont des recommandations de cadrage, pas des décisions d'activation supplémentaires. Aucun seuil scientifique, droit, budget ou engagement externe n'est modifié ici.

| ID | Chantier | Source de décision ou d'orientation principale | État de réception / suite |
|---|---|---|---|
| 01 | Apprentissage et pédagogie | [Bloc Apprendre](../pages_site/routes/05-apprendre/apprendre-README.md) ; [file Sheets](../../AI_WORKFLOW.md#file-opérationnelle-de-prompts) | PARTIEL : correctif de progression publié et candidat consommé ; propositions opérationnelles dans Sheets. |
| 02 | Quiz et mémorisation | Même backlog + [rappels cognitifs](specification-rappels-cognitifs.md) | Socle existant ; requalifier révision et preuves anti-rejeu. |
| 03 | Mode École | Même backlog, section 5 | LEARN-4 reçu selon le registre ; extensions scolaires à requalifier. |
| 04 | Cartographie et prédiction de la pollution | [Heatmap et pilote](../architecture/paris-street-pollution-heatmap.md) ; [index des plans](../plans/README.md) | Pilote documenté ; calibration et généralisation non prouvées. |
| 05 | Itinéraires intelligents et sciences participatives | [Calibration du planner](../plans/calibration-scientifique-planner.md) | Socle planner ; calibration et preuves terrain ouvertes. |
| 06 | Interopérabilité et données externes | [Synchronisation](../plans/synchronisation-actions-externes.md) ; [API Engagement](../plans/interoperabilite-api-engagement.md) ; [données externes](../plans/donnees-externes-cartographie-dechets.md) | SYNC-A intégré selon le registre ; réception SQL et droits externes à qualifier. |
| 07 | Communauté et engagement citoyen | [Dimension communautaire](dimension-communautaire.md) | Socle existant ; messagerie et notifications mobiles à recevoir. |
| 08 | Objectifs, défis et campagnes | [Objectifs mesurables et progression collective](../features/reports/impact-goals-and-progression.md) | PLAN : étendre les campagnes existantes seulement après qualification. |
| 09 | Rapports d'impact et parcours scientifique | [Paramètres rapports](../features/reports/reports-generation-parameters.md) ; [décisions ouvertes](decisions-en-attente.md) | Quatre onglets publiés ; réception fonctionnelle et extensions ouvertes. |
| 10 | Entreprises, associations et RSE | [Contrat organisations CURRENT](../features/enterprise-organizations-CURRENT.md) ; [persona](persona-entreprise-rse.md) | Socle organisations et rapports privés intégrés ; dossier `entreprise-rse` retiré. |
| 11 | Empreinte environnementale de l'IA | [Passation](../specs/empreinte-ia/README_CODEX.md) ; [arbitrages 24](../specs/empreinte-ia/SPECIFICATIONS_PLAN/24_ARBITRAGES_PREUVES_ET_PRIORITES.md) | Socle publié dans Rapports ; réception SQL/RLS/E2E et lot 3 ouverts. |
| 12 | Parcours mobiles natifs | [Contrat mobile CURRENT/PLAN](../../apps/mobile/README.md) ; [gouvernance mobile](../../apps/mobile/AGENTS.md) ; [benchmark des 22 guides](../../apps/mobile/design-reference/README.md) | A–H sont intégrés aux owners runtime en `DEVELOPMENT`. Réception globale `PARTIEL` tant que les preuves intégrées, appareil Android/iOS et PostgreSQL/RLS applicables manquent. Pause/reprise métier, feed personnalisé, push et partage avancé restent `PLAN`. |
| 13 | Extension de la gamification | [Moteur](../features/gamification/GAMIFICATION_ENGINE.md) ; [inventaire gamification](../product/gamification-inventory.md) | REÇU (`engagement-expansion-v2`) : 18 mécaniques intégrées et réconciliées ; décisions futures maintenues `PLAN` dans l'inventaire ; transition `economy v3` suivie par `SPEC-GCAL-001`. |

## Réception après les deux passes hybrides (1er décembre 2026)

**Portée.** Les statuts ci-dessus orientent la reprise, sans audit exhaustif de tous les backlogs. Aucun des 13 chantiers n'est déclaré intégralement clos par ces deux passes. Les corrections publiées ne sont pas à refaire ; les preuves isolées ne valent pas intégration. Les commits et les propriétaires ci-dessous restent les références, non un nouveau journal d'exécution permanent.

| Lot / preuve | Résultat et action restante |
|---|---|
| 01 : intégrité Apprendre | Candidat [d393805](https://github.com/maxd4/CleanmyMap/commit/d393805daf64ac01906dd0da3173cf435141c8dd) consommé par [b5fbfc8](https://github.com/maxd4/CleanmyMap/commit/b5fbfc8cba8c4a029e1804e600e0370910e38d62), désormais ancêtre de main. Le module `apps/web/src/lib/learning/learn-progress.ts` et son test relus au SHA de revue rejettent les identifiants hérités du prototype et réintègrent la dernière page dans l'historique normalisé. Les trois artefacts temporaires ont été supprimés. Le commit rapporte Vitest ciblé 8/8, typecheck Web et ESLint ciblé PASS ; [CI du merge](https://github.com/maxd4/CleanmyMap/actions/runs/46735647706) : web-tests, web-static et web-build PASS, CI globale FAIL. Ne pas régénérer le candidat ni relancer ces tests par routine ; preuves navigateur/production non établies. |
| 12 : mobile | Les premières passes historiques avaient rapporté 8 scénarios isolés (découverte 5, historique 3), puis le commit [91cf208](https://github.com/maxd4/CleanMyMap/commit/91cf208bf1bcf41e6c4f01c8ddc1b8d463b1cc79) avec 15 scénarios isolés et trois contrats typecheckés (notifications 5, géométrie 6, participation 4). Ces preuves ne validaient pas de runtime. Depuis, A–H ont été transférés dans les owners actuels; voir le [contrat mobile](../../apps/mobile/README.md). La réception globale reste `PARTIEL` : appareil Android/iOS et preuve PostgreSQL/RLS dédiée à F/H non établis. Le dossier candidat a été supprimé après transfert des décisions durables et PLAN. |
| 13 : gamification | [c984422](https://github.com/maxd4/CleanmyMap/commit/c984422b5c615581a9434cf0d0b8534027d88669) préserve les familles de récompenses dont les preuves sont incomplètes ; la logique de préservation est présente dans le plan de réconciliation relu. [6fef0d6](https://github.com/maxd4/CleanmyMap/commit/6fef0d6e41aaf5ada7d36d73f5023b19e61f0e37) corrige le CTA Brigade Verte, audit strict déclaré PASS dans [cde867e](https://github.com/maxd4/CleanmyMap/commit/cde867ef004799343720028debed8bfdf0d24829). [436242e](https://github.com/maxd4/CleanmyMap/commit/436242e03a6269fee9c72d55ad75630382c285c2) clôt la réconciliation des cinq actions historiques Brigade Verte ; [preuve SQL éphémère](https://github.com/maxd4/CleanmyMap/actions/runs/46704747480) PASS, lecture distante rapportée dans le commit. Le [moteur économique V3](../features/gamification/GAMIFICATION_ENGINE.md) dispose d’une procédure de reconstruction protégée. Une activation en production reste soumise à une autorisation distincte. |

**Réception transversale.** L'audit critique `cross-spawn` ayant bloqué la CI du premier candidat a fait l'objet du correctif [faa3bd9](https://github.com/maxd4/CleanmyMap/commit/faa3bd9b17e39b32d15b9edb8bf67310825f988a). La [CI du deuxième candidat](https://github.com/maxd4/CleanmyMap/actions/runs/46734414673) et la [CI du SHA de revue](https://github.com/maxd4/CleanmyMap/actions/runs/46744364802) sont néanmoins en échec sur `dependency-audit` : avis HIGH identifiés pour `minimatch` et `ws`, autres diagnostics `UNKNOWN_ADVISORY` à qualifier. Les jobs métier non exécutés ne sont pas des PASS. CodeQL du SHA de revue et [surveillance Supabase read-only](https://github.com/maxd4/CleanmyMap/actions/runs/46744846945) PASS ; [E2E Supabase éphémère du merge](https://github.com/maxd4/CleanmyMap/actions/runs/46735647681) FAIL. Le correctif [121dbbd](https://github.com/maxd4/CleanmyMap/commit/121dbbd30544166ba3e180d549110fe77e534038) de configuration Clerk des candidats isolés est publié, mais ne prouve pas une réception navigateur. V8 demeure informatif selon `AGENTS.md` au SHA de revue ; ne pas contourner les autres validations obligatoires.

**Ordre de reprise recommandé, à confronter à la roadmap.** Corriger/qualifier les échecs obligatoires et achever les preuves du parcours cœur (Actions, rapports, droits) ; poursuivre en parallèle les lots réellement indépendants. Pour le mobile, recevoir les tranches déjà préparées par dépendances, GPS/offline et intégration avant enrichissements, messagerie après son owner Web. Pour la gamification, recevoir le moteur et l'économie séparément, sans reconstruire ni activer V3 prématurément. Pour les autres familles, requalifier les propositions dans leurs sources propriétaires avant de produire un candidat ; aucun partenariat, jeu de données ni seuil scientifique n'est activé par cet index.

## 01. Apprentissage et pédagogie

**Finalité et surfaces.** Permettre de passer d'une question concrète à un contenu court, sourcé et à une prochaine étape utile. Les pages canoniques du [bloc Apprendre](../pages_site/routes/05-apprendre/apprendre-README.md) sont Comprendre, Bonnes pratiques, S'entraîner et École. Mon empreinte IA est désormais une vue de `/reports?tab=empreinte-ia` ; l'ancienne route `/learn/empreinte-ia` redirige vers cette vue (voir 09 et 11). Le hub et la page Ressources autonomes sont déjà intégrés aux surfaces existantes ; ne pas les recréer.

**Sources de vérité.** [Bloc Apprendre](../pages_site/routes/05-apprendre/apprendre-README.md) et [registre NON_PERTINENT](../pages_site/routes/05-apprendre/apprendre-objectifs-non-pertinents.md) (les propositions opérationnelles sont gérées dans le classeur Google Sheets référencé par [`AI_WORKFLOW.md`](../../AI_WORKFLOW.md#file-opérationnelle-de-prompts)). Les numéros d'origine restent conservés comme repères historiques des décisions.

| Groupe | Périmètre à requalifier | Résultat utile attendu |
|---|---|---|
| Navigation pédagogique (1, 2, 3, 18, 37, 38) | Parcours thématiques courts, progression locale sans compte imposé, prochaine étape, mode 5 minutes, favoris/à revoir et recherche du corpus | Retrouver une notion, reprendre un parcours et accéder à la ressource exacte sans recréer de hub |
| Vulgarisation (4, 5, 8.1, 9, 40) | Glossaire interactif, comparateur d'ordres de grandeur, sélection de travaux pionniers/établis/récents, idées reçues, art et environnement | Définitions, comparaisons homogènes, sources et limites accessibles |
| Politiques environnementales (8.2) | Registre des mesures mondiales, filtre France, identité des décisions européennes, adoption/publication/entrée en vigueur/application, historique versionné et résultats observés | Distinguer objectif annoncé, décision, état juridique et résultat ; revue avant publication |
| Qualité des contenus (34, 35, 36) | Bibliographie/tiroir commun, niveau de preuve, date de vérification | Aucun chiffre ni conclusion sans provenance ; mêmes composants dans le bloc |
| Guides pratiques (10 à 15) | Objets non standard, assistant de tri par matière/état/lieu, diagnostic compost, solutions territoriales, réemploi avant traitement, fiches avant/pendant/après cleanwalk | Une consigne contextualisée et une destination admissible, pas un catalogue de consignes génériques dupliqué |

**Dépendances et limites.** Les solutions locales rejoignent le chantier 06 pour leurs référentiels, et les exercices rejoignent 02. Les contenus suivent le [protocole scientifique](SCIENTIFIC_PROTOCOL.md). Les mini-simulations scientifiques, le module autonome mégots et l'extension autonome de sobriété numérique ont été écartés dans le registre NON_PERTINENT ; ne pas les réintroduire via un nouveau nom. La page Empreinte IA suit ses propres décisions plus récentes (11).

**Réception proposée.** Vérifier chaque idée contre les pages, composants, registre éditorial et tests actuels ; établir les écarts restant réels. Préférer la consultation locale sobre, l'accès clavier, les sources vérifiées et un seul prochain CTA. Les cases non cochées du backlog ne démontrent pas l'absence du runtime.

## 02. Quiz et mémorisation

**Finalité.** Approfondir les connaissances sans créer un LMS ni multiplier des banques de questions. Le quiz et la progression d'apprentissage existent ; réutiliser le moteur individuel et les formats canoniques.

**Sources de vérité.** [Bloc Apprendre](../pages_site/routes/05-apprendre/apprendre-README.md), [spécification des rappels cognitifs](specification-rappels-cognitifs.md) pour les intentions et labels, [cartographie des compétences](../features/quiz/quiz_competences_map.md) pour une analyse contextualisée de la couverture (ne pas traiter son nombre historique de questions comme le catalogue courant). Les règles XP sont celles du [moteur gamification](../features/gamification/GAMIFICATION_ENGINE.md), pas celles du document cognitif.

| Groupe | Périmètre à requalifier |
|---|---|
| Révision (19, 20) | Sessions à partir des notions réellement consultées ; répétition espacée des notions échouées, fragiles et anciennes ; date de prochaine révision et états Nouvelles, Échouées, À revoir, Maîtrisées |
| Maîtrise (21, 26) | Niveaux Découvrir, Comprendre, Appliquer, Analyser ; bilan des acquis, erreurs et ressources recommandées |
| Qualité des questions (22, 23, 24) | Exercices à partir de données publiques qualifiées, unités, interprétation, causalité, sources ; explication et lien utile après réponse |
| Micro-rappels | Mélange thématique, mini-défis et reprises sobres dans les surfaces existantes, selon la spécification cognitive et les arbitrages plus récents |

**Dépendances et limites.** L'ancien document cognitif ne permet pas de contourner le rejet explicite du parcours adaptatif léger (25) ni des passerelles systématiques pédagogie/terrain (39). Les états de révision doivent refléter une preuve réellement disponible ; ne pas inventer de mémorisation ou de suivi persistant. Vérifier la taxonomie réelle (thème, compétence, format) avant de l'utiliser pour les collections du chantier 13 ; une session de démonstration ou scolaire n'est pas une preuve personnelle.

**Réception proposée.** Vérifier le comportement des réponses et des révisions (identité, corrections, reprise, échéances, répétition), éviter le farming et les compteurs divergents, rendre explicite le caractère local ou authentifié du suivi.

## 03. Mode École

**Socle documenté.** Le mode École est une page canonique du bloc Apprendre et une porte d'entrée vers les ateliers. La promesse sans compte élève reste applicable.

**Sources de vérité.** [Fiche d'entrée du bloc](../pages_site/routes/05-apprendre/apprendre-README.md), [fiche Mode École](../pages_site/routes/05-apprendre/learn-ecole/learn-ecole-README.md) et l'[index des pages](../pages_site/INDEX.md). Les [plans d'ateliers](../plans/README.md) ne constituent pas des preuves de réalisation scolaire.

| Fonction | Détail du périmètre à requalifier |
|---|---|
| Ateliers pratiques (27) | Mesure, caractérisation, hypothèse, calcul, lecture de données, analyse selon le niveau |
| Supports enseignant (28) | Objectifs, matériel, durée, déroulé, réponses, précautions et nombre d'exemplaires |
| Supports élève (29) | Fiches d'observation, calculs et conclusions sans identité élève |
| Projection classe (30) | Affichage plein écran, question, vote collectif, réponse et explication |
| Évaluation pré/post (31) | Résultats agrégés par concept ; aucune causalité ni mesure de transfert supposée |
| Ressources territoriales (33) | Lieux, programmes et ressources locales vérifiés, sans annoncer de partenariat non établi |

**Dépendances et limites.** Impression économe en encre/papier et contenus adaptés ; réutiliser les mécanismes pédagogiques du 02 sans transformer les réponses scolaires en XP individuelle. Le passage systématique atelier-terrain (32) est explicitement écarté. Pas de comptes élèves, de classement individuel ou de collecte supplémentaire de données de mineurs.

**Réception proposée.** Vérifier les supports imprimés, projection, agrégats et parcours de l'enseignant ; distinguer une ressource disponible de l'utilisation réellement observée en classe.

## 04. Cartographie et prédiction de la pollution

**Socle documenté.** Le [modèle zonal](../architecture/paris-pressure-risk-model.md) calcule déjà deux risques prédits distincts. Le [contrat heatmap](../architecture/paris-street-pollution-heatmap.md) décrit le pilote statique 5e/6e et ses limites. L'historique, les observations Trash Spotter, les lieux propres, les prévisions et l'aptitude d'intervention restent des concepts distincts.

| Extension | Source propriétaire | Statut / décision restante |
|---|---|---|
| Extension spatiale du pilote, hotspots cliquables, micro-lieux, voies et activités urbaines | [Micro-lieux et infrastructures](../plans/enrichissement-micro-lieux-risque-pollution.md) | PLAN / PARTIAL PILOT : données géoréférencées, droits, fraîcheur et raccordement au graphe |
| Calques risques déchets/mégots, affluence, propreté, événements, serviceabilité, zones évitées et confiance | [Calques du planner](../plans/calques-carte-itineraire.md) | PLAN : projections du même modèle, affichage seulement si trace source disponible |
| Valeur marginale bénévole | Même plan des calques | Conditionnelle à un score réellement calculé ; serviceabilité municipale ≠ fréquence de passage |
| Calque public de pollution prédite, annotations et corrections administratives | [Annotations communautaires](../plans/heatmap-annotations-communautaires.md) | PLAN : cinq niveaux, corrections motivées, versionnées, auditables et réversibles ; conflits géométriques à arbitrer |
| Pondération socio-démographique | [Plan de pondération](../plans/ponderation-socio-demographique-heatmap.md) | PLAN / DEFERRED / HYPOTHESIS : calibration indépendante et analyse des biais ; aucune causalité du revenu établie |
| Historique de repollution | [Méthodologie carte/actions](methodologie-carte-actions.md) | Requalifier les extensions à partir du contrat actuel ; prédiction ≠ observation actuelle |

**Dépendances.** Les observations et infrastructures externes du 06 alimentent uniquement les catégories compatibles ; le planner du 05 consomme le même référentiel spatial. La porte d'entrée du plan d'annotations exige notamment graphe piéton versionné, scores distincts, chargement borné, références spatiales communes et preuve du pilote. Pas de deuxième moteur client ou de coefficient présenté comme mesuré.

**Réception proposée.** Vérifier raccordement aux voies, identités et géométries, absence de données, distinction des couches, reprise après modification OSM, corrections et performances. L'étendue d'une future généralisation n'est pas acquise.

## 05. Itinéraires intelligents et sciences participatives

**Finalité.** Optimiser une intervention réelle sous contraintes et apprendre des écarts entre le parcours proposé et le terrain. Ne pas confondre optimisation déterministe et appel à un modèle d'IA.

**Sources de vérité.** [Calibration scientifique du planner](../plans/calibration-scientifique-planner.md), [couverture GPS multi-groupes](couverture-gps-multi-groupes.md) (socle CURRENT / évolutions TARGET), [calques explicables](../plans/calques-carte-itineraire.md), [arbitrages ouverts](decisions-en-attente.md) et [protocole scientifique](SCIENTIFIC_PROTOCOL.md). Le plan de calibration porte les jalons et leurs conditions, non une preuve qu'ils sont exécutés.

| Lot du plan | Travail à qualifier |
|---|---|
| D1 / D2 | Provenance météo prévue/observée et étude de l'effet réel sur la durée et les rendements |
| D3 | Corridors de nettoyage et organisation des groupes ; distinguer traversée et intervention |
| F1a / F1b | Protocole puis benchmark reproductible des parcours planner/organisateur ; promotion seulement si gain prouvé |
| F2a / F2b | Dataset de calibration versionné, comparaison hors échantillon, mise en service conditionnelle et rollback |
| E1 à E4 | Confiance scientifique, rendement selon bénévoles/groupes/lieux, conversion volume de mégots |
| F3 | Open Data admissible de calibration, méthodes et provenance |
| G1 | GPS réel lié à l'action, extension mobile conditionnelle |
| Arbitrage complémentaire | Recommandations proactives d'itinéraires, utilité et contraintes d'activation encore ouvertes |

**Socle à préserver.** Le plan multi-groupes décrit déjà les contributions unitaires et projections de traces ; l'union spatiale et la couverture unique plus avancées sont conditionnelles. Ne jamais concaténer des traces indépendantes pour produire un faux parcours ou déduire une surface nettoyée du GPS. Le modèle 04, les sources 06 et le mobile 12 sont des dépendances, pas des moteurs à dupliquer.

**Réception proposée.** Fixer le protocole avant la collecte, distinguer données observées, calculs et proxys, documenter les erreurs, la couverture et la reproductibilité. Toute amélioration de rendement doit être mesurée, pas supposée.

## 06. Interopérabilité et données externes

**Finalité.** Une annonce publiée une fois peut être diffusée et, sous droits distincts, devenir une pré-action de travail. Les sources scientifiques enrichissent les cartes sans convertir une observation externe en action CleanMyMap réalisée.

| Flux | Source propriétaire | Périmètre et état documentaire |
|---|---|---|
| Synchronisation opérationnelle | [Plan de synchronisation externe](../plans/synchronisation-actions-externes.md), [registre des specs SYNC-A](../specs/README.md) | Moteur/commandes/cron publiés selon le registre ; réception transactionnelle à vérifier ; activation de sources autorisées et inscriptions privées encore conditionnelles |
| Publication unique et diffusion | [Interopérabilité API Engagement](../plans/interoperabilite-api-engagement.md) | PLAN / PROPOSITION : pilote Brigade Verte Paris, JVeuxAider comme source candidate, API Engagement diffuseur, relais J'agis pour la nature et Un Geste pour la Mer ; accords non présumés |
| Inscriptions externes | Plan de synchronisation, lot C | Mandat et accès privé distincts du droit de diffusion ; rapprochement sans transformer inscription en présence ou compte |
| Widgets, flux ICS/JSON, agendas locaux | Plan API Engagement, sections 7 et 8 | Préférer widget officiel ; widget CleanMyMap ou redistribution seulement si besoin/droits non couverts ; annonceur différé |
| Observations et historiques de déchets | [Inventaire des données externes](../plans/donnees-externes-cartographie-dechets.md), sections A à C | OpenLitterMap, Plastic Origins, Dans Ma Rue, OSM, Marine LitterWatch, EMODnet, OSPAR ; TrashOut, Litterati, MerTerre, Surfrider et autres sous conditions d'accès/licence |
| Infrastructures et contexte | Même inventaire, sections D et E | ADEME, SINOE, OSM, collectivités : points de tri, corbeilles, cendriers, composteurs, réemploi, services ; qualifier capacité/horaires/usage |
| API scientifique avancée | [Arbitrages produit](decisions-en-attente.md) | Aucune API générique ou publique retenue sans consommateur et besoin établis ; toute future route partenaire suit le standard API, avec données et scope explicitement autorisés |

**Dépendances et frontières.** Réutiliser le moteur external-sync, les owners Actions, les références d'organisateurs et le registre privé de présence. Un événement peut avoir plusieurs annonces ; identifier occurrence, provenance et révisions, ne pas fusionner deux dates différentes. Les indisponibilités ne valent pas annulation, les boucles import→annonceur sont interdites. Les licences et accords mentionnés sont des candidats documentés ; accès, export exhaustif et redistribution réels non prouvés ici. Préserver le [contrat Open Data de la page](../pages_site/routes/04-reseau-discussions/open-data/open-data-README.md).

**Réception proposée.** Dry-run sans publication, puis pilote borné avec accès autorisé, rapprochement stable, annulation/révision et reprise démontrés ; vérifier les inscriptions séparément. Une nouvelle source n'est ouverte que si son usage réel et ses droits sont établis.

## 07. Communauté et engagement citoyen

**Sources de vérité.** [Dimension communautaire](dimension-communautaire.md) pour les axes et propositions, [actions collectives](../features/group-action.md) pour les relations et la participation, [messagerie](../pages_site/routes/04-reseau-discussions/messagerie/messagerie-README.md) pour les échanges, [ambition territoriale](ambition-territoriale-paris.md) pour l'expérimentation. Ne pas utiliser l'ancien MVP communautaire comme liste de capacités absentes.

| Groupe | Proposition ou reliquat | État / limite |
|---|---|---|
| Continuité post-action | Remerciement, prochaine action, retour terrain, rappels adaptés | Plusieurs éléments déjà décrits CURRENT (retour publié, suggestions territoriales, digest in-app) ; requalifier les seules extensions manquantes |
| Mentorat et référents | Aide de contributeurs réguliers, reconnaissance et accompagnement | Proposition ; pas de rôle ou droit automatiquement issu d'un badge |
| Missions courtes récurrentes | Relayer, vérifier, photographier, signaler, accompagner | Proposition ; préciser preuve de réalisation et owner avant création |
| Association et besoins locaux | Fiche utile, matériel, recrutement, impact historique, coordination territoriale | Backlog à comparer à l'annuaire, besoins et projections communautaires existants ; aucun effectif de référents supposé |
| Sondages | Multi-choix, expiration et clôture | Hors périmètre courant selon fiche messagerie ; préserver vote existant |
| Notifications | Push discussion opt-in, importance et préférences | PLAN ; canal in-app existant, futur canal mobile distinct |
| Dossier bénévole | PDF narratif complet à partir des participations et éléments éditoriaux | PLAN explicite dans le contrat Actions ; modèle d'attestation associative vierge déjà disponible, aucune signature ou certification inventée |

**Dépendances.** 08 pour les objectifs collectifs, 12 pour le push natif, 13 pour les badges. Ne pas construire un réseau social général concurrent de la messagerie, ni donner de nouveaux privilèges à des profils reconnus sans arbitrage AuthZ. La coordination territoriale reste dépendante de partenaires réels et de responsabilités établies.

**Réception proposée.** Examiner les parcours communautaires actuels, vérifier absence de spam et de divulgation de relations privées ; une extension doit résoudre un besoin documenté de retour, entraide ou coordination.

## 08. Objectifs, défis et campagnes

**Source propriétaire.** [Objectifs mesurables et progression collective](../features/reports/impact-goals-and-progression.md), explicitement PLAN hors P0 rapports. Comparer avec le [contrat organisations CURRENT](../features/enterprise-organizations-CURRENT.md) : il existe déjà des campagnes d'organisation rattachées à des actions ; ne pas créer une deuxième entité campagne sur la seule base du plan ancien.

| Groupe | Périmètre prospectif |
|---|---|
| Objectif persistant | Métrique, unité, cible positive, période, territoire, structure, campagne ou groupe, états brouillon/actif/terminé/pausé/annulé/archivé |
| Mesures | Actions, participants uniques lorsque prouvés, nouveaux/récurrents, temps bénévole, territoires, signalements traités, qualité ; masse/distance/surface uniquement avec contrat d'impact compatible |
| Suivi collectif | Valeur réelle comparable, progression, couverture, échéance, actions contributrices et rythme lorsque calculable |
| Défis | Objectifs temporaires ou territoriaux, galerie et inscription, paliers et reconnaissance après décision économique ; objectifs personnels à rapprocher du [plan mobile](../../apps/mobile/MATRICE_STRAVA_CLEANMYMAP_MOBILE.md) |
| Communauté | Groupe/canal associé, besoins, événements et jalons ; une seule projection d'avancement |
| Rapports | Bilan de campagne, état des objectifs et historique reproductible |

**Dépendances et décisions.** Le socle campagne 10, les métriques 09 et le registre 13 doivent converger. L'objectif est une cible distincte d'un filtre de rapport et d'une observation réelle. Le lieu de présentation reste à arbitrer, sans remplacer les onglets de rapports réellement livrés. Aucun XP proportionnel aux quantités ni XP collective automatiquement autorisée. Les tables esquissées dans le plan ne sont pas un schéma imposé.

**Réception proposée.** Prouver un besoin collectif distinct des campagnes existantes ; définir l'owner, les scopes, la métrique, la période, le traitement de l'inconnu et les règles de changement de cible. Démontrer une projection commune pour rapports et communauté avant d'étendre la gamification.

## 09. Rapports d'impact et parcours scientifique

**Socle documenté.** La [fiche CURRENT Rapports](../pages_site/routes/03-cartographie-impact/reports/reports-README.md) décrit quatre onglets : Génération, Analyse, Mon empreinte IA et Quotas des services. Mes fichiers et Tous les fichiers sont des sections de Génération, fermées par défaut et chargées à l'ouverture ; les alias `?tab=files` et `?tab=library` sont conservés. La route et le redirect sont présents sur le SHA de revue ; l'ancienne mention de publication bloquée dans l'index des specs ne suffit plus à qualifier ce runtime d'absent. Snapshots, exports, filtres et bibliothèque restent à recevoir selon leur contrat. Le [contrat Markdown IA](../features/reports/ai-markdown-export.md) documente un fichier téléchargé, sans appel à un modèle ; le PDF natif et le partage contrôlé existants ne doivent pas être recréés.

| Extension | Source propriétaire | Reliquat / décision |
|---|---|---|
| Rédaction assistée par IA | [Export Markdown IA](../features/reports/ai-markdown-export.md) ; [roadmap](roadmap-priorisee.md) | PLAN : projection sûre, modèle évalué, JSON structuré, validation factuelle, template PDF existant, relecture et coût |
| Paramètres et filtres avancés | [Paramètres de génération](../features/reports/reports-generation-parameters.md) | Requalifier les tableaux hérités avec les filtres CURRENT ; programmes, organisation, liens GPS/action, avant/après, fidélisation, surface seulement avec sources canoniques |
| Rapports de campagne et d'organisation | [Objectifs collectifs](../features/reports/impact-goals-and-progression.md) et [organisations CURRENT](../features/enterprise-organizations-CURRENT.md) | Bilan privé organisationnel déjà présent en agrégats/CSV ; PDF et historique privés restent ouverts ; ne pas dupliquer la génération |
| Parcours scientifique | [Décisions en attente](decisions-en-attente.md) | Personnalisation, provenance, qualité, couverture, comparaison temporelle/territoriale, exports spécialisés ; capacités serveur non arbitrées |

**Dépendances et limites.** Priorité canonique P0 : rapport fiable issu d'une action réelle et réutilisation du snapshot. 05/06 pour les données et incertitudes ; 08/10 pour les scopes et campagnes. Ne pas traiter zéro/inconnu comme équivalents, ni attribuer un résultat d'impact par IA, ni donner accès à des données personnelles parce que le rôle UX est scientifique.

**Réception proposée.** Exécuter une restitution complète, vérifier identité du corpus et du snapshot, scopes, limites, exports et reproductibilité ; pour la rédaction IA, démontrer qualité factuelle, confidentialité et coût par rapport au pipeline déterministe existant avant activation.

## 10. Entreprises, associations et RSE

**Source de vérité prioritaire.** Le [contrat Organisations entreprise CURRENT](../features/enterprise-organizations-CURRENT.md) est plus précis pour l'état livré que les listes d'idées du [persona](persona-entreprise-rse.md) et les [arbitrages](decisions-en-attente.md). Ceux-ci ne permettent pas de requalifier les fonctionnalités déjà décrites comme absentes.

**Socle documenté :** workspace `/sponsor-portal?tab=organization`, bootstrap administratif, adhésions/invitations, transfert de responsabilité, établissements, rattachement d'action admissible, campagnes et bilan privé agrégé/CSV. La source rapporte une preuve pgTAP éphémère au candidat identifié ; elle ne démontre pas l'état de la base liée ni un E2E navigateur→Supabase réel.

| Groupe | Reliquat explicite ou piste conditionnelle |
|---|---|
| Onboarding | Interface de vérification humaine du mandat, recherche de compte ergonomique pour les invitations |
| Gestion des actions | Correction/détachement audité d'une action, annulation du rattachement campagne-action |
| Rapports | Historique et PDF privés, consolidation annuelle, graphes et performances avancées, réutilisation des owners Reports |
| Coordination | Calendrier organisationnel, kit de communication factuel, invitations/QR à requalifier selon les acquis Actions |
| Engagement | Challenges distincts des campagnes, questionnaires de sensibilisation avant/après ; pas de nouvelle récompense sans arbitrage |
| Prestations | Devis, budgets et financement d'actions partenaires ; besoins exploratoires, relation contractuelle à prouver |
| Intégrations professionnelles | Plateformes ESG/RSE, SSO, automatisation, abonnements et facturation : conditionnels à la preuve commerciale, juridique, économique et de sécurité |

**Dépendances et limites.** Le rôle entreprise ne donne pas une adhésion ou un droit privé. Les acteurs, établissements, données et actions restent dans le scope serveur vérifié. Pas de certification ESG ou reporting CSRD automatique. 08 doit étendre les campagnes existantes si nécessaire, 09 porte les rapports, 11 les éventuels bilans IA ; ne pas créer de moteur, compte ou modèle d'organisation concurrent.

Le [formulaire Actions CURRENT](../features/action-preparation-form-CURRENT.md) décrit également la déclaration facultative d’une collaboration directe avec CleanMyMap. Elle reste distincte de l’approbation d’une action, exige une confirmation de modération auditée et ne crée aucun droit d’organisation, d’adhésion ou d’accès.

**Réception proposée.** Requalifier les manifestes de réception contre le checkout actuel, ne pas réintégrer aveuglément leurs patches. Traiter les reliquats réels avec preuves de scope, concurrence et usage ; préserver le socle déjà intégré et les limites de la base distante.

## 11. Empreinte environnementale de l'IA

**Sources de vérité.** [Fiche CURRENT de la page](../pages_site/routes/05-apprendre/learn-empreinte-ia/learn-empreinte-ia-README.md), [index de passation](../specs/empreinte-ia/README_CODEX.md), [arbitrages 24](../specs/empreinte-ia/SPECIFICATIONS_PLAN/24_ARBITRAGES_PREUVES_ET_PRIORITES.md) et errata indiqué par le manifeste. Lire les fiches exactes de chaque lot dans le dossier de spécifications en suivant l'ordre de dépendances du manifeste ; ne pas extrapoler à partir d'une passation historique.

**Socle documenté.** Calcul rapide public, saisie technique privée, déclarations, imports supportés et corrections d'identité publiés ; la surface est intégrée à `/reports?tab=empreinte-ia` et non à une nouvelle page autonome ; les preuves PostgreSQL/RLS et E2E authentifié restent partielles selon le manifeste daté. Les imports d'historiques personnels ChatGPT/Claude ne sont pas pris en charge par ce socle.

| Lot / thème | Fonctionnalités en attente |
|---|---|
| Extension du lot 2 | Adaptateurs locaux ChatGPT/Claude particuliers après fixtures représentatives ; analyse de métadonnées utiles, pas persistance du texte brut |
| [Lot 3 : suivi et budgets](../specs/empreinte-ia/SPECIFICATIONS_PLAN/06_LOT_3_SUIVI_BUDGET.md) | Historique privé filtrable, agrégats mensuels UTC, conflits, sources prioritaires, corrections et versions ; budgets facultatifs de tokens, monnaie distincte et scénarios énergétiques séparés selon arbitrages 24 |
| Lots 4 + 09 | Panneau V2 reçu sur `/methodologie` et `/reports?tab=empreinte-ia` avec quatre modes fondés sur le moteur canonique; positions explorées, jamais optimum global. Aucun suivi persistant ou XP n'est créé ici. |
| Lots 10 / 11 / 12 / 18 | Pédagogie, parts personnelles et gamification sous preuve indépendante, entraînement distinct de l'inférence, bénéfices environnementaux/humains/territoriaux non sommables |
| Lots 14 / 15 / 16 | Attestation choisie et partage maîtrisé, pilotes RSE, rapports et financement conditionnels ; aucune visibilité employeur automatique |
| Lot 21 | Comparateur modèles, hébergeurs, régions et abonnements sur tâche réussie ; coût/qualité/Wh/gCO2e séparés, Pareto, pas de classement d'offres concrètes sans preuves comparables |

**Dépendances et limites.** Les déclarations de messages ne mesurent pas les tokens internes. Les inconnues restent NA, l'énergie IT/facility/wall et l'eau conservent leurs frontières. Le prix ne mesure pas l'énergie ; aucun retrait de déchets ne compense une empreinte IA. Les anciens ratios en nombre de cleanwalks de 5 kg sont abandonnés. Les XP quantitatives du lot 11 restent une piste sous preuve et décision distincte ; elles ne sont pas autorisées par le chantier 13. Les lots 14/15/16/21 exigent des pilotes ou preuves spécifiques.

**Réception proposée.** Clore les preuves du socle, puis poursuivre le lot 3 et ses dépendants. Distinguer import accepté, normalisation, persistance owner-scoped, validité scientifique et production. Ne pas refaire les lots déjà publiés, ne pas intégrer de SQL candidat brut.

## 12. Application mobile inspirée de Strava

**Sources de vérité.** [README mobile](../../apps/mobile/README.md) pour le statut runtime et la V1 ; [matrice Strava](../../apps/mobile/MATRICE_STRAVA_CLEANMYMAP_MOBILE.md) pour les idées, identifiants A-H et priorités proposées ; [roadmap 2027 Web/mobile](../development/roadmap-2027-dev-web-mobile-codex.md) pour l'horizon prévisionnel. Les fiches de référence UI liées depuis la matrice détaillent les surfaces. Le README mobile prévaut sur une ancienne idée de navigation.

**Socle documenté.** Agir / Carte / Compte, Clerk, missions GPS owner-scoped, buffer/reprise locale, finalisation serveur, contact d'urgence, parcours natifs de participation/création/signalement et ponts Web. Application en développement actif, non prête pour production. Ne pas confondre pont Web et capacité native.

| Famille de la matrice | Capacités PLAN / PARTIEL à requalifier |
|---|---|
| A : découverte sociale | Fil d'activités et filtres, cartes avec photo/tracé, encouragements, journal de terrain et contenus de collectifs |
| B : terrain GPS | Modes terrain si contrats distincts, itinéraire prévu superposé, alerte de déviation ; fiabilité background/reprise avant enrichissements |
| C : bilan | Bilan après action natif, catégories/provenance, carte statistique partageable, replay animé |
| D : carte et itinéraires | Carte native complète, fiches bottom sheet, filtres/POI, découverte locale, dessin et itinéraires enregistrés, navigation au départ, heatmap personnelle, secteurs, recherche en langage naturel conditionnelle |
| E : événements et clubs | Gestion avancée, coorganisation, calendrier/rappels, profils et relations de collectifs, statistiques, flyers, annonces |
| F : messagerie | Boîte native, discussions privées/groupes, salons/annonces, partage et modération, centre de notifications et push, préférences par canal |
| G : progression | Historique et calendrier, graphiques, objectifs, galerie de défis et badges, bilans mensuels/annuels, carte personnelle, rapports serveur, records personnels et reconnaissance territoriale |
| H : confidentialité | Visibilité par activité, masquage de portions GPS, paramètres de confidentialité et partage volontaire/sécurité |

**Dépendances.** 05 pour les traces, 07 pour la communauté, 08 pour les défis, 09 pour les rapports, 13 pour l'XP. Le backend et les calculs restent communs, les interfaces sont natives. La vision Strava ne prescrit ni une parité intégrale Web/mobile ni une nouvelle API de calcul concurrente.

**Réception proposée.** V1 : permissions, GPS, offline, interruption, changement de compte, reprise, finalisation et appareils physiques Android/iOS, distribution signée si décidée. Les évolutions avancées n'entrent dans la V1 que si la roadmap et les preuves les justifient.

## 13. Extension de la gamification

**Sources de vérité.** [Spécification canonique CURRENT](../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md), [Moteur CURRENT](../features/gamification/GAMIFICATION_ENGINE.md), [direction non compétitive](gamification-non-competitive.md) et [inventaire des surfaces](gamification-inventory.md). Le refactor du moteur et l'extension `engagement-expansion-v2` sont intégrés et leurs dossiers temporaires retirés ; les décisions conditionnelles restent `PLAN` dans l'inventaire. Le registre runtime est l'autorité des IDs, règles et catégories ; l'inventaire produit n'est pas un second registre.

| Groupe | Travail restant d'après les manifestes |
|---|---|
| Réception du moteur | Requalifier les candidats consolidés contre le runtime déjà intégré ; recevoir les lecteurs exhaustifs, la classification, les projections et la réconciliation ; vérifier preuves et limites AuthZ/SQL avant changement économique |
| 9 collections évolutives | Mobilisation, mesures traçables, tri, formalités, parcours, parrainages, bugs, idées, améliorations ; intégrées selon le manifeste expansion, réception économique et transactionnelle à poursuivre, ne pas réintégrer |
| 9 one-shot | Du terrain à la carte, Savoir et agir, Bilan documenté, Mobiliser et documenter, Du terrain au produit, Améliorateur polyvalent, Engagement partagé, Agir et préserver, Contributeur complet ; intégrés selon le manifeste expansion, réception restante |
| Échelles existantes | Prolongements Participation, Exploration, Zones propres et Apprentissage selon le manifeste ; aligner règles et projection du prochain palier ; anti-rejeu quiz préalable |
| Extensions par domaine | Signalements, SPOGOMI, entraide, veille des lieux, rapports, réseau, open data, feedback livré, école et apprentissage thématique/IA ; activation conditionnelle à la preuve de chaque owner |
| Consommation | Objectifs contextualisés, collections, badge actuel/prochain, révision de règles, reçu de réconciliation et cohérence du décompte public/privé ; clients Web/mobile sans moteur concurrent |

**Dépendances et limites.** Réception technique puis économique distinctes. Le manifeste expansion porte la politique XP, ses seuils et les plafonds : ne pas les copier dans cet index. L'XP reste distincte de l'impact et des permissions. Les clics, dons, messages, volumes bruts et simples inscriptions restent non gamifiés. Les défis collectifs (08) et quantités personnelles (11) ne sont pas automatiquement autorisés par les candidats. Les tests exécutés dans le checkout ne constituent pas une preuve PostgreSQL/AuthZ intégrée ; aucun rebuild global de production sans preuves préalables.

**Réception proposée.** Préserver les acquis et historiques, tester corrections/rétractions, doublons, dates, concurrence, lecture incomplète, seuils ouverts, droits et projections ; publier la documentation CURRENT dans le lot réellement intégré et retirer seulement les candidats consommés.

## Dépendances transversales et ordre de lecture

Les numéros 01 à 13 sont des identifiants de navigation, pas des rangs de priorité. Les flèches indiquent un partage de preuves ou de sources, pas une obligation de livrer intégralement un chantier avant l'autre.

- 01 → 02 et 03 : contenus et compétences ; 02 → 13 : preuves d'apprentissage.
- 06 → 04 → 05 : référentiels autorisés, modèle spatial et itinéraires ; 12 → 05 : traces réellement observées.
- 07, 09, 10 ↔ 08 : communauté, métriques et campagnes existantes ; 08 → 13 seulement après décision explicite sur les défis.
- 09 et 11 : moteurs, sources et périmètres distincts ; partage possible de restitution, pas compensation ni double comptage.
- 12 : consomme les contrats métier communs sans recréer les calculs.
- 13 : dépend d'abord de sa propre réception moteur, puis de preuves admissibles des domaines auxquels il se raccorde.

**Autorités transversales :** [vision produit](vision-et-objectifs.md), [roadmap](roadmap-priorisee.md), [gouvernance documentaire](../AGENTS.md), [politique documentaire](../development/DOCUMENTATION_POLICY.md), [protocole scientifique](SCIENTIFIC_PROTOCOL.md), [données](../architecture/data-governance.md) et [AuthN/AuthZ](../security/authz-authn-regles.md). Aucun document de cet index ne remplace les AGENTS scoped ni les tests et les contrats du checkout.

**Maintenance et clôture.** Lorsqu'un chantier est ouvert ou reçu, relire son propriétaire, le code, les tests et ses consommateurs ; mettre à jour les contrats concernés, qualifier les preuves et retirer les plans/candidats consommés conformément à leur cycle de vie. Maintenir ici les liens et le périmètre de découverte sans recopier les seuils, schémas ni statuts runtime évolutifs. La condition d'arrêt de cet index est un routage exploitable des treize familles, sans nouveau contrat métier ni modification du produit. L'exhaustivité de tous les fichiers Markdown et l'absence runtime de chaque idée de backlog ne sont pas démontrées par cette revue.

## Traçabilité des sources historiques retirées

Cette table relie le programme de 23 prompts supprimé en `3584f186` et le classeur supprimé en `5ba74f684c74` à leurs propriétaires actuels. Elle ne rétablit pas leurs priorités anciennes : `CURRENT` désigne un contrat ou parcours actuellement documenté, `PLAN` une extension qui reste à décider/recevoir, et `remplacé/écarté` une proposition reprise par une source plus récente ou explicitement refusée. La présence d'une fiche ne prouve pas l'exécution ni la conservation runtime ; vérifier ses tests et sources d'exécution avant toute qualification comportementale.

### Programme 23 prompts

| Source | Correspondance ou décision actuelle |
|---|---|
| 01/23 M1 — moteur mégots v3 | **CURRENT** pour les conversions versionnées et leurs limites : [méthodologie des cartes et actions](methodologie-carte-actions.md), rubrique mégots ; le contrat historique v1/v2 et les mesures brutes restent distincts des évolutions PLAN. |
| 02/23 M2 — formulaire et état global | **CURRENT** pour la saisie d'action : [fiche Créer une action](../pages_site/routes/02-agir/actions-new/actions-new-README.md) et [protocole scientifique](SCIENTIFIC_PROTOCOL.md) ; l'état historique reste en lecture seule. |
| 03/23 Q1 — qualité des actions | **CURRENT** pour les diagnostics et leurs limites : [méthodologie des cartes et actions](methodologie-carte-actions.md), section qualité des données. |
| 04/23 R1 — export Markdown IA | **CURRENT** : [contrat d'export Markdown IA](../features/reports/ai-markdown-export.md). Il décrit un export déterministe, pas une génération par modèle. |
| 05/23 R2 — entrées UI de l'export | **CURRENT** : [fiche Rapports](../pages_site/routes/03-cartographie-impact/reports/reports-README.md) et [index des routes](../pages_site/INDEX.md), route `/reports`. |
| 06/23 R3 — futur pipeline IA des rapports | **PLAN**, conservé dans la [roadmap priorisée](roadmap-priorisee.md) et les [décisions en attente](decisions-en-attente.md) ; l'export déterministe actuel reste l'owner du socle. |
| 07/23 P1 — registre de présence | **CURRENT** : owner Actions/participation, relié depuis la [fiche Rejoindre une action](../pages_site/routes/02-agir/rejoindre-une-action/rejoindre-une-action-README.md) ; la source de données et les droits serveur priment sur l'ancien prompt. |
| 08/23 P2 — préparation, Jour J et bilan | **CURRENT** pour le parcours d'action et ses états documentés : [Créer une action](../pages_site/routes/02-agir/actions-new/actions-new-README.md) et [Rejoindre une action](../pages_site/routes/02-agir/rejoindre-une-action/rejoindre-une-action-README.md). Toute feuille d'appel ou extension non livrée reste **PLAN** chez son owner Actions. |
| 09/23 P3 — rattachement et visibilité publique | **CURRENT** : [contrat de participation](../pages_site/routes/02-agir/rejoindre-une-action/rejoindre-une-action-README.md) et ses limites de visibilité ; aucune projection publique supplémentaire ne découle du prompt. |
| 10/23 C1 — attribution de contributions | **CURRENT** pour les règles d'attribution documentées par les owners Actions et gamification ; les [objectifs collectifs](../features/reports/impact-goals-and-progression.md) restent **PLAN** et ne sont pas déduits des quantités. |
| 11/23 C2 — contrôle et correction des contributions | **CURRENT** pour les permissions et corrections définies dans les contrats Actions/participation ; toute correction non prévue par ces owners est à requalifier avant d'être planifiée. |
| 12/23 S1 — identité et autorisations des structures | **CURRENT** : [contrat Organisations](../features/enterprise-organizations-CURRENT.md). |
| 13/23 S2 — identité dans Actions et rapports | **CURRENT** pour les usages décrits par les owners [Organisations](../features/enterprise-organizations-CURRENT.md) et [Rapports](../pages_site/routes/03-cartographie-impact/reports/reports-README.md) ; les formats ou exports privés supplémentaires restent **PLAN** dans ces owners. |
| 14/23 S3 — propositions privées IMU max | **remplacé** par les parcours et permissions actuels de [feedback](../pages_site/routes/04-reseau-discussions/feedback/feedback-README.md) et [onboarding partenaire](../pages_site/routes/04-reseau-discussions/partners-onboarding/partners-onboarding-README.md) ; le canal et le rôle historiques ne créent pas un droit ou une boîte dédiée. |
| 15/23 S4 — appartenances et responsabilités vérifiées | **CURRENT** pour adhésions/invitations, révocation, mandats et responsabilité organisationnelle selon le [contrat Organisations](../features/enterprise-organizations-CURRENT.md). **STR-012 reste PLAN conditionnel** : aucune extension d'appartenance n'est activée sans décision distincte fixant ses décideurs, sa modération et ses pouvoirs ; les propositions S3 examinées ne confèrent ni appartenance ni permission. |
| 16/23 U1 — profil public opt-in | **CURRENT** : owners profil/consentement, routés depuis [INDEX.md](../pages_site/INDEX.md) ; seules les projections autorisées par le contrat actuel sont retenues. |
| 17/23 U2 — page membre publique | **remplacé** par les surfaces profil et annuaire recensées dans [INDEX.md](../pages_site/INDEX.md) et [VUE_GLOBALE_IA.md](../pages_site/VUE_GLOBALE_IA.md) ; aucune nouvelle page ni donnée personnelle n'est autorisée par le prompt historique. |
| 18/23 Q2 — traçabilité scientifique des rapports | **CURRENT** pour les limites et la méthode via [protocole scientifique](SCIENTIFIC_PROTOCOL.md) et la [fiche Rapports](../pages_site/routes/03-cartographie-impact/reports/reports-README.md) ; les comparaisons/provenances non livrées restent **PLAN** dans les [décisions en attente](decisions-en-attente.md). |
| 19/23 Q3 — pédagogie liée aux diagnostics | **PLAN** dans les owners pédagogie/Actions de l'[index des chantiers](index-chantiers-fonctionnels.md) ; pas d'activation implicite par l'ancien prompt. |
| 20/23 Q4 — contributions associatives démontrées | **PLAN** chez les owners [Annuaire](../pages_site/routes/04-reseau-discussions/annuaire/annuaire-README.md) et [Organisations](../features/enterprise-organizations-CURRENT.md), sous preuve et consentement ; la fiche annuaire actuelle décrit la surface livrée. |
| 21/23 Q5 — comparaisons contextualisées | **PLAN** dans les [décisions en attente](decisions-en-attente.md) et le [protocole scientifique](SCIENTIFIC_PROTOCOL.md) ; aucune comparaison non défendable n'est réintroduite. |
| 22/23 A1 — estimation photo de déchets | **PLAN uniquement** dans le [pilote photographique](../plans/estimation-photographique-dechets.md), coordonné avec les owners Cartographie 04, planner 05 et empreinte IA 11. Le contrat ACT-020 reste un prérequis ; aucune analyse n’est activée. |
| 23/23 SONAR — scan final du programme | **remplacé** comme jalon produit par les gates qualité et procédures de validation actuels ; la demande historique de scan différé ne modifie ni les seuils, ni les conditions du publisher, ni le périmètre de cette indexation produit. |

### Classeur historique `rubriques_cleanmymap.xlsx`

Les lignes de la feuille **Rubriques** sont routées ci-dessous vers leur surface `CURRENT` dans [INDEX.md](../pages_site/INDEX.md), [VUE_GLOBALE_IA.md](../pages_site/VUE_GLOBALE_IA.md) et les fiches liées ; les précisions prospectives restent **PLAN** dans les owners indiqués. Une description historique ne prouve ni disponibilité actuelle de chaque sous-fonction ni équivalence de comportement.

| Ligne / rubrique | Correspondance ou décision actuelle |
|---|---|
| 4 Mon espace ; 29 configuration du compte | **CURRENT** : dashboard, profil et réglages dans [INDEX.md](../pages_site/INDEX.md). |
| 5 Sommaire | **remplacé** par l'index de routes et la navigation canonique documentés dans [INDEX.md](../pages_site/INDEX.md) et [VUE_GLOBALE_IA.md](../pages_site/VUE_GLOBALE_IA.md). |
| 6 Pilotage ; 7 Administration | **CURRENT** : pilotage protégé et surfaces administratives recensées dans [INDEX.md](../pages_site/INDEX.md) ; accès et capacités restent définis par les owners AuthZ. |
| 9 Créer un formulaire | **CURRENT** : `/actions/new` et sa fiche ; tracés, mesures et extensions d'export sont qualifiés dans les owners Actions/planner et ne sont pas tous impliqués par la route. |
| 10 Rejoindre un formulaire | **CURRENT** : `/sections/rejoindre-une-action` et sa fiche ; attribution, participation et visibilité suivent le contrat Actions. |
| 11 Organiser une action | **CURRENT** pour préparer/créer une action ; météo, matériel, documents et diffusions externes sont à vérifier individuellement, leurs extensions non livrées restant **PLAN** chez Actions/interopérabilité. |
| 12 Où agir ? | **CURRENT** pour l'entrée planner documentée ; génération IA et calibration terrain restent **PLAN** dans les chantiers 04–05. |
| 13 Signaler un déchet | **CURRENT** : `/signalement` et `/sections/trash-spotter` ; calques, partage et raccordement automatique au planner restent conditionnés par leurs owners et droits de publication. |
| 15 Carte des actions | **CURRENT** : `/actions/map` ; embellissements et projections supplémentaires restent **PLAN** chez Cartographie/planner. |
| 16 Rapports d'impact | **CURRENT** : `/reports` ; rapport annuel multi-acteurs, filtres et exports ne sont CURRENT que dans les limites documentées par le owner Rapports. |
| 17 Méthodologie | **CURRENT** : `/methodologie` et [protocole scientifique](SCIENTIFIC_PROTOCOL.md) ; ajouts sur financement/conflits d'intérêts non repris sans décision propriétaire. |
| 18 Progression et badges | **CURRENT** : `/sections/gamification` ; récompenses financières explicitement non réintroduites sans décision économique. |
| 20 Communauté | **CURRENT** : annuaire `/sections/annuaire` et réseau `/sections/actors` ; agenda ouvert et catalogue général de partenaires restent **PLAN** ou hors périmètre faute d'owner/décision actuelle. |
| 21 Groupes de discussion | **CURRENT** : `/sections/messagerie` ; salons par ville, relations privées et nouveaux canaux ne sont pas déduits de l'ancien classeur. |
| 22 Idées et problèmes | **CURRENT** : `/sections/feedback` et sa fiche. |
| 23 Données publiques | **CURRENT** : `/sections/open-data` ; la licence et les données exposées sont celles des owners open-data/juridique actuels, pas les options non arbitrées du classeur. |
| 25 Vulgarisation | **CURRENT** : `/learn/comprendre` ; les propositions pédagogiques supplémentaires restent dans le backlog Apprendre. |
| 26 Tri, compost, comportements | **CURRENT** : `/learn/bonnes-pratiques` ; partenariat externe non présumé. |
| 27 S'entraîner | **CURRENT** : `/learn/s-entrainer` ; répétition espacée et ajouts de thèmes restent à requalifier dans l'owner Apprendre. |
| 30 Footer et contenus légaux | **CURRENT** : routes légales et contact recensés dans [INDEX.md](../pages_site/INDEX.md) ; cookies, mentions et politique suivent leurs owners spécialisés. |
| 31 Homepage | **CURRENT** : `/` dans [INDEX.md](../pages_site/INDEX.md) et sa fiche page. |

Dans la feuille **Synthèse**, lignes 4–8 (cinq blocs et leurs nombres/rôles) sont **remplacées** par les blocs/routes effectivement recensés dans [INDEX.md](../pages_site/INDEX.md) et la carte de surfaces de [VUE_GLOBALE_IA.md](../pages_site/VUE_GLOBALE_IA.md) ; les anciens compteurs ne sont pas conservés comme métrique mutable. La phrase de présentation ligne 12 est une formulation **HISTORY**, remplacée par la [vision produit](vision-et-objectifs.md) et ne constituant pas un contrat ou une promesse CURRENT.
