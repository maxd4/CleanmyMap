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
repliables. Le chef d’équipe est facultatif, choisi parmi les membres de la
carte, enregistré avec le brouillon groupé et distinct de l’arbitre référent.
Le choix explicite « Confirmer cette proposition » transforme l’aperçu du
moteur existant en changements locaux; il ne persiste pas la composition.

Les codes de liaison restent privés dans la carte du membre concerné. Les
affectations d’arbitres continuent d’utiliser le mécanisme existant et leur
workflow de persistance indépendant.

## Limites de validation

Le test de composant couvre un jeu de 35 équipes / 105 compétiteurs et les
classes de grille responsive. Il ne constitue pas une preuve visuelle
navigateur desktop/mobile. La migration `20261203000001` ajoute le chef au
contrat du brouillon; elle est forward-only et n’est pas appliquée à une base
distante dans ce lot.
