# Fixture d'action de référence

`buildReferenceActionFixture` dans `../reference-action-fixture.ts` assemble
une action fictive à partir des contrats de création, du fichier
`operation-paris-propre-2026.gpx`, du parseur GPX canonique et des médias de ce
dossier. Le constructeur est déterministe et sans effet de
persistance; la suppression de ce dossier et du test associé retire entièrement
la fixture.

Cette fixture est réservée aux tests des générateurs de rapports. Elle ne crée
pas une ligne dans Supabase, des inscriptions, des équipes persistées ni des
relations `action_organizers`. Les équipes et structures sont des données de
fixture séparées et explicitement fictives. Aucun ID externe ou utilisateur
réel n'est utilisé. Ne pas l'importer dans les statistiques, récompenses,
cartes ou publications.

Les trois PNG sont des bytes réels, leurs métadonnées sont lues depuis les
fichiers et leur réutilisation est autorisée par `RIGHTS.md`. Les exports
actuels n'intègrent pas les médias d'action dans les paquets; le test vérifie
qu'aucun chemin ou URL fictif n'est inventé.
