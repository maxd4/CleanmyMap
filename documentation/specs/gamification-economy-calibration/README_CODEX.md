# Calibration économique v3 : rythme bénévole mensuel

**Statut : `PARTIEL` (moteur économique V3 unique, convergence catalogue/classement et révision 20 raccordés selon `SPEC-GCAL-001` ; preuve SQL éphémère en attente CI).** Le code v3 (`engagement-economy-v3` dans `economy-calibration.ts`, `progression-rules-v3` dans `progression-rules.ts`, `economyLevel` dans `progression-formulas.ts`, `economy_base_credit` / `economy_tier_unlock` dans `gamification-rules.ts`, `current-milestones.ts`, `engagement-expansion-policy.ts`, `CURRENT_GAMIFICATION_RULES_REVISION = 20`, `buildEconomyProgressionFacts` raccordé dans `gamification-catalog-loader.ts` et `leaderboard-badge-projection.ts`, `gamification-facts-loader.ts` raccordé directement à `buildEconomyFacts` et `buildRelatedActionEconomyProofs` sans doubles crédits historiques ni coexistence `legacy_v2`/`prospective_v3`, `gamification-reconciliation-plan.ts` avec `economy_proofs`, ainsi que la migration `20261130000090_gamification_daily_celebration.sql` et `gamification-daily-celebration.pgtap.sql` enregistré dans `run-supabase-sql-proof.mjs`) est intégré sur `main`.

L'élément restant à valider avant retrait définitif de ce dossier est :
1. **Preuve SQL / pgTAP éphémère en CI** : `Supabase local/Docker` est interdit par `AGENTS.md` ; l'exécution de `gamification-daily-celebration.pgtap.sql` est enregistrée dans `scripts/ci/run-supabase-sql-proof.mjs` pour la lane CI éphémère. Les preuves E2E ne conditionnent pas la clôture `DEVELOPMENT` (`SUSPENDED / NOT_RUN`).

Ce dossier reste donc conservé en `PARTIEL / BLOQUE` (manifeste historique v2 et candidats de référence conservés pour traçabilité sans écraser les owners publiés).

