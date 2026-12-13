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
| R09 | E2E arrivée | GPS, adresse et clic carte ; départ/arrivée ouverts distincts ; boucle sans arrivée incompatible ; restore sources valides |
| R10 | E2E parcours | Groupes, waypoints, estimations, alternative, comparaison géométrique et Jour J ; même parcours actif en export |
| R11 | E2E UX | Desktop/mobile, thème, modes, clavier, focus, attribution, carte avant génération et résultat dégradé ; captures |
| R12 | Unit/pipeline | Station partagée doublon, date/territoire non couverts, marché actif/inactif, événement futur/passé, parc intérieur/entrée |
| R13 | Science | Régression du classement avec nouveaux signaux désactivés ; pas de double comptage ; provenance et inconnus distincts |
| R14 | E2E calques | Toggling sans requête de recommandation, légende et source exactes, changement viewport, état indisponible |
| R15 | E2E accès | Carte/signalement/événement/coordinateur/entreprise vers un seul planner ; permissions, contexte et scope préservés |

Candidats test fournis : `planner-form-attachment.test.ts`, test de writer inclus au patch 01. Les autres lignes sont des spécifications de tests, non des tests exécutés. Étendre les tests existants `route-section.test.tsx`, `route-campaign-3c.spec.ts`, `route-additionality.spec.ts` et les suites des owners réels. Utiliser fixtures canoniques et signatures du harness serveur pour les tests positifs ; ne pas assimiler un mock de validation à une preuve cryptographique ou DB. Vérifier les scripts npm du checkout et lancer les sélections pertinentes selon TESTING.md. En cas de fail, corriger ou établir la comparaison au parent sans abaisser les exigences. Pas de FULL systématique ni de migrations à appliquer sans besoin démontré. Couverture ciblée réelle : à mesurer. Consigner chaque commande et résultat, SHA/arbre exact, limites et preuves CI/navigateur.
