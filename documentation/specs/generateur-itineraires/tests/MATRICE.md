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
| R12 | Unit/pipeline | `PASS` — 3 tests Node vérifient doublons, hors emprise, sources/calendriers/temporalité/géométries et export invalide ; le contrat valide aussi le snapshot versionné importé |
| R13 | Science | `PASS` — 42 tests Web ciblés couvrent les facteurs actifs, prior morphologique, provenance et invariance des deux classements quand les signaux expérimentaux varient ; poids et coefficients actifs inchangés |
| R14 | E2E calques | `PARTIEL` — tests ciblés couvrent catégories, explications et contrôle Masquer/Afficher ; le toggle réel, absence de requête de recommandation et changement viewport restent à vérifier en navigateur |
| R15 | E2E accès | `PARTIEL` — 61 tests ciblés vérifient le rendu de projection et les URL carte/événement/planner ; le clic navigateur et les scopes coordinateur/entreprise restent à vérifier |

Candidats test fournis : `planner-form-attachment.test.ts`, test de writer inclus au patch 01. Les autres lignes sont des spécifications de tests, non des tests exécutés. Étendre les tests existants `route-section.test.tsx`, `route-campaign-3c.spec.ts`, `route-additionality.spec.ts` et les suites des owners réels. Utiliser fixtures canoniques et signatures du harness serveur pour les tests positifs ; ne pas assimiler un mock de validation à une preuve cryptographique ou DB. Vérifier les scripts npm du checkout et lancer les sélections pertinentes selon TESTING.md. En cas de fail, corriger ou établir la comparaison au parent sans abaisser les exigences. Pas de FULL systématique ni de migrations à appliquer sans besoin démontré. Couverture ciblée réelle : à mesurer. Consigner chaque commande et résultat, SHA/arbre exact, limites et preuves CI/navigateur.

État vérifié sur le worktree basé sur `47262bdb4216e694d54c49ae0e5574dbc1540746` : R12/R13 repassés (`node --test` : 3/3 ; Vitest géospatial : 42/42 ; typecheck Web : PASS). R14/R15 : Vitest ciblé déjà passé (61/61) sur le commit qui raccorde ces accès ; la validation navigateur reste absente. Le scan local `npm run artifacts:clean` a préservé les traces `ACTIVE`, `OWNER_UNKNOWN` et archives non prouvées sûres ; aucune suppression n’a été effectuée. Cette preuve ne vaut pas réception end-to-end.
