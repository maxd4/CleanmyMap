# Motion & transitions — Contrat canonique

**Statut : `CURRENT`**

Motion sert au feedback, à la compréhension d’un changement d’état ou à une
transition utile. Elle reste proportionnée au contexte et ne devient pas une
animation décorative par défaut.

L’invariant de toute animation progressive (`progressive enhancement fail-open`) est
`visible par défaut / fail-open` : le contenu métier ne dépend jamais du
démarrage d’un runtime d’animation pour être consultable.

Une animation ne doit jamais être nécessaire pour rendre visible un contenu
essentiel.

### Exemples de visibilité

Un état initial canonique conserve l’information visible et n’anime que son
déplacement ou sa mise en forme :

```tsx
<motion.article
  initial={{ opacity: 1, y: 20 }}
  whileInView={{ opacity: 1, y: 0 }}
  viewport={{ once: true }}
>
  Contenu essentiel
</motion.article>
```

Le contrat interdit notamment :

```tsx
<motion.article initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1 }}>
  Contenu essentiel dépendant de Motion
</motion.article>
```

Les `opacity: 0` initiaux restent réservés aux éléments identifiés par
`data-motion-role="overlay"`, `"conditional"`, `"transient"` ou
`"decorative"` : backdrop/dialogue conditionnel, toast, animation de sortie
ou décoration qui ne porte pas l’information. `exit={{ opacity: 0 }}` reste
autorisé lorsqu’il ne masque pas un contenu initial nécessaire.

## Modes d’affichage

- `exhaustif` conserve les transitions utiles proportionnées; les animations
  automatiques purement décoratives ne sont pas lancées.
- `minimaliste` utilise des transitions utiles courtes, sans lift, déplacement
  important, blur ni stagger décoratif.
- `sobre` est statique.

`prefers-reduced-motion` prévaut toujours sur le mode d'affichage et supprime
le mouvement, le blur et les transitions animées. Les animations Framer Motion
doivent utiliser `useReducedMotion()` pour respecter cette préférence.

Le `MotionConfig` unique du provider de préférences reste commun : il propage
`prefers-reduced-motion` à tous les descendants Motion et force le mouvement
réduit en mode `sobre`. Un chargement conditionnel qui retirerait puis
réinsérerait ce provider pourrait provoquer un `remount` des formulaires et perdre leur état. Les animations fonctionnelles ponctuelles synchronisées par `requestAnimationFrame` restent limitées aux transitions utiles.

Les reveals automatiques décoratifs sont absents du runtime : ils ne chargent
ni moteur, ni hook, ni chunk différé. Les sections restent visibles sans
attendre une animation. Les observateurs qui déclenchent une actualisation de
données métier à l'approche du viewport restent actifs; ce travail n'est pas
un effet décoratif.

## Autorités

`apps/web/src/styles/motion.css` porte les helpers CSS communs. Les adaptations
de ces helpers aux modes d’affichage sont portées par
`apps/web/src/styles/display-modes.css`.

La navigation centrale desktop conserve un seul flux de données et de menus
dans la présentation canonique `classic`. L'état actif et l'accent d'icône sont
dérivés de la route ; le survol et le focus ne déplacent jamais les voisins.
Le mode `sobre` et `prefers-reduced-motion` neutralisent les transitions de
l'icône. Le contrat de responsive est détaillé dans
[`NAVIGATION_RIBBON.md`](./NAVIGATION_RIBBON.md).

Le composant de chrome global garde l'injection des palettes commune aux modes
séparée du fond vibrant. Celui-ci n'est importé qu'en `exhaustif`, après la
restauration de préférence et au premier temps de repos. Les feedbacks
fonctionnels, tooltips, analytics conditionnelles et consentement gardent leurs
points de montage.

Les célébrations de gamification conservent leurs événements, toasts, durées et
déduplication dans les trois modes. Les sons et confettis décoratifs ne sont
pas joués. L'export de carte d'impact conserve le partage, le téléchargement et
leur feedback fonctionnel sans confettis. Les couches de fond legacy sont
montées uniquement après restauration des préférences en mode `exhaustif`.
Les animations fonctionnelles ponctuelles restent possibles avec
`prefers-reduced-motion` correctement appliqué.

Les animations de `Maps` et la legacy Motion sont conservées seulement
lorsqu'elles expriment un état ou une action; les ornements automatiques ne
sont pas requis pour comprendre les données.
