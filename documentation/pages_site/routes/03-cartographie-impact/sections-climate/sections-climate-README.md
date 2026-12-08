# Impact climat et biodiversité

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/sections/climate`
- **Famille documentaire** : `03-cartographie-impact`
- **Famille visuelle** : secours ; rattachement documentaire analytique, aucun arbitrage visuel
- **Accès runtime** : `public-visible`
- **Source principale** : `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Comprendre les indicateurs environnementaux dérivés des actions approuvées et comparer des territoires. La section `climate` est disponible et finalisée, avec présentation anonyme visible.

## Points d'entrée et vues

- Entrées contextuelles `CURRENT` vérifiées dans trois composants : `/learn/comprendre` (`learn-comprendre-sections.tsx`), parcours de vulgarisation (`learn-vulgarisation-path-section.tsx`) et rapports (`reports-page-v2-layout.tsx`). Une éventuelle entrée depuis `/methodologie` n'est pas démontrée par ces sources et reste non établie.
- Deux ensembles dans une même page : Impact Climat & Biodiversité et Benchmark Territorial intégré. Les sélecteurs de période ne sont pas des onglets de route.
- CTA « En savoir plus sur l'impact hydrique » vers `/methodologie#impact-services`.

## Contenu et interactions

`apps/web/src/components/sections/rubriques/climate/climate-section.tsx` lit les actions approuvées (limite 500) et calcule le contexte via `computeClimateContext`. Période locale 30/90/365 jours, 30 par défaut ; méthode, version, limites, indicateurs et recommandations. Les proxies de déchets, mégots, heures citoyennes et couverture géographique ne constituent pas une mesure directe des écosystèmes. Chargement et erreur avec réessai sont présents.

`compare-section.tsx` utilise les actions approuvées (limite 1000), `computeZoneCompare` et un sélecteur 30/90/365 jours distinct, persisté via le stockage de période du dashboard. Il présente notamment les dix premières lignes de la comparaison, avec état de chargement et erreur. Les fenêtres et limites des deux ensembles ne sont pas interchangeables.

## PLAN

Étudier le recouvrement avec [Rapports](../reports/reports-README.md) et les pages pédagogiques sans modifier les modèles scientifiques, les URL ni la famille visuelle.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
