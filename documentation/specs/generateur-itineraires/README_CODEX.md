# Générateur d’itinéraires : dossier de passation hybride

Statut : CANDIDATE / NON INTÉGRÉ pour les lots encore ouverts. Les lots 1 et 2 sont reçus. Le code et les preuves ciblées du lot 5 sont publiés, mais sa réception stricte reste `PARTIEL` faute d'artefacts de couverture, de duplication et de scénarios attestés. Le lot 5 reste limité au contrat expérimental sans projection dans le ranking. Le périmètre des lots UI restants est WEB_ONLY. Base historique de rédaction : main `47077e92b9fa8fa210127aa848b4a18ba47b3455` (11 décembre 2026). Ce SHA n'est pas une consigne de checkout.

Objectif : rendre le générateur utilisable dans tous les parcours d'action et rattacher automatiquement le parcours généré au formulaire qui l'a demandé, sans créer une autre action. Conserver les preuves, le contexte d'organisation et la distinction parcours prévu/trace observée. Enrichir les facteurs de risque sans inventer de calibration.

## Réception

Les patches 00 à 03 et les trois fichiers `candidates/` ont été consommés par les lots R01–R08 et retirés après publication. Le patch 05 est consommé : ses deltas de plan sont déjà présents et le contrat v2 des quatre familles a été reçu avec des contributions inactives. Le patch 04 reste ouvert selon ses critères propres. Depuis la racine, vérifier son ancrage avec `git apply --check documentation/specs/generateur-itineraires/patches/<fichier>` avant toute intégration ciblée selon AGENTS.md. Préserver les modifications concurrentes.

| Lot | Candidats fournis | Reste à faire |
|---|---|---|
| 1 Rattachement | 01, 02, 03 + 2 modules + test consommés | R01–R08 reçus en ciblé ; preuve E2E hors de ce lot |
| 2 Fiabilité | 00, 01, tests de handoff consommés | R01–R08 : voir les preuves ciblées dans `tests/MATRICE.md` |
| 3 Opérationnel | 04 (arrivée stockée et message d'erreur) | UI arrivée, comparaison refresh, Jour J |
| 4 UX/UI | 02/03 (CTA et rattachement, accès non avancé) | Carte dominante, responsive, intégration terrain, tests navigateur |
| 5 Science | patch 05, recette scientifique et sources consommés | Snapshot expérimental v2, contrat et preuves ciblées publiés ; réception stricte `PARTIEL` (voir `tests/MATRICE.md`). Projection, fusion de POI et calibration restent PLAN/inactives selon les conditions d'entrée du plan canonique |
| 6 Calques | Spécification d'intégration et matrice | UI calques et accès contextuels à coder et tester |

Les lots 1 et 2 sont reçus. Le lot 5 a intégré son contrat expérimental sans activer de contribution ; sa réception stricte reste partielle jusqu'à l'obtention de preuves canoniques vérifiables. Poursuivre les lots 3 et 4 selon leurs preuves propres. Le lot 6 suit la convergence. Les décisions durables vont dans les documents canoniques existants.

## Documents

`01-rattachement.md` à `06-calques.md` : contrats détaillés et tâches résiduelles. `decisions/` : arbitrages et deltas documentaires. `tests/MATRICE.md` : preuves ciblées. `VALIDATIONS_CHATGPT.md` : faits et limites. `PROMPTS_CODEX.md` : prompts courts. `SHA256SUMS` : empreintes du contenu livré.

STOP CONDITION globale : les six lots sont intégrés dans main, les tests ciblés et les preuves de navigateur/confidentialité/persistance applicables sont produits, le classement n'utilise aucun facteur non justifié, les documents CURRENT sont exacts. Si une calibration est impossible, conserver les facteurs expérimentaux hors classement actif et documenter la condition d'activation. Clôturer les specs temporaires réceptionnées selon la gouvernance, sans travaux périphériques.