La [fiche d'étude antérieure](../../features/gamification/calibration-economie-xp.md) reste une photographie de la comparaison V2 / première variante PLAN. Le présent candidat remplace uniquement sa proposition de barème, pas les contrats CURRENT. Référence produit fournie par le porteur : **un bénévole très actif réalise environ une action par mois, collecte 500 mégots et 5 kg de déchets par action**. Hypothèse de conception, non statistique d'usage mesurée. Ne pas attribuer le total de groupe à chaque participant ; les quantités ci-dessous ne sont personnelles que si le contrat scientifique le démontre.

## 1. Décisions économiques

La gamification valorise la contribution réelle, sans créer d'objectif concurrent de l'impact. Niveau global sur XP validée, statut qualitatif et droits indépendants. Coût marginal : 1,5 ; 2 ; 2,5 puis 3 XP à partir du niveau 4 (niveau 1 à 0 XP). Cumul 1,5/3,5/6/9/12/15/18/21/24 pour niveaux 2 à 10. Maximum 500 maintenu. Ne pas imposer des contextes ou une organisation à un bénévole spécialisé ; la qualité, la diversité et la continuité restent des indicateurs de l'engagement, sans contournement de la validation des preuves. La variante V3 nécessite un arbitrage sur les niveaux existants et la suppression effective des anciens verrous dans tous les lecteurs, y compris public/mobile.

La politique exécutable est `economy-calibration.ts` ; aucun deuxième registre de montants à maintenir. Sa cadence principale est 1, 2, 3, 4, 6, 9, 12, 15, 18, 21, 24 puis tous les 4. Grades visuels 1, 3, 6, 12, 18, 24 puis tous les 12. Le bénévole a ainsi des retours durant les premiers mois et une distinction plus significative une à deux fois par an ensuite. Les collections/sous-progressions spécialisées : 1,2,3,5,8,12,16,20,24,+4 ; grades 1,3,8,12,24,+12. Modération volontairement moins fréquente (1,5,10,20,40,+20), apprentissage 10,25,50,100,150,200,+50 uniquement après preuve de réponses distinctes validées serveur et anti-rejeu.

| Famille | XP par fait distinct | XP par palier |
|---|---:|---:|
| Participation | 0,75 | 0,50 |
| Organisation | 1 / nombre d'organisateurs | 0,50 |
| Exploration, zones propres, cartographie | 0,25 | 0,25 |
| Régularité, polyvalence, modération, feedback | 0 | 0,25 |
| Apprentissage | 0 | 0,50 |
| 7 spécialisations et 9 collections | 0 | 0,25 |
| Parrainage utile | 0 | 0,50 au premier, 0,25 ensuite |

Pour une action et un compte, base max(participation, part organisation), jamais somme. Les mois actifs admissibles sont distincts et cumulés, aucune pénalité pour une pause et aucun multiplicateur de série. Les paliers de compétences attestées réellement distinctes peuvent coïncider ; chaque palier réel donne une XP positive. Les anciens plafonds qui mettaient arbitrairement certains paliers à zéro sont remplacés dans les candidats spécialisés par des montants unitaires de 0,25. Mesurer les cumuls extrêmes et fusionner les doublons métier, non supprimer une XP due. Aucun crédit pour une déclaration pending, une présence inscrite mais non confirmée, une action démo, un clic, un message, une autorisation, un fichier, un kilomètre, une donation ou un compte invité seul.

Première acquisition personnelle : badge et XP. Palier intermédiaire : XP et avancement, pas nécessairement un nouveau badge. Grade visuel : identité de famille stable et grade distinct. One-shot indépendant : 0,25 / 0,5 / 1 XP selon la politique. Les 15 one-shot indépendants proposés figurent dans `ECONOMY_MILESTONE_XP`. Les neuf anciens badges compagnons recensés par `ECONOMY_COMPANION_BADGES` conservent leurs identités et historiques mais ne doivent plus être crédités séparément sur le même premier palier. Participation retrouvée : conserver comme historique du workflow, pas de prime future à la réclamation. Les candidats de définitions conservent encore les anciennes entrées pour permettre la transition ; l'activation doit les qualifier COMPATIBILITY, les retirer des nouveaux objectifs indépendants et éviter les doubles crédits. Les reconnaissances scolaires collectives, sportives et territoriales saisonnières restent distinctes de la gamification XP personnelle ; pas de nouvelle XP de classement ni d'incitation à rendre public son profil.

### Impact Mohs : exception finie, non proportionnelle aux quantités

Le moteur possède déjà deux familles Mohs à 0,25 XP par grade positif, plafonnées à 2,25 XP chacune. Auparavant le premier franchissement était 20 kg / 2 000 mégots, soit quatre mois au rythme de référence. Le candidat conserve les dix noms/identités (Talc = état initial, aucun acquis à zéro ; premier badge acquis Gypse au premier seuil positif), et abaisse les seuils :

| Grade | Déchets personnels kg | Mégots personnels | Mois de référence |
|---|---:|---:|---:|
| 2 Gypse | 5 | 500 | 1 |
| 3 Calcite | 10 | 1 000 | 2 |
| 4 Fluorite | 20 | 2 000 | 4 |
| 5 Apatite | 30 | 3 000 | 6 |
| 6 Orthose | 45 | 4 500 | 9 |
| 7 Quartz | 60 | 6 000 | 12 |
| 8 Topaze | 90 | 9 000 | 18 |
| 9 Corindon | 120 | 12 000 | 24 |
| 10 Diamant | 180 | 18 000 | 36 |

Maximum 4,5 XP cumulées des deux familles sur toute leur durée ; aucun gain par kg/mégot, pas de prolongation infinie par masse. Vérifier la provenance et la déduplication des mesures personnelles, la rétraction et les identités historiques avant activation. Cette exception bornée est un choix produit explicite de calibration ; si les essais montrent des incitations à rechercher le volume, retirer l'XP future des repères d'impact en les qualifiant de restitutions descriptives distinctes (pas un palier ludique à 0 XP). Jamais de quantité inconnue convertie en preuve personnelle.

## 2. Simulation exécutée

Calculs sur les deux modules purs exacts `economy-calibration.ts` et `economy-facts.ts`, sans DB ni données réelles. Tableau principal : 1 action confirmée par mois, pas d'organisation/trace/quiz/autre fait. Deux familles personnelles (participation et régularité) ; + deux familles Mohs seulement si les quantités personnelles sont qualifiées. La colonne grades représente les rangs visuels par famille principale, pas un nombre de badges distincts ; les paliers sont les seuils XP atteints par famille.

| Mois | Actions | Kg / mégots conditionnels | XP terrain + régularité | Niveau | Paliers / grades par famille | XP avec impact | Niveau avec impact |
|---:|---:|---|---:|---:|---|---:|---:|
| 1 | 1 | 5 / 500 | 1,5 | 2 | 1 / 1 | 2 | 2 |
| 3 | 3 | 15 / 1 500 | 4,5 | 3 | 3 / 2 | 5,5 | 3 |
| 6 | 6 | 30 / 3 000 | 8,25 | 4 | 5 / 3 | 10,25 | 5 |
| 12 | 12 | 60 / 6 000 | 14,25 | 6 | 7 / 4 | 17,25 | 7 |
| 24 | 24 | 120 / 12 000 | 26,25 | 10 | 11 / 6 | 30,25 | 12 |
| 36 | 36 | 180 / 18 000 | 37,5 | 14 | 14 / 7 | 42 | 16 |
| 60 | 60 | 300 / 30 000 | 60 | 22 | 20 / 9 | 64,5 | 23 |

En régime durable après 24 mois, le gain moyen terrain + régularité est 0,9375 XP/mois ; un niveau de 3 XP demande environ 3,2 mois. Progression non proportionnelle aux quantités. À 12 mois, les 7 paliers de participation et les 7 de régularité ne créent que deux familles de badges, chacune grade IV. Avec deux Mohs, quatre familles actives. Les grades historiques restent disponibles.

Comparaison synthétique additionnelle (XP / niveau / badges actifs, uniquement les hypothèses indiquées). Organisateur : 1 action solo réelle par mois, 1 mesure traçable qualifiée par action et one-shot Donnée exemplaire 0,25 supposé acquis au premier mois ; pas de crédit additionnel de présence. Cartographe : 1 présence + 1 trace acceptée de la même action par mois, one-shot Du terrain à la carte 0,5 au premier mois. Apprentissage : 10 bonnes réponses distinctes vérifiées par mois, non disponible comme économie V3 tant que la preuve serveur n'existe pas. Feedback : 1 bug distinct accepté par mois, progression générale et collection bug. Occasionnel : une action tous les trois mois.

| Profil | 1 mois | 3 mois | 6 mois | 12 mois | 24 mois |
|---|---|---|---|---|---|
| Consultation sans preuve | 0 / 1 / 0 | 0 / 1 / 0 | 0 / 1 / 0 | 0 / 1 / 0 | 0 / 1 / 0 |
| Occasionnel | 0 / 1 / 0 | 1,5 / 2 / 2 | 3 / 2 / 2 | 6 / 4 / 2 | 9,75 / 5 / 2 |
| Bénévole mensuel | 1,5 / 2 / 2 | 4,5 / 3 / 2 | 8,25 / 4 / 2 | 14,25 / 6 / 2 | 26,25 / 10 / 2 |
| Bénévole avec impact personnel | 2 / 2 / 4 | 5,5 / 3 / 4 | 10,25 / 5 / 4 | 17,25 / 7 / 4 | 30,25 / 12 / 4 |
| Organisateur | 2,25 / 2 / 4 | 6,25 / 4 / 4 | 11 / 5 / 4 | 19 / 8 / 4 | 34,75 / 13 / 4 |
| Bénévole cartographe | 2,5 / 2 / 4 | 6,5 / 4 / 4 | 11,5 / 5 / 4 | 19,5 / 8 / 4 | 35,5 / 13 / 4 |
| Apprentissage | 0,5 / 1 / 1 | 1 / 1 / 1 | 1,5 / 2 / 1 | 2 / 2 / 1 | 3 / 2 / 1 |
| Feedback accepté | 0,5 / 1 / 2 | 1,5 / 2 / 2 | 2 / 2 / 2 | 3 / 2 / 2 | 4,5 / 3 / 2 |

Ces 40 lignes profil-période sont des simulations de la politique pure, pas des tests du ledger ni des statistiques réelles. Pour l'organisateur et le cartographe, les badges supposés comprennent les familles et le one-shot indiqués ; aucun autre fait. Vérifier également l'organisateur avec plusieurs qualifications simultanées, 7 spécialisations, 10 actions un jour, 100 validations tardives, visites répétées et faux signalements. Le calibrage cible un gain ordinaire terrain de 0,75 à 2 XP et un seul retour proactif par compte/jour, sans plafonner les preuves valides.

## 3. Candidats réalisés et réception ordonnée

### Jalon A : politique, niveaux, preuves et assemblage (code candidat)

- `economy-calibration.ts` centralise les calendriers, grades, XP, niveaux et one-shot ; `economy-facts.ts` transforme des inventaires complets qualifiés en faits pour le moteur existant, dédoublonne les rôles par action, calcule les mois actifs, différencie une famille désactivée d'une source vide et refuse les données contradictoires. Pas de nouveau ledger, sourceTable economy_proofs est un namespace logique.
- `economy-related-action-evidence.ts` charge strictement en batch les actions liées aux présences et traces, et prouve leur état réel/final, indépendamment de la relation organisateur. Ceci traite le défaut de la jointure CURRENT sur actionState.validatedActions. Les tests isolés ne prouvent pas la requête Supabase.
- Les remplacements niveaux, règles et registry enregistrent les types economy_base_credit/economy_tier_unlock, sans activer le loader ni modifier les anciennes règles tant que la transition n'est pas raccordée. Les contrats d'extension/terrain et Mohs sont des remplacements ciblés. La projection collection distingue seuil XP et prochain grade ; le correctif de projection du premier arbitre SPOGOMI est inclus.
- Important : la révision 18 reste inchangée dans les candidats de contrat pour éviter une activation accidentelle. Lors de réception, incrémenter à la prochaine révision monotone et figer les introducedInRulesRevision historiques (collections et jalons de l'expansion 18, spécialisations 16, nouveaux contrats selon leurs révisions). Ne pas annoncer toutes les mécaniques anciennes comme nouvelles.

### Jalon B : raccordement restant (ne pas reproduire la politique)

Modifier l'orchestration dans `gamification-facts-loader.ts`, sans seconde requête par badge : construire les EconomyProof à partir des présences et géométries réelles jointes par le candidat, preuves d'organisation d'actionState.engagementProofs + nombre d'organisateurs canonique dans action_declare_validation, lieux distincts avec preuve du writer (pas clic), clean zones canoniques, cycles de polyvalence de l'owner sur actions admissibles, feedbacks acceptés unitaires, dossiers de modération issus de loadResolvedModerationCasesForUser autorisé. Les deux rôles utilisent la même date d'action. Laisser learning désactivé si l'identité de réponse distincte/anti-rejeu ne peut pas être prouvée ; préserver ses événements V2 valides, ne pas interpréter une famille désactivée comme un inventaire vide. Ne pas utiliser les anciens seuils ou le ledger comme substitut des preuves unitaires. Les erreurs AuthN/AuthZ ou de lecture interrompent l'opération, pas de fallback vers benevole. Conserver les preuves d'actions et de rôle du contrat actuel. Faire consommer la jointure correcte aussi par buildEngagementProofSnapshot. Tester la lecture stricte avec les fixtures réelles.

Supprimer du flux **nouveau** les crédits historiques en doublon : ancien action_declare_validation, participant_tier_unlock, new_place_discovered/new_place_milestone/explorer_tier_unlock, clean_zone_task, action_monthly_regularity, action_balance_cycle, verified_geometry_contribution, product_feedback_accepted et ancien palier moderation/quiz lorsque leur famille V3 active les remplace. Conserver leurs calculs historiques pendant la transition; ne pas supprimer au hasard leurs writers. Un seul writer de récompenses CURRENT via la réconciliation. Inspecter la branche directe `moderation-progression.ts` (delete/insert), quiz, participation, zones et parrainage, et les déclencheurs d'Actions/feedback/geométrie/mobile ; ne pas créer de nouvelles écritures directes. `gamification-reconciliation-plan.ts` doit reconnaître le namespace economy_proofs uniquement pour les événements légitimes et appliquer les transitions de version. Les montants des one-shot fixes doivent venir de la politique et non des anciennes valeurs indiquées par les producteurs. Le parrainage doit garder sa preuve utile, mais +2 historique n'est plus un second bonus nouveau. Vérifier le classement structures qui lit actuellement source_table=actions et source_id=action.id ; ne pas lui attribuer les XP personnelles de présence ni perdre les XP organisation légitimes.

Converger le catalogue global, `gamification-catalog-progression-facts.ts`, `gamification-catalog.ts`, `families.ts`, `gem-progression.ts`, `quiz-learning-progression.ts`, DTO, `leaderboard-badge-projection.ts`, résumé et UI : seuil XP et grade visuel distincts, pas de fallback artificiel +5, ne pas faire croire qu'un grade est atteint sans preuve réelle. Les grades actifs sont une famille/identité, le compteur public historique grades+one-shot ne doit pas être redéfini sans décision de compatibilité. Le parrainage est une collection XP indépendante (parent null) ; la somme doit rester correcte sans le présenter comme XP de feedback ou organisation, ni le classer silencieusement en legacy. Ne pas publier les références de preuve privées dans les DTO publics. Les tests historiques de barèmes et de types nécessitent mise à jour sémantique et conservation de fixtures V2 ; ne pas abaisser les assertions pour faire passer un test.

### Jalon C : transition et notifications

**BLOCAGE d'activation : transition historique non implémentée ni validée.** Le réconciliateur CURRENT reconstruit tout le ledger qu'il possède ; une substitution directe de fichiers réduirait ou dupliquerait les XP. Décision recommandée : transition prospective par frontière de fait canonique explicite, conserver les anciens montants et grades sur leurs preuves encore valides, sans seconde monnaie ; conserver l'évaluation historique versionnée nécessaire aux corrections. Produire un plan de correspondance des identités pour mêmes actions, paliers, anciens compagnons et spécialisations (ancien sourceId contient version + action ; candidat par famille/palier stable). Éviter de réattribuer un grade Mohs ancien par abaissement de son seuil ; le nouveau barème et la date d'acquisition doivent rester cohérents. Préparer un dry-run avant de décider l'attribution des nouveaux seuils déjà dépassés (ne pas créditer automatiquement tout l'historique). Conserver le ledger hors CURRENT et les preuves de rétraction. Quantifier changement de niveau sur profils existants, conserver historique et décider la politique de migration; aucune exécution sur production par défaut. Ne pas mettre en service un barème qui ne sait pas reconstruire sa propre transition.

Le SQL candidat `20261130000090_gamification_daily_celebration.sql` ajoute uniquement une RPC server-only et une contrainte unique par compte/jour UTC pour la célébration proactive, à partir d'un reçu final owner-scoped; le reçu détaillé reste distinct et n'est pas supprimé. La preuve pgTAP candidate vérifie ACL, ownership, absence de doublon et exclusion rules_update. Vérifier nom de migration libre, privilèges et types réels, compatibilité avec RPC actuelle, raisons réelles des reçus ordinaires (le candidat n'autorise que other), comportement de concurrence, fuseau UTC, notification par compte et préférences. Raccorder après persistance réussie d'un reçu final positif, substituer au broadcast par événement dans announcements/progression-profile-refresh/progression-level-refresh et autres writers, y compris toasts client. Ne pas créer de notification globale, ni masquer l'historique des reçus, ni dupliquer les notices par appareil. Pas de migration distante, et pas de crédit XP dans cette RPC.

### Jalon D : preuves et documentation

Exécuter typecheck, lint et tests ciblés sur le candidat effectivement intégré ; compatibilité clients, niveaux exacts et seuils historiques, corrections/rétractions, répétition, double rôle, coorganisateurs, sources étrangères/incomplètes, actions démo, concurrence, transitions, inventaires complets, comparaisons des 40 scénarios par vrai moteur, journées riches et anti-farming. Vérifier PostgreSQL et RLS avec lane autorisée, SQL pgTAP et concurrence, comportement Clerk navigateur, nouvelles projections de badge/grade et cohérence des niveaux privés/publics, notifications et reçu. Ne pas utiliser V8 comme preuve d'intégration ni bloquer la publication uniquement pour V8 suspendu. Mettre à jour la documentation canonique `features/gamification/GAMIFICATION_ENGINE.md`, `features/gamification/README.md`, `features/gamification/calibration-economie-xp.md`, `product/gamification-inventory.md`, `product/gamification-non-competitive.md` et la fiche route-first pertinente, en distinguant CURRENT et PLAN. Retirer les candidats consommés après vérification, conserver uniquement les reliquats conditionnels. Les chantiers expansion et moteur déjà intégrés ne sont pas à reproduire.

## 4. Preuves exactes et limites

- `git ls-remote https://github.com/maxd4/CleanmyMap.git HEAD` dans le conteneur : résolution github.com impossible. `HOOK_NOT_AVAILABLE` ; aucun checkout du workspace ni dépendances Vitest disponibles via ce conteneur.
- `STATIC_CONTRACT PASS` : TypeScript 5.8.3, `tsc --strict --noEmit --target ES2022 economy-calibration.ts economy-facts.ts` sur les deux sources exactes, git hash-object = b542e1620ff9d51a49df0d0ac9c16524a246b69f et e3f9c4459e70796f9de4f6b5fab412a5f084b745.
- `EXECUTED_BEHAVIOR PASS` isolé : Node 22.16.0, 6 scénarios de politique (499 frontières de niveaux, 13 013 couples famille/compteur de 0 à 1000, cadence mensuelle, double rôle, entrées invalides, impact fini) et 5 scénarios d'assemblage (compilation CommonJS strict et node:test). Harness adapté de manière indépendante depuis les assertions candidates ; ne pas revendiquer l'exécution Vitest workspace. Simulations de la section 2 exécutées en Node sur le module exact ; no I/O.
- Autres candidats : préparés par modifications des sources GitHub exactes ; tests Vitest ajoutés mais `NOT_RUN`, types et intégration du workspace `NOT_RUN`. Tests pgTAP et concurrence DB `DB_SEMANTICS_NOT_EXECUTED`, couverture `NOT_MEASURED`, preuve empirique de motivation non prouvée. Contrôles automatisés de gouvernance documentaire workspace `NOT_RUN`. Aucune mutation SQL ni production.

**STOP CONDITION de pré-intégration :** fichiers candidats réels, table de correspondance et preuves isolées publiés et relus. **STOP CONDITION du chantier runtime :** barème réellement consommé par l'unique moteur, transition historique sûre et évaluée, preuve positive à chaque palier et one-shot actif, grades lisibles, progression spécialisée non bloquée, aucune récompense de navigation/faux fait, notification quotidienne atomique et sobre, historique et AuthZ préservés, simulations et preuves runtime/SQL/navigateur obtenues, documentation CURRENT alignée, publication relue. Les preuves individuelles d'apprentissage et les futures fonctionnalités non démontrées restent PLAN.

## 5. Identité visuelle des badges : complément du même candidat

**Décision produit V3 / non activée.** Ce complément remplace les rattachements visuels proposés auparavant, sans modifier la monnaie XP, les preuves, les droits ou le nombre de progressions. Owner : `badge-visual-identity.ts` pour identité graphique, `economy-calibration.ts` pour seuils, `economy-badge-grades.ts` pour projection de grades à partir des compteurs V3 qualifiés. Les trois rôles sont indépendants. Aucun asset réseau, nouvelle dépendance, moteur d'animation ou deuxième ledger. `BadgeEmblem` réutilise `BadgePictogram` et les primitives existantes. En modes exhaustif, minimaliste et sobre, les mêmes pictogrammes, seuils et états restent lisibles. Pas de condition d'accès implicite dans un badge.

| Échelle | Missions | Nombre | Forme |
|---|---|---:|---|
| Participation / engagement terrain | Participation, régularité, responsable de groupe, mégots, recyclables, ordures ménagères, verre | 7 | Écusson |
| Gemmes / responsabilités | Organisation, polyvalence, modération, organisateur référent, coorganisateur | 5 | Hexagone facetté |
| Exploration | Lieux distincts | 1 | Rose des vents |
| Atmosphère | Zones propres | 1 | Cercle |
| Apprentissage | Réponses distinctes validées | 1 | Livre |
| Cartographie | Traces acceptées | 1 | Polygone topographique |
| Collections | Amélioration du produit, mobilisation, mesures, tri, formalités, parcours, parrainages, bugs, idées, améliorations | 10 | Médaillon |
| Mohs | Déchets personnels, mégots personnels | 2 | Cristal |
| Territoriale | Arrondissement, commune, département, région, pays | 5 | Couronne |
| Total évolutif | 26 familles principales et sous-progressions, 2 Mohs, 5 territoriales | 33 | |

La régularité quitte Gemmes : elle valorise la continuité de participation ou d'organisation, pas une responsabilité. Le feedback quitte Gemmes : une contribution produit acceptée appartient à la même famille graphique que ses collections spécialisées. Les 25 identités one-shot existantes restent représentables, y compris les compagnons historiques, sans leur donner un nouveau statut ou un nouvel événement. Les 3 distinctions scolaires sont des one-shot collectifs (pas la progression personnelle Apprentissage), les 10 récompenses SPOGOMI restent des occurrences certifiées indépendantes et non comptées dans les 33. Les couleurs de podium bronze/argent/or sont conservées.

### Nomenclature et distinction

- Gemmes V3 : Jaspe, Améthyste, Saphir, Rubis, Émeraude, Opale, puis Opale 2, 3… L'échelle Mohs conserve ses dix minéraux propres. Les couleurs correspondent au grade gemme ou minéral, pas à l'XP totale.
- Participation : Premier pas, Engagement, Constance, Persévérance, Fidélité, Pilier terrain, puis continuation numérotée. Pas de titre de coordinateur ou cartographe pour une simple présence.
- Exploration : Éclaireur local, Arpenteur, Repéreur, Explorateur confirmé, Explorateur expérimenté, Maître des lieux, puis continuation numérotée.
- Atmosphère : Brise, Horizon, Azur, Aurore, Zénith, Éden, puis continuation numérotée.
- Apprentissage : Découverte, Compréhension, Consolidation, Approfondissement, puis continuation numérotée. Ce sont des noms de reconnaissance, pas une certification de maîtrise.
- Cartographie : Premier tracé, Repère, Tracé confirmé, Relevé expérimenté, Atlas, Référence cartographique, puis continuation numérotée. Collections : Grade 1, 2, 3… Toujours afficher le nom de la mission et le grade.
- Chaque combinaison échelle + pictogramme des 33 est distincte. La forme reste stable quel que soit le grade ; pictogramme stable par mission, matière et numéro de grade évolutifs. Une progression bloquée garde son pictogramme avec un traitement neutre et l'état non acquis. Ne pas utiliser la couleur seule ni l'apparence comme preuve d'acquisition.
- Les nouveaux noms concernent les grades V3 ; les IDs métier et anciens libellés historiques sont conservés par la transition. Les clés `mission:visual-grade:seuil` ne sont que des identifiants de présentation, jamais des logicalId du ledger.

### Candidats réalisés et articulation avec la transition

Les fichiers de ce complément sont listés dans le même manifeste v2 que le lot économique. Les candidats `current-progressions.ts` et `badge-catalog.ts` consomment les échelles centralisées, sans modifier les IDs métier. Le composant `BadgeEmblem` dessine une forme SVG statique et réutilise le registre d'icônes existant enrichi. La [direction visuelle PLAN approuvée le 30 novembre 2026](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md) fixe le double contour, la tuile arrondie, le pictogramme central et le cartouche de grade. L'implémentation candidate décline précisément ces éléments : teintes de référence, forme interne à 80 %, cartouche romain I à XX puis décimal, dégradé décoratif uniquement en exhaustif. Les entêtes des cartes en cours et à débloquer emploient la tuile de mission (sans signal de grade acquis) ; les emblèmes de l'album et des acquis conservent leur forme et leur cartouche. Aucune modification du registre des 33 identités ni des seuils. Les écarts intentionnels de contraste sont décrits dans la direction PLAN. Les tests de rendu statique ont été complétés ; preuve navigateur et Vitest workspace toujours NOT_RUN. PASS isolé sur le corps exact de formatBadgeRank après retrait des annotations TS : 100 000 rangs positifs vérifiés, transition XX/21 comprise ; vérification statique des contours, du cartouche et de la classe exhaustive-only. Empreintes SHA-256 des quatre candidats modifiés vérifiées. HOOK_NOT_AVAILABLE ; aucune preuve de rendu intégré, accessibilité complète ou CI. Ne pas réintroduire de rendu générique en consommant ces candidats. Il est raccordé au catalogue, aux collections, aux one-shot, aux spécialisations, à Mohs, aux Légendes territoriales, aux occurrences SPOGOMI et à la vue de badge infini du profil. Les statuts territoriaux et sportifs restent issus des preuves de leurs owners, jamais d'un calcul UI.

`buildEconomyProgressionFacts` dans le fichier de projection du catalogue reçoit les compteurs qualifiés de `buildEconomyFacts`, conserve les IDs de seuil V2 correspondants lorsque fournis et transmet explicitement le prochain seuil XP. L'ancien loader n'est pas activé sur V3 : il doit appeler cet adaptateur au cutover décrit au jalon B et ne doit pas déduire un grade V3 à partir de compteurs V2 approximatifs. `visualGrades` distingue le meilleur grade, le suivant et les précédents de `currentTier/nextTier/previousTiers`, qui décrivent les paliers XP. Le grade suivant peut donc différer du prochain palier XP. À deux participations, le palier 2 est atteint, mais le grade Premier pas reste actif jusqu'à trois. Le catalogue et la synthèse privée utilisent l'objet de grade explicite lorsqu'il est fourni. Le modèle permet `visualGrades.historical` ; son alimentation depuis les anciens acquis encore valides fait partie de la transition, aucune reconstruction historique n'est inventée. L'album affiche le meilleur grade et le prochain, avec historique consultable ; l'onglet acquis n'expose pas un grade verrouillé. Les collections conservent leur ID de famille historique. Les badges d'impact utilisent `getMohsThresholds` pour l'historique, pas une division par le pas courant (incorrect avec des seuils non uniformes). Le grade Talc à zéro n'est pas une acquisition.

Restent à terminer avec la réception économique : convergence du profil historique (`InfiniteBadge.model.ts`, modal, `monthly-regularity-badge.tsx`, `action-balance-badge.tsx`) vers les mêmes projections serveur, suppression des calculs de grades/XP parallèles, libellés localisés, retour de grades historiques et détails, vérification des consommateurs de reçus et classements. Ne pas compter les paliers XP intermédiaires comme nouveaux grades dans le nouveau compteur ; conserver les anciens compteurs publics jusqu'à transition explicite, sans exposer de preuve privée ni de modération. L'UI native ne consomme pas actuellement ce composant Web ; aucun changement mobile ajouté, préserver les DTO et la possibilité d'un rendu natif indépendant. Les modes d'affichage sont un chantier parallèle, aucun de leurs candidats n'est remplacé ici. Ne pas activer séparément ces fichiers avant le cutover économique.

### Preuves de ce complément

- PASS isolé : évaluation JavaScript des trois blobs exacts (politique, identité et projection de grades) après retrait explicite des annotations TypeScript, contrôle de 33 couples uniques, 25 identités one-shot, 58 références de pictogrammes dans le registre et 26 026 couples mission/compteur de 0 à 1000 ; assertions grade actuel, suivant, historique, appartenance au palier XP, matière et rejet du mauvais rattachement. La dernière modification de la projection ajoute seulement un champ de type optionnel `historical`, sans changer le code exécuté.
- Contrôles de correspondance source/cible et empreintes SHA-256 des 38 artefacts, motifs de secrets ciblés et UTF-8/terminaisons. Les cinq jeux de tests du lot précédent n'ont pas été réexécutés dans ce complément. Quatre nouveaux fichiers de tests ou adaptations Vitest sont préparés, y compris rendu statique de la séparation palier/grade et distinction d'une mission. `NOT_RUN` pour Vitest, tsc workspace, rendu réel, accessibilité et CI ; `HOOK_NOT_AVAILABLE` (git ls-remote exécuté : Could not resolve host: github.com). `DB_SEMANTICS_NOT_EXECUTED`, `NOT_MEASURED`.
- À la réception : prouver la convergence des 33 familles sur la page Gamification et le profil autorisé, identité unique et état visible pour grade acquis/non acquis, rétraction et historique, séparation grades/paliers, labels français/anglais, contraste, reflow et focus dans les trois modes d'affichage, rendu navigateur desktop/mobile, et maintien de l'AuthZ. Ne pas lancer FULL hors politique.

**STOP CONDITION complémentaire :** un seul catalogue d'identités et une seule projection de grades consommés par les surfaces réellement actives ; les nouveaux paliers ne multiplient pas les badges visibles ; aucune distinction historique valide perdue, aucun faux acquis, aucune permission implicite, aucun score modifié par le rendu ; preuves et documentation CURRENT alignées au cutover.
