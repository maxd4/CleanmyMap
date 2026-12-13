# 04 | UX/UI carte et formulaire (P1)

Candidats 02/03 retirent le CTA de création du planner intégré, affichent un état de rattachement et sortent son accès des options avancées. Ils ne constituent pas encore la refonte carte-first. Owner : `RouteSection`, `RouteResults`, `route-map.tsx`, `terrain-action-section.tsx`, composants du design system. Préserver Leaflet/CARTO et leurs géométries, les modes d'affichage canoniques, clair/sombre et navigation clavier.

## Composition cible

Desktop : carte visible avant calcul, carte dominante à droite et panneau compact à gauche ; résumé court après calcul, détails explicatifs secondaires. Mobile : carte principale et panneau de paramètres inférieur repliable ; bouton de génération accessible et états d'attente/erreur visibles. Ne pas imposer de dimensions fixes qui masquent la carte ; `invalidateSize` après changement de panneau si nécessaire. Éviter les doublons de cartes en simultané, conserver les attributions et les contrôles de zoom. Respecter le focus, les labels, le contraste et l'annonce des mises à jour.

Terrain : méthode de parcours explicite (automatique, événement, guidé, import GPX, description manuelle), zone fixe sans parcours obligatoire. Départ, arrivée, créneau, participants, groupes, topologie, objectif en premier ; pondération, limites et méthode avancées dans disclosure. Préremplir les champs canoniques, ne pas présenter une double saisie contradictoire. Afficher l'état de rattachement local et la sauvegarde réelle du formulaire, permettre le retrait. Si calcul obsolète, expliquer et inviter à recalculer ; pas d'export obsolète.

Résultats : distance, durées distinctes, nombre de groupes, rendez-vous, provenance réseau/estimée, risques/données indisponibles. L'utilisateur garde le contrôle des alternatives et publications. Pas de nouvelle dépendance UI. Raccorder le terrain existant plutôt que recréer formulaire et carte.

Preuves : captures Playwright desktop et mobile sur les routes authentifiées et entreprise, parcours clavier, thèmes/modes disponibles, résultat vide, GPS refusé, départ carte, attente, erreurs, action liée. Vérifier comportement, pas seulement les snapshots. Mettre à jour fiches CURRENT concernées.

STOP CONDITION : un nouvel utilisateur peut préparer un parcours sans quitter son formulaire ; carte et commandes restent utilisables au mobile et desktop sans double saisie, ni disparition de fonctions.
