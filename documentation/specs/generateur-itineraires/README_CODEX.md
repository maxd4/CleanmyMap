# Générateur d’itinéraires : dossier de passation hybride

Statut : CANDIDATE / NON INTÉGRÉ. Périmètre WEB_ONLY pour les lots 1 à 4 et 6, SHARED_BACKEND à confirmer pour le lot 5 selon les consommateurs de projection. Base factuelle : main `47077e92b9fa8fa210127aa848b4a18ba47b3455` (11 décembre 2026). Ce SHA n'est pas une consigne de checkout.

Objectif : rendre le générateur utilisable dans tous les parcours d'action et rattacher automatiquement le parcours généré au formulaire qui l'a demandé, sans créer une autre action. Conserver les preuves, le contexte d'organisation et la distinction parcours prévu/trace observée. Enrichir les facteurs de risque sans inventer de calibration.

## Réception

Extraire à la racine du dépôt. Les chemins sous `candidates/` sont relatifs à la racine du dépôt ; copier uniquement les fichiers absents après vérification de leur owner et du code actuel. Les patches sont des diffs ciblés : depuis la racine, vérifier chaque patch par `git apply --check documentation/specs/generateur-itineraires/patches/<fichier>`, puis l'intégrer sur le checkout réel selon AGENTS.md. Les hunks courts de 03 et 04 nécessitent une vérification d'ancrage et, si nécessaire, une intégration manuelle ciblée. Ne jamais écraser une modification concurrente ni utiliser un apply forcé. Ne pas traiter les candidats comme un runtime déjà fonctionnel.

| Lot | Candidats fournis | Reste à faire |
|---|---|---|
| 1 Rattachement | 01, 02, 03 + 2 modules + test | Intégration avec owner réel, persistance/reprise et preuve E2E |
| 2 Fiabilité | 00, 01, tests de handoff | Cas SWR/concurrence, brouillons guidés, tests hook |
| 3 Opérationnel | 04 (arrivée stockée et message d'erreur) | UI arrivée, comparaison refresh, Jour J |
| 4 UX/UI | 02/03 (CTA et rattachement, accès non avancé) | Carte dominante, responsive, intégration terrain, tests navigateur |
| 5 Science | 05 (plan canonique), décisions scientifiques | Imports, projection et validation expérimentale ; aucun coefficient inventé |
| 6 Calques | Spécification d'intégration et matrice | UI calques et accès contextuels à coder et tester |

Ordre technique : intégrer 00, 01, candidats TS/TSX, 02, 03 ; valider lots 1 et 2 ensemble par jalons cohérents. Puis 04, lot 3, lot 4. Lot 5 indépendant des changements UI si contrats partagés stables, appliquer 05. Lot 6 après convergence. Ne pas appliquer les candidats plusieurs fois ; examiner les changements déjà intégrés. Les décisions durables vont dans les documents canoniques existants, pas dans un nouveau manuel permanent.

## Documents

`01-rattachement.md` à `06-calques.md` : contrats détaillés et tâches résiduelles. `decisions/` : arbitrages et deltas documentaires. `tests/MATRICE.md` : preuves ciblées. `VALIDATIONS_CHATGPT.md` : faits et limites. `PROMPTS_CODEX.md` : prompts courts. `SHA256SUMS` : empreintes du contenu livré.

STOP CONDITION globale : les six lots sont intégrés dans main, les tests ciblés et les preuves de navigateur/confidentialité/persistance applicables sont produits, le classement n'utilise aucun facteur non justifié, les documents CURRENT sont exacts. Si une calibration est impossible, conserver les facteurs expérimentaux hors classement actif et documenter la condition d'activation. Clôturer les specs temporaires réceptionnées selon la gouvernance, sans travaux périphériques.
