# Matrice de réception ciblée (DEVELOPMENT)

| ID | Niveau et scénario | Critère observable |
|---|---|---|
| R01 | Unit, prefill | Date, coordonnées, arrivée, groupes et objectif projetés sans valeurs fictives ni conversion durée collecte en trajet |
| R02 | Unit, attachement | Snapshot signé valide + route utilisable => patch atomique ; vide, expiré, incompatible ou action étrangère => refus |
| R03 | Hook, promesses différées | Génération A puis changement d'options et B ; seule B peut être affichée/exportée/attachée même si A répond après B |
| R04 | Hook, origine/mode et remount | Annulation, cache isolé, GPS refusé, StrictMode, clic rapide, alternatives acceptées/refusées |
| R05 | Intégration formulaire | Rattachement automatique visible dans la carte de terrain, aucun push router ni seconde mutation de création |
| R06 | Persistance | Reprise après reload, mode guidé, contraintes et groupes, erreur stockage visible ; reprise legacy et duplication |
| R07 | Intégration auth | Changement compte/site/organisation/action, absence de droits, preuve falsifiée, action ID étranger : aucune fuite ni mutation |
| R08 | Versions | Action publiée : refresh propose, refuse/annule sans mutation, confirme explicitement ; contrôle de version et refus concurrent |
| R09 | E2E arrivée | `BLOCKED` — GPS, adresse et clic carte ; départ/arrivée ouverts distincts ; boucle sans arrivée incompatible ; restore sources valides |
| R10 | E2E parcours | `BLOCKED` — groupes, waypoints, estimations, alternative, comparaison géométrique et Jour J ; même parcours actif en export |
| R11 | E2E UX | `BLOCKED` — desktop/mobile, thème, modes, clavier, focus, attribution, carte avant génération et résultat dégradé ; captures |
| R12 | Unit/pipeline | `PASS` — import simulé : doublons, points hors emprise, sources/calendriers/temporalité/géométries; 3 tests Node, plus tests de contrat ciblés |
| R13 | Science | `PASS` — contribution inactive et invariance du classement existant ; tests ciblés du modèle et du contrat |
| R14 | E2E calques | `PARTIEL` — tests ciblés couvrent le rendu des catégories et le contrôle Masquer/Afficher ; restent à vérifier en navigateur le toggle réel, absence de requête de recommandation et changement viewport |
| R15 | E2E accès | `PARTIEL` — tests de contrat vérifient les URL depuis carte, événement et planner ; restent à vérifier en navigateur le clic et les scopes coordinateur/entreprise |

Candidats test fournis : `planner-form-attachment.test.ts`, test de writer inclus au patch 01. Les autres lignes sont des spécifications de tests, non des tests exécutés. Étendre les tests existants `route-section.test.tsx`, `route-campaign-3c.spec.ts`, `route-additionality.spec.ts` et les suites des owners réels. Utiliser fixtures canoniques et signatures du harness serveur pour les tests positifs ; ne pas assimiler un mock de validation à une preuve cryptographique ou DB. Vérifier les scripts npm du checkout et lancer les sélections pertinentes selon TESTING.md. En cas de fail, corriger ou établir la comparaison au parent sans abaisser les exigences. Pas de FULL systématique ni de migrations à appliquer sans besoin démontré. Couverture ciblée réelle : à mesurer. Consigner chaque commande et résultat, SHA/arbre exact, limites et preuves CI/navigateur.

État observé au SHA `2365cac3b13808f4f81d427c5eb332164f5c4d2d` : R09–R11 n'ont pas atteint le navigateur, car le préflight QA a bloqué sur `ARTIFACT_DISK_BUDGET_EXCEEDED`. R12/R13 : tests ciblés exécutés et réussis (3 tests Node d'import, suite web ciblée et typecheck). Ce relevé ne vaut pas réception end-to-end.
