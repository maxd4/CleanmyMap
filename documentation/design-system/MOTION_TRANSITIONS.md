# Motion & transitions — Contrat canonique

**Statut : `CURRENT`**

Motion sert au feedback, à la compréhension d’un changement d’état ou à une
transition utile. Elle reste proportionnée au contexte et ne devient pas une
animation décorative par défaut.

L’invariant de toute animation progressive est `visible par défaut / fail-open` :
le contenu métier ne dépend jamais du démarrage d’un runtime d’animation pour
être consultable.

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

- `exhaustif` conserve une motion complète mais bornée lorsque le mouvement
  apporte une information utile.
- `minimaliste` utilise une motion courte et sans effets décoratifs : pas de
  lift, de déplacement important, de blur ou de stagger décoratif.
- `sobre` est statique.

`prefers-reduced-motion` prévaut toujours sur le mode d’affichage et supprime
le mouvement, le blur et les transitions animées. Les animations Framer Motion
doivent utiliser `useReducedMotion()` pour respecter cette préférence.

Les reveals GSAP sont une progressive enhancement fail-open : le HTML SSR et
le CSS initial restent visibles, y compris sans JavaScript. `data-gsap-reveal`
ne doit jamais être masqué par un CSS global. Le hook ne prend possession des
éléments qu'après hydratation, utilise un état initial différé
(`immediateRender: false`) et restaure la visibilité si GSAP, ScrollTrigger,
le calcul de layout, `requestAnimationFrame` ou le cycle de vie du composant
échoue. Une absence de cible, un cleanup ou un remount ne doit pas produire
un état final invisible. `prefers-reduced-motion` et le mode `sobre` laissent
le contenu immédiatement visible et désactivent le reveal.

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

Le hook `useGsapReveal` consulte la préférence restaurée avant de charger GSAP
et ScrollTrigger. Il ne révèle qu'en mode `exhaustif` sans mouvement réduit,
et remet les éléments visibles si le chargement, le rafraîchissement du layout
ou l'animation échoue ou est annulé. Le contenu n'est donc pas masqué en
attendant l'import.

Les célébrations de gamification conservent leur toast, leur durée et leur
déduplication dans les trois modes. Le son et le confetti sont optionnels et
réservés à `exhaustif` sans `prefers-reduced-motion`; le module confetti est
chargé à la demande. L'export de carte d'impact conserve le partage et le
téléchargement même quand son effet décoratif est désactivé. Les couches de
fond legacy sont montées uniquement après restauration des préférences en
mode `exhaustif`. Ces règles sont propres à ces owners; elles ne signifient pas
que toute animation métier du produit a été supprimée ou normalisée.
