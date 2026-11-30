# Modes d’affichage CleanMyMap — contrat canonique

**Statut : `CURRENT`**

Ce contrat décrit uniquement les modes exposés par le runtime actuel. La source
des valeurs et du parsing est
`apps/web/src/lib/ui/preferences.ts`; les adaptations CSS sont dans
`apps/web/src/styles/display-modes.css` et les consommateurs utilisent
`data-display-mode` ou `useSitePreferences()`.

## Invariants communs

Les modes changent la présentation, jamais les routes, données, permissions,
fonctionnalités, validations, textes métier ou contrats d’accessibilité. Ils ne
créent pas une variante fonctionnelle d’une page et ne doivent pas masquer une
donnée utile uniquement pour obtenir un rendu plus léger.

Le runtime accepte exactement :

```ts
["exhaustif", "minimaliste", "sobre"]
```

Toute autre valeur est ramenée à `exhaustif`, qui est le mode par défaut.

## Matrice runtime

| Mode | Contrat actuel |
| --- | --- |
| `exhaustif` | Présentation complète par défaut ; les enrichissements visuels existants restent bornés par les primitives et les règles Motion. |
| `minimaliste` | Même produit et mêmes composants ; fond et surfaces simplifiés, texture/blur décoratifs et transformations de cartes limités selon les tokens CSS présents. |
| `sobre` | Même produit ; police système dédiée, surfaces unies, pas d’ombre décorative et motion désactivée par les règles CSS présentes. |

Les dimensions, composants, titres `PageHeader`, familles de couleur et
contrastes restent gouvernés par leurs contrats spécialisés. `minimaliste` et
`sobre` ne sont pas des modes « contenu réduit ».

## Motion et accessibilité

`prefers-reduced-motion` prime sur le mode d’affichage et neutralise le
mouvement animé. Les consommateurs Framer Motion doivent utiliser
`useReducedMotion()`. Le contrat détaillé est
[`MOTION_TRANSITIONS.md`](./MOTION_TRANSITIONS.md).

## Ce qui n’est pas implémenté par ce contrat

Ne pas présenter comme runtime :

- une sélection automatique du mode par le système ou par la préférence
  `prefers-reduced-motion` ;
- une suppression générale du contenu, des fonctionnalités ou des composants
  selon le mode ;
- des palettes, polices distantes, animations ou classes locales non présentes
  dans `preferences.ts`, `display-modes.css` ou leurs consommateurs ;
- un mode par page ou par composant indépendant de la préférence globale.

Toute évolution de ces points nécessite une modification runtime explicite et
un contrat mis à jour ; elle n’est pas déduite d’une ancienne charte.

## Écarts observés sur la base du chantier

Le contrat de parité ci-dessus est l'invariant applicable, mais sa consommation
n'est pas intégralement conforme sur la base `155b51fde20ce89eec99de2c23fdd4aa8fc39b43`.
`navigation.ts` filtre encore les destinations et le CTA secondaire selon le
mode ; `role-primary-actions.tsx` peut retirer les actions non prioritaires
en minimaliste. Le registre de profil et l'AuthZ ne doivent pas être modifiés
pour résoudre ces écarts. Le hook GSAP enregistre son plugin dès l'import ;
le host de célébration importe les confettis statiquement et n'utilise pas
encore la préférence globale pour supprimer les effets. L'export de carte d'impact importe également les confettis statiquement, le panneau de gamification propose un raccourci entre deux modes seulement et le fond legacy peut monter des couches décoratives hors de la préférence globale. Ces constats statiques
ne constituent pas une mesure de consommation ni une preuve navigateur.

## Cible produit et écoconception (PLAN / CANDIDATE, non activée)

Les modes sont des préférences d'expérience du même produit, pas des niveaux
d'accès ni trois chartes concurrentes. Le design system et ses primitives
restent l'unique owner de la présentation ; le thème mixed/dark reste orthogonal.

| Dimension | Exhaustif | Minimaliste | Sobre |
| --- | --- | --- | --- |
| Intention | Découvrir, comprendre, s'engager | Utiliser efficacement, se concentrer sur la tâche | Consulter et agir dans une interface calme |
| Hiérarchie | Identité premium, pédagogie et visualisation utiles | Priorités lisibles, surfaces épurées | Typographie, séparateurs et repères essentiels |
| Couleurs et surfaces | Accents de famille et profondeur maîtrisée | Accents fonctionnels, fond uni, ombres rares | Surfaces unies et contraste, couleurs sémantiques conservées |
| Typographie | Identité existante | Identité existante | Police système |
| Images et graphiques | Illustrations utiles et décor proportionné | Illustrations utiles, ornements limités | Illustrations informatives et visualisations statiques, décor évité |
| Motion | Feedback et enrichissement proportionné, jamais requis pour lire | Feedback court, pas de reveal décoratif | Statique, focus et changements d'état visibles |
| Célébrations | Effets optionnels, bornés et respectueux de reduced motion | Feedback utile sans son ni confetti décoratif | Même feedback statique sans son ni confetti décoratif |
| Ressources | Chargement utile et proportionné | Éviter les enrichissements inutiles | Ne pas initialiser ni télécharger les décors évitables |

Les routes, actions et entrées de navigation d'un même profil, données,
libellés métier, unités, sources, légendes, aides nécessaires, formulaires,
états, validations et autorisations restent disponibles dans tous les modes.
Le changement de mode ne réinitialise pas le travail utilisateur. Les modes
conservent la géométrie commune ; l'accessibilité clavier, les contrastes AA,
la visibilité du focus et le reflow s'appliquent aux trois. Reduced motion
prévaut sur les effets quel que soit le mode, sans sélectionner un autre mode.

La sobriété numérique n'est pas assimilée à la suppression CSS de décors :
le chargement de médias et moteurs non essentiels doit être conditionnel à
la préférence résolue, sans masquer le contenu en cas d'échec. Les métriques
de ressources et de rendu doivent être comparées à données et conditions
identiques. Aucune économie énergétique, amélioration cognitive ou réduction
d'empreinte carbone n'est démontrée par cette cible.

Réception et candidats temporaires :
[display-modes-experience](../specs/display-modes-experience/README_CODEX.md).
Les lignes ci-dessus sont une cible autorisée, non une description de runtime
validé. Après réception, actualiser le contrat actuel avec les preuves réelles.
