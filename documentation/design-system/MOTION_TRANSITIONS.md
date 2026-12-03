# Motion & transitions — Contrat canonique

**Statut : CURRENT**

Motion sert au feedback, à la compréhension d’un changement d’état ou à une transition utile. Elle reste proportionnée au contexte et ne devient pas une animation décorative par défaut.

L’invariant de toute animation progressive est visible par défaut / fail-open : le contenu métier ne dépend jamais du démarrage d’un runtime d’animation pour être consultable.

Une animation ne doit jamais être nécessaire pour rendre visible un contenu essentiel.

## Modes d’affichage

- exhaustif conserve les transitions utiles proportionnées; les animations automatiques purement décoratives ne sont pas lancées.
- minimaliste utilise des transitions utiles courtes, sans lift, déplacement important, blur ni stagger décoratif.
- sobre est statique.

prefers-reduced-motion prévaut toujours sur le mode d’affichage et supprime le mouvement, le blur et les transitions animées. Les animations Framer Motion utilisent useReducedMotion() pour respecter cette préférence.

Les reveals automatiques décoratifs ont été supprimés. Les sections restent visibles sans attendre une animation. Les observateurs qui actualisent des données métier restent actifs.

Les célébrations de gamification conservent leurs événements, toasts, durées et déduplication dans les trois modes. Les sons et confettis décoratifs sont supprimés. Les actions métier et leurs feedbacks restent disponibles.

## Autorités

apps/web/src/styles/motion.css porte les helpers CSS communs. Les adaptations de ces helpers aux modes d’affichage sont portées par apps/web/src/styles/display-modes.css.

La navigation centrale desktop conserve un seul flux de données et de menus dans la présentation canonique classic. L’état actif et l’accent d’icône sont dérivés de la route; le survol et le focus ne déplacent jamais les voisins. Sobre et prefers-reduced-motion neutralisent les transitions de l’icône. Le contrat responsive est détaillé dans NAVIGATION_RIBBON.md.

Les animations fonctionnelles ponctuelles restent soumises à prefers-reduced-motion. Les ornements automatiques ne sont pas requis pour comprendre les données.
