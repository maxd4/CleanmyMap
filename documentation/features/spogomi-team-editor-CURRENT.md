# Éditeur de composition des équipes SPOGOMI — CURRENT

## État

L’espace organisateur utilise un panneau de participants recherchable et une
grille responsive de cartes d’équipes. Les affectations multiples et la
répartition déterministe restent dans `SpogomiCompositionDraft` jusqu’à
l’action globale « Enregistrer les modifications ». Annuler abandonne le même
brouillon. Les RPC existantes restent les owners de persistance et de
concurrence.

World Cup affiche la cible exacte de trois compétiteurs; Casual affiche les
bornes configurées. Les compositions verrouillées et les places marquées non
éligibles ne sont pas modifiables depuis l’éditeur. Les filtres de préparation
utilisent la projection serveur existante et les motifs détaillés sont
repliables dans le menu contextuel; une carte ne porte qu’un statut. Les
déplacements individuels et groupés ont des contrôles visibles au clavier, à la
souris et sur mobile. Les destinations qui dépasseraient la capacité configurée
sont indisponibles avant affectation. Le chef d’équipe est facultatif, choisi
parmi les membres de la carte, enregistré avec le brouillon groupé et distinct
de l’arbitre référent. Toute composition modifiée réconcilie le chef localement;
les triggers SQL effacent aussi un chef qui quitte ou abandonne son équipe et
refusent une désignation hors de l’équipe ou sur une place inactive.

La projection organisateur charge en une seule requête les liens privés entre
places officielles et candidatures collectives converties. Les compositions
issues de candidatures sélectionnées demandent une confirmation explicite dans
l’éditeur. Si cette projection échoue, les déplacements sont suspendus. Le RPC
de déplacement individuel ne peut pas modifier ces rosters; leur sauvegarde
groupée passe par la route organisateur existante.
Le choix explicite « Confirmer cette proposition » transforme l’aperçu du
moteur existant en changements locaux; il ne persiste pas la composition.

Les codes de liaison restent privés dans la carte du membre concerné. Les
affectations d’arbitres continuent d’utiliser le mécanisme existant et leur
workflow de persistance indépendant.

## Limites de validation

Les tests comportementaux couvrent 35 équipes / 105 compétiteurs, le contrôle
préventif des places et la confirmation de modification d’un roster sélectionné.
Le contrat pgTAP exerce la désignation, le refus inter-équipe, le déplacement et
le retrait du chef sur PostgreSQL éphémère. Cette preuve reste en attente de la
lane CI tant qu’elle n’a pas effectivement exécuté le test. Aucune migration
n’est appliquée à la base liée.
