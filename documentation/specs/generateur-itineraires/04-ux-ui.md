# 04 | UX/UI carte et formulaire (P1)

Les lots 02/03 intègrent le planner au formulaire et retirent son CTA de création autonome dans ce contexte. Le terrain expose carte et paramètres sur mobile par panneaux accessibles et garde les éditeurs GPX, description, arrivée et itinéraire opérationnel existants. Owner : `RouteSection`, `RouteResults`, `route-map.tsx`, `terrain-action-section.tsx`, composants du design system. Préserver Leaflet/CARTO et leurs géométries, les modes d'affichage canoniques, clair/sombre et navigation clavier.

## Composition cible

Desktop : carte visible avant calcul, carte dominante à droite et panneau compact à gauche ; résumé court après calcul, détails explicatifs secondaires. Mobile : carte principale et panneau de paramètres inférieur repliable ; bouton de génération accessible et états d'attente/erreur visibles. Le panneau terrain utilise une carte plus haute sur desktop, des onglets accessibles sur mobile et invalide sa taille lors de sa réouverture. Éviter les doublons de cartes en simultané, conserver les attributions et les contrôles de zoom. Respecter le focus, les labels, le contraste et l'annonce des mises à jour.

Terrain : méthode de parcours explicite (automatique, événement, guidé, import GPX, description manuelle), zone fixe sans parcours obligatoire. Départ, arrivée, créneau, participants, groupes, topologie, objectif en premier ; pondération, limites et méthode avancées dans disclosure. Préremplir les champs canoniques, ne pas présenter une double saisie contradictoire. Afficher l'état de rattachement local et la sauvegarde réelle du formulaire, permettre le retrait. Si calcul obsolète, expliquer et inviter à recalculer ; pas d'export obsolète.

Résultats : distance, durées distinctes, nombre de groupes, rendez-vous, provenance réseau/estimée, risques/données indisponibles. L'utilisateur garde le contrôle des alternatives et publications. Pas de nouvelle dépendance UI. Raccorder le terrain existant plutôt que recréer formulaire et carte.

Preuves attendues : captures Playwright desktop et mobile sur les routes authentifiées et entreprise, parcours clavier, thèmes/modes disponibles, résultat vide, GPS refusé, départ carte, attente, erreurs, action liée. Vérifier comportement, pas seulement les snapshots. Mise à jour des fiches CURRENT concernées après validation.

État de ce lot : la suite active du formulaire unique vérifie ses champs opérationnels et ses largeurs desktop/mobile ; le parcours Jour J vérifie les repères de groupes, la copie et l'impression. Les contrôles navigateur d'arrivée, calques et accès contextuels restent à réceptionner par la lane Supabase éphémère en `DEVELOPMENT`. Les contraintes locales de quota ne sont pas une preuve de rendu.

STOP CONDITION : R09–R11 doivent démontrer en navigateur la préparation depuis le formulaire, le rattachement, les alternatives et le rendu réel desktop/mobile ; les propositions ne remplacent pas implicitement l'actif.
