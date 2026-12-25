---
name: cleanmymap-design-system
description: "Use when designing or changing CleanMyMap interface patterns, page headers, palettes, controls, cards, responsive layouts, or display modes."
category: repository
risk: medium
source: local
tags: "[design, system]"
---

# Composition UI et design system CleanMyMap

## Déclenchement

Activer pour création/refonte de page, maquette, responsive, tokens, cartes, CTA, navigation, PageHeader, motion ou modes d'affichage. Utiliser en complément du skill navigateur pour valider le rendu, et du skill accessibilité pour les contrôles spécialisés.

## Sources

`documentation/design-system/README.md`, `Design-system.md`, `UI_COPY_CONCISION.md`, `BLOC_COLOR_SYSTEM_PREMIUM.md`, `PAGE_HEADER.md`, `SURFACES_CARDS.md`, `ACTIONS_BUTTONS.md`, `LAYOUT_SPACING.md`, `DISPLAY_MODES_CANONICAL.md`, fiche `documentation/pages_site/routes/` de la page concernée et composant réel.

## Méthode

1. Lire la fiche de page `CURRENT` et la famille visuelle, puis isoler le comportement à préserver : parcours, permissions, données, actions, états (vide, chargement, erreur, confirmation), responsive et AuthZ.
2. Appliquer le contrat [`UI_COPY_CONCISION.md`](../../../documentation/design-system/UI_COPY_CONCISION.md) à tout texte de la page dans le périmètre touché. Une maquette fournie est **référence visuelle** de composition, proportion, densité et hiérarchie, non source de vérité fonctionnelle. Ne pas supprimer une information utile, une aide contextuelle ou un avertissement pour réduire la densité UI, ni uniformiser artificiellement des interfaces aux besoins différents.
3. Réutiliser `PageHeader`, les primitives `CmmCard`, `CmmButton`, et les tokens existants. Le H1 ne se redéfinit pas localement ; hiérarchie de boutons par importance et non couleur du bloc.
4. Respecter le design system, les familles de couleurs, contraste réel, dimensions responsive et trois modes `exhaustif`, `minimaliste`, `sobre` sans masquer les fonctionnalités ni données essentielles.
5. Préserver chargement/vide/erreur/refus/succès/confirmations, interaction clavier et existante, tailles mobiles, accessibilité et reduced-motion selon le périmètre.
6. Garder UI et état découplés de la logique métier, sans extraction artificielle de JSX.

## Validation

Vérifier le rendu navigateur ou mobile des changements visuels significatifs aux largeurs représentatives et aux états nécessaires ; rapporter les écarts de structure et de comportement. Aucun mockup ne prouve qu'une API ou autorisation fonctionne.
