# Réception des travaux actifs Mon empreinte IA

**Statut : PLAN / réception en cours.** Révision candidate du 04/12/2026, référence factuelle `82e2d434deb26091507fc0f6d303c4100329139c`. Réconcilier ce manifeste avec les commits et preuves effectivement obtenus lors de son intégration. Aucun état de réception nouveau n'est présumé.

Route canonique : `/reports?tab=empreinte-ia`. `/learn/empreinte-ia` redirige. `/methodologie` reste pédagogique, sans deuxième calculateur personnel. Les données privées restent owner-scoped. Les lots 0+08, 1, 2 ont des implémentations sur main ; la migration EcoLogits et le solveur V2 les font évoluer sans réintroduire les anciens noyaux. Les preuves PostgreSQL/RLS et CRUD/import authentifié de 1/2 restent à requalifier par scope, SHA et artefact ; les 87 tests unitaires historiques du 29 novembre ne suffisent pas. Aucun SQL candidat ancien n'est applicable en l'état.

## Ordre des travaux

1. Fondations E1-E3 : migration EcoLogits locale, parité, provenance et convergence ; E4 documentaire indépendant.
2. S1-S5 : réception du solveur V2, matériaux/filières, mégots, hypothèses/sensibilité et optimisation. Contraintes indépendantes CO2e, eau ACV comparable, nombre de mégots. Le proxy 500 L/mégot ne pilote plus le solveur. Pas de compensation ni de score de profil.
3. R0 : clôture documentaire et réception des preuves 1/2.
4. R1 : [suivi et budgets](SPECIFICATIONS_PLAN/06_LOT_3_SUIVI_BUDGET.md).
5. R2 : [clôture produit](SPECIFICATIONS_PLAN/07_LOT_4_CLOTURE_PEDAGOGIE_NAVIGATION.md) et [reste 09](SPECIFICATIONS_PLAN/09_COMPLEMENT_LOT_4_CURSEUR_MATERIAUX.md).
6. R3 : [entraînement et limites](SPECIFICATIONS_PLAN/12_POST_LOT_11_ENTRAINEMENT_MODELES_IMPACTS.md), puis R4 : [quiz](SPECIFICATIONS_PLAN/10_POST_LOT_4_APPRENDRE_QUIZ.md).
7. R5 : [comparateur](SPECIFICATIONS_PLAN/21_POST_LOT_18_ALTERNATIVES_MODELES_IA.md), CONDITIONNEL pour les offres réelles. Indépendant de la gamification/B2B. Candidat `CANDIDATS_LOT_21/` conservé jusqu'à réception ; passation et prévalidation utiles mais non preuve d'intégration.
8. R6 : [défi privé et parts personnelles](SPECIFICATIONS_PLAN/11_POST_LOT_4_DEFIS_CUMULS_GAMIFICATION.md), puis R7 : [bilan multidimensionnel personnel](SPECIFICATIONS_PLAN/18_POST_LOT_16_BENEFICES_MULTIDIMENSIONNELS.md), puis R8 : dérogation quantitative éventuelle (même spec 11, CONDITIONNELLE, pas de régression NON_GAMIFIED).
9. R9 : [attestation](SPECIFICATIONS_PLAN/14_POST_LOT_10_ATTESTATIONS_SALARIES_PARTAGE.md), R10 : [affectation structure](SPECIFICATIONS_PLAN/15_POST_LOT_14_AFFECTATION_STRUCTURES_TABLEAU_RSE.md), R11 : [rapport et financement](SPECIFICATIONS_PLAN/16_POST_LOT_15_RAPPORTS_FINANCEMENT_PILOTE.md) et volet professionnel de 18. Réutiliser Organizations et Reports déjà CURRENT. R8 non bloquant pour B2B.

## Contrats et cycle de vie

`SPECIFICATIONS_PLAN/00_LIRE_EN_PREMIER.md` et `ERRATA_CONTRATS_0_08.md` donnent les arbitrages actualisés. `01`, `02`, `13`, `17`, `19`, `20`, `22`, `23`, `24` conservent leurs recherches originales utiles ; les résultats V1 restent historiques, les nouvelles décisions V2 prévalent pour le runtime reçu. Les documents CURRENT et les owners runtime sont l'unique vérité courante. Absorber dans les owners les décisions durables non encore présentes, tenir la roadmap PLAN pour les développements futurs. Requalifier les anciens numéros et références, ne pas refaire les créations déjà reçues. Après chaque lot conforme, retirer les candidats consommés, préserver le travail étranger et publier selon AGENTS.md. Régénérer `MANIFEST_SHA256.json` à partir des fichiers réellement conservés (hors le manifeste lui-même), sans prétendre une validation runtime. Après réception complète, supprimer la zone temporaire entière, sans dossier d'archive de code dormant.
