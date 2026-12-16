# Programme historique : Convergence UI/UX (12 macro-lots)

> **Statut : `HISTORY` — programme clôturé.** Les 12 macro-lots de ce programme sont clos dans la [section C de `MATRICE_ASTUCES_UI_UX_CLEANMYMAP.md`](../design-system/MATRICE_ASTUCES_UI_UX_CLEANMYMAP.md#c-rapprochement-final-des-48-ids). Ne réouvrir aucun de ces lots sans défaut démontré sur `main`.
>
> **Base fonctionnelle d'origine :** `MATRICE_ASTUCES_UI_UX_CLEANMYMAP.md` V2 (48 techniques) ; point de départ initial `95981f8735048bccd8650df93c3e8e1567c96533` (27 octobre 2026). Les contrats `CURRENT` vivent dans [`documentation/design-system/`](../design-system/README.md) et les fiches [`documentation/pages_site/routes/`](../pages_site/INDEX.md).

## Répartition historique des 12 macro-lots

| Macro-lot | IDs rattachés | Résultat visé |
|---:|---|---|
| 01 | 1, 21, 22, 23, 38 | Socle cohérent de chargement, attente, erreurs et annonces |
| 02 | 3, 4, 11, 13, 20, 24, 25, 26, 27, 28, 29, 34, 39 | Ruban canonique fiable, sans seconde navigation |
| 03 | 6, 32, 33 | Fraîcheur et concurrence cohérentes, sans fuite inter-compte |
| 04 | 37, 47 | Pagination réellement complète et sélection synchronisée |
| 05 | 19 | Replays sûrs et conflits explicites aux frontières de persistance |
| 06 | 5, 40, 41, 42, 48 | Aides, erreurs, étapes et annulations locales fiables |
| 07 | 2 | Optimisme limité aux opérations réconciliables |
| 08 | 15, 43, 44, 46 | UI d'accès et décisions conformes aux contrats de sécurité |
| 09 | 7, 30, 31 | Rendu rapide, ciblé et visible par défaut |
| 10 | 8, 9, 16, 17, 18, 35, 36 | Chargement médias et confort visuel sans animations gratuites |
| 11 | 10, 12, 14, 45 | Parcours mobile exploitable au tactile, hors-ligne et zone sûre |
| 12 | 1 à 48 | Clôture croisée et rapprochement final dans la matrice |

## Principes conservés

1. **Un owner par comportement** : réutiliser les primitives (`CmmSkeleton`, `CmmToast`, `CmmFeedback`, `SystemState`, `CmmButton`, `CmmField`, `CmmDialog`, `CmmDropdown`, `CmmPopover`, `SiteTooltips`) sans source de vérité concurrente.
2. **Périmètre garanti** : aucune modification silencieuse d'AuthN/AuthZ, RLS, ownership, données personnelles, formule métier, score scientifique, routes publiques, consentement ou sémantique SEO pour une amélioration visuelle.
3. **Statut final des 48 IDs** : consulter exclusivement la [section C de la matrice UI/UX](../design-system/MATRICE_ASTUCES_UI_UX_CLEANMYMAP.md#c-rapprochement-final-des-48-ids) (`IMPLEMENTED_AND_TESTED`, `EXISTING_VERIFIED`, `NOT_APPLICABLE`, `PARTIEL`).
