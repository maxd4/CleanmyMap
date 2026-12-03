# Compostage

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/sections/compost`
- **Famille documentaire** : `05-apprendre`
- **Famille visuelle** : secours ; rattachement documentaire pédagogique, aucun arbitrage visuel
- **Accès runtime** : `public-visible`
- **Source principale** : `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Guide public pour apprendre à composter, consulter des points sélectionnés et trouver les ressources territoriales. La section `compost` est disponible et finalisée dans le registre.

## Points d'entrée et vues

- CTA « Ouvrir le guide » de Bonnes pratiques, thème `compost` (configuration `learn-practice-theme-tabs.data.ts`). URL directe publique ; aucune entrée primaire dans `COMMON_PROFILE_SPACE_PAGES` ni dans les espaces du Sommaire. D'autres liens contextuels restent à inventorier.
- Une vue composée de sections, sans onglet URL identifié.
- CTA « Assistant Tri » vers [Guide du tri](../sections-recycling/sections-recycling-README.md) et « Signaler un bac plein » vers `/signalement` (sans présumer d'un formulaire spécialisé).

## Contenu et interactions

`apps/web/src/components/sections/rubriques/compost/compost-section.tsx` rend trois réflexes, une carte chargée à proximité du viewport, une sélection locale, un protocole en quatre étapes, les règles du composteur et des liens par territoire. La carte et les contenus proviennent de `apps/web/src/lib/learning/compost-guide-data.ts` ; il ne s'agit pas d'une promesse d'exhaustivité ou de disponibilité en temps réel.

Le chargement différé de la carte est un état distinct. Pour une capture intégrale, faire défiler jusqu'à la carte et attendre son rendu avant la capture. L'interaction ne crée pas de point de compostage.

## PLAN

Évaluer les recouvrements pédagogiques avec Bonnes pratiques, sans supprimer cette route ni ses liens avant arbitrage.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
