# Modes d’affichage CleanMyMap — contrat canonique

**Statut : CURRENT**

Les valeurs et leur parsing appartiennent à apps/web/src/lib/ui/preferences.ts; les adaptations communes sont dans apps/web/src/styles/display-modes.css. Les consommateurs utilisent data-display-mode ou useSitePreferences().

## Invariants communs

Les modes changent la présentation, jamais les routes, données, permissions, fonctionnalités, validations, textes métier ou contrats d’accessibilité. Le thème mixed/dark reste indépendant du mode d’affichage.

Le runtime accepte exactement exhaustif, minimaliste et sobre. Toute autre valeur revient à exhaustif, qui est le mode par défaut.

| Mode | Contrat actuel |
| --- | --- |
| exhaustif | Présentation complète avec couleurs décoratives de famille, enrichissements utiles et transitions proportionnées. Les couleurs métier restent indépendantes. |
| minimaliste | Surfaces décoratives noir/blanc/gris adaptées au thème, sans dégradé, ombre ni flou décoratif; transitions utiles courtes. |
| sobre | Palette décorative neutre, surfaces unies, police système et présentation statique. |

Les dimensions, composants, titres PageHeader, familles de couleur et contrastes restent gouvernés par leurs contrats spécialisés. Minimaliste et sobre conservent les mêmes contenus et fonctionnalités.

## Présentation progressive

Les informations nécessaires à la compréhension et à l’action restent visibles. Les explications secondaires peuvent utiliser un disclosure natif existant : ouvert par défaut en mode exhaustif et replié en modes minimaliste et sobre, à partir de la même source de contenu. Les valeurs saisies, consignes, incertitudes matérielles, avertissements, informations légales et contenus pédagogiques essentiels ne sont pas masqués. Changer de mode ne réinitialise aucune saisie.

## Parité fonctionnelle et réglages

La navigation conserve, pour chaque profil, les mêmes destinations, actions et leur ordre dans les trois modes. Recherche, menus, sommaires et actions principales consomment les mêmes projections; le mode ne change ni leur disponibilité ni les permissions serveur. Les paramètres proposent les trois choix avec les libellés de preferences.ts. La préférence reste globale; la bascule ne remplace ni les données ni le travail saisi.

## Motion et effets décoratifs

prefers-reduced-motion prime sur le mode d’affichage et supprime tout mouvement non essentiel. Les consommateurs Framer Motion utilisent useReducedMotion(). Le contrat détaillé est dans MOTION_TRANSITIONS.md.

Les reveals automatiques et autres animations purement décoratives ne sont pas lancés, quel que soit le mode. Les célébrations conservent leurs événements, toasts, déduplication et durées; sons et confettis décoratifs sont supprimés. Le téléchargement, le partage et leurs feedbacks fonctionnels sont préservés. Les couleurs métier, légendes, graphiques, alertes et repères nécessaires restent colorés dans tous les modes.

## Contraste et accessibilité

Les six combinaisons de mode et thème conservent les contrastes requis, l’indicateur de focus, la navigation clavier et le reflow. Les couleurs des données et des états métier ne sont pas neutralisées avec les surfaces décoratives.
