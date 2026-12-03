# Guide du tri

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/sections/recycling`
- **Famille documentaire** : `05-apprendre`
- **Famille visuelle** : secours ; rattachement documentaire pédagogique, aucun arbitrage visuel
- **Accès runtime** : `public-visible` ; détail privé authentifié
- **Source principale** : `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Comprendre les flux de valorisation et utiliser l'assistant de tri. La section `recycling` est disponible et finalisée dans le registre, avec présentation anonyme visible. Une partie des données de ventilation reste authentifiée.

## Points d'entrée et vues

- CTA « Ouvrir le guide » de Bonnes pratiques, thème `tri`, et « Voir le tri » du thème `compost` (configuration `learn-practice-theme-tabs.data.ts`).
- CTA « Assistant Tri » depuis [Compostage](../sections-compost/sections-compost-README.md).
- URL directe publique ; aucune entrée primaire dans `COMMON_PROFILE_SPACE_PAGES` ni dans les espaces du Sommaire. D'autres liens contextuels restent à inventorier.
- Une vue composée de sections ; aucun onglet URL identifié.

## Contenu et interactions

`apps/web/src/components/sections/rubriques/recycling-section.tsx` rend l'assistant local, les KPI, les détails de ventilation et les cartes de workflow et d'usage des données. L'en-tête « Rechercher une filière » est un élément de présentation, pas un champ de recherche fonctionnel dans ce composant.

Les actions approuvées et la carte sont lues via les clients existants (limites 350 et 300, carte sur 365 jours). La ventilation privée est isolée par identité et effacée au changement de compte. Les valeurs non renseignées, le chargement et l'erreur de lecture sont distincts ; l'assistant public n'est pas conditionné à la réussite de la ventilation privée. Les limites et proxys ne sont pas des mesures exhaustives.

## PLAN

Évaluer la complémentarité avec les [Bonnes pratiques](../learn-bonnes-pratiques/learn-bonnes-pratiques-README.md) avant tout regroupement. Aucun changement de famille visuelle ni redirection décidé.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
