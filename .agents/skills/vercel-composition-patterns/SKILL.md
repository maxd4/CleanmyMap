---
name: vercel-composition-patterns
description: "Use when refactoring React 19 components with boolean prop sprawl, designing compound components, lifting provider state, or simplifying reusable UI component APIs."
category: external-reference
risk: low
source: https://github.com/vercel-labs/agent-skills
tags: "[react, composition, refactoring, components, ui]"
---

# React 19 Composition Patterns

> Provenance : adapté de `https://github.com/vercel-labs/agent-skills` (`composition-patterns`) pour CleanMyMap (`react 19.2.3`, `next 16.4.6`).

## Priorité des règles

1. **Architecture de composants (HIGH)** :
   - `architecture-avoid-boolean-props` : éviter d'empiler des props booléennes (`isCompact`, `hasFooter`, `showIcon`, `isAlt`) pour bifurquer un composant ; composer avec `children` et sous-composants.
   - `architecture-compound-components` : structurer les composants complexes via des sous-composants partageant un contexte dédié.
2. **Gestion d'état (MEDIUM)** :
   - `state-decouple-implementation` : seul le provider connaît le mécanisme d'état interne.
   - `state-context-interface` : définir une interface explicite `{ state, actions, meta }` pour faciliter les tests et l'injection.
   - `state-lift-state` : remonter l'état dans le provider lorsqu'il est partagé entre frères.
3. **Patrons d'implémentation (MEDIUM)** :
   - `patterns-explicit-variants` : créer des variantes nommées explicites plutôt que des modes booléens imbriqués.
   - `patterns-children-over-render-props` : préférer `children` aux props `renderX`.
4. **APIs React 19 (MEDIUM)** :
   - `react19-no-forwardref` : ne plus introduire `forwardRef` (`ref` est une prop normale) ; préférer `use()` à `useContext()`.

## Garde-fou CleanMyMap

Ne jamais créer de wrapper cosmétique de 1–3 lignes ni découper un composant uniquement pour réduire artificiellement un score de longueur/complexité (`cleanmymap-quality-audits`). Réutiliser en priorité les briques de `apps/web/src/components/ui/` (`cleanmymap-design-system`).
