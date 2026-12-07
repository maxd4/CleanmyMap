# Réception des anciens lots après EcoLogits et le solveur V2

**Statut : CANDIDATE / PLAN.** Base vérifiée : `82e2d434deb26091507fc0f6d303c4100329139c`, 04/12/2026. Aucune mutation distante. Le contenu de `remplacements/` est une livraison documentaire à réconcilier, pas un deuxième ensemble de specs à laisser durablement dans le dépôt. Extraire à la racine sans écraser les autres candidats ni les travaux locaux.

## Décision de chantier

Recevoir d'abord E1, E2, E3 et le solveur V2 (S1 à S5). E4, documentation des impacts non compensables, peut être reçu indépendamment. E3 ne requiert pas V2 déjà intégré : avant V2, contrôler le consommateur réellement actif sans activer de nouvelle fonctionnalité. Après V2, contrôler le raccordement des deux parcours. Les anciennes dépendances artificielles entre pédagogie, B2B et comparateur sont supprimées. Les preuves existantes compatibles sont réutilisées.

Ce dossier contient des textes de remplacement complets pour le manifeste, le guide, les lots 3, 4, 09, 10, 11, 12, 14, 15, 16, 18 et 21, l'errata et la passation 21. Les références scientifiques denses (01, 02, 13, 17, 19, 20, 22, 23, 24) restent des entrées utiles, à corriger selon `RECONCILIATION_SOURCES.md` : ne pas effacer de connaissance unique. Les lots 1 et 2 ne sont pas à réimplémenter. Leur réception restante est décrite dans le lot R0. Aucun nouveau code ou SQL n'est fourni, aucune preuve nouvelle de production.

## Ordre et jalons

| ID | Travail | Condition d'ouverture |
| --- | --- | --- |
| R0 | Réception documentaire, preuve ciblée Personal AI 1/2, décision SQL | Après fondations et V2; preuves indépendantes exécutables plus tôt |
| R1 | Ancien lot 3 : historique, agrégats, budgets, conflits et révisions | Owner déclarations actuel, isolation et contrats de persistance qualifiés |
| R2 | Restes 4/09 : navigation et passage à l'action | V2 reçu; R1 uniquement pour les liens privés à son historique |
| R3 | Ancien lot 12 : entraînement et limites | E4 reçu; aucun besoin du défi ou du B2B |
| R4 | Ancien lot 10 : Apprendre/quiz | Contenus R3 et V2 disponibles |
| R5 | Ancien lot 21 : comparateur | Données comparables et preuves; sinon démonstrateur fictif explicite, recommandations réelles CONDITIONNELLES |
| R6 | Ancien lot 11A : preuve de part personnelle et défi privé | R1, V2, Actions et preuves transactionnelles nécessaires |
| R7 | Ancien lot 18A : bilan personnel multidimensionnel, filières attestées | R6; V2 pour les scénarios, Actions pour les observations |
| R8 | Ancien lot 11B : récompenses quantitatives | CONDITIONNEL : décision produit de dérogation, anti-farming, réconciliation; sinon NON_GAMIFIED maintenu |
| R9 | Ancien lot 14 : attestation et partage sélectif | R6, R7 pour les rubriques terrain; preuve de droits |
| R10 | Ancien lot 15 : affectation et bilan structure | R9, owner organizations existant, preuves de bénéficiaire unique |
| R11 | Ancien lot 16 + 18B : rapports et financement pilote | R10, Reports existant, preuves et cadre juridique du pilote |

R3/R4 et R5 peuvent avancer indépendamment du B2B. R8 n'est pas un préalable à R9-R11. E4 ne doit pas être rejoué si reçu. Le comparateur n'est pas une dépendance du défi. R2 ne réécrit pas le solveur ni les écrans déjà validés. Pour chaque lot, conserver uniquement les restes constatés dans le checkout réel. Les lots conditionnels restent PLAN tant que la condition n'est pas satisfaite.

## Lire et appliquer

- `remplacements/README_CODEX.md` : manifeste maître à fusionner dans le README parent, avec les preuves nouvelles réelles, pas un overwrite aveugle.
- `remplacements/SPECIFICATIONS_PLAN/` : contrats d'exécution actualisés, un fichier par lot historique ; R6/R8 et R7/R11 sont des jalons séparables des fichiers 11 et 18.
- `RECONCILIATION_SOURCES.md` : modifications ciblées des textes de recherche à garder, et décisions de conservation.
- `RECEPTION_PERSONAL_AI_SQL.md` : écart établi du SQL historique, invariants et preuve de réception R0.
- `PROCEDURE_CODEX.md` : réconciliation, contrôles et clôture.
- `PROMPTS_CODEX.md` : prompts courts, ordonnés, uniquement les travaux restants.
- `SHA256SUMS.txt` : intégrité du candidat, distincte du manifeste maître de l'ensemble des specs.

**STOP CONDITION documentaire R0** : le manifeste parent décrit l'état réellement reçu et les lots restants ; les instructions obsolètes sont remplacées, les décisions uniques préservées, le SQL historique écarté de toute exécution, les preuves Personal AI qualifiées, les candidats non consommés restent identifiés. Supprimer ce dossier de réconciliation une fois reçu, sans supprimer les lots non consommés. Publication uniquement par le workflow attesté canonique.
