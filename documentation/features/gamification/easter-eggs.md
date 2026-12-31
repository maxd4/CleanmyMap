# Contenu interactif optionnel lié à la gamification

> **Statut documentaire : `FONDATIONS_IMPLÉMENTÉES_NON_CÂBLÉES`.** Les fondations techniques sont présentes dans le dépôt. La collection n’est pas montée dans un parcours produit ni exposée par une route publique ou la navigation.

> **Version publique minimale.** Ce fichier documente uniquement les invariants techniques, de sécurité, de gouvernance des coûts et de confidentialité. La conception produit détaillée et l’ensemble des contenus restent exclusivement dans la documentation privée locale, bloquée hors de Git.

## État des fondations

- Le dépôt contient des déclencheurs progressifs génériques, un registre de quotas et un validateur strict de fixtures fictives.
- Les schémas, le store et les RPC définissent l’introduction, la réclamation idempotente des clés de niveau et la validation finale côté serveur. Les routes correspondantes exigent une session authentifiée et appliquent une validation stricte, un rate limit et des réponses privées sans cache.
- Le client HTTP, le hook de collection et les composants d’espace de quête sont disponibles en FR/EN avec les modes `exhaustif`, `minimaliste` et `sobre`. Ils ne sont montés dans aucune route produit.
- La migration SQL a été publiée dans Git, mais elle n’a pas été exécutée dans un environnement local ni distant pendant cette intervention. Sa publication ne prouve pas l’état d’une base.
- Le montage dans un parcours produit, avec son déclencheur et son emplacement validés, reste une étape ultérieure.

## 1. Principes d’architecture et de contrat gamification

- **Périmètre** : module facultatif réservé aux comptes authentifiés ; aucun impact sur les visiteurs non connectés.
- **Séparation des projections** :
  - les éléments de ce module constituent une **collection séparée**, **hors `badgeTotal`** et **hors `/sections/leaderboard`** afin de ne jamais fausser les classements d’engagement terrain ;
  - l’**XP** reste strictement **non dépensable** conformément au contrat CURRENT ; toute ressource éventuelle propre au module reste distincte, non achetable et sans lien avec un don ou un avantage de classement ;
  - l’intégration s’appuie sur les propriétaires existants de la gamification (`server-only` / `service_role`), sans moteur parallèle ni seconde source d’AuthZ.
- **Confidentialité des réponses** : `/api/gamification/me` et les routes associées ne doivent jamais exposer d’éléments privés non débloqués. Les contenus débloqués sont restitués uniquement à la demande, pour le compte propriétaire authentifié.
- **Accessibilité et design system** : cohérence avec [GAMIFICATION_BADGES_VISUAL_DIRECTION.md](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md), compatibilité avec les modes `exhaustif`, `minimaliste` et `sobre`, respect de `prefers-reduced-motion`, navigation clavier complète et prise en charge FR/EN.

## 2. Sécurité et anti-fuite

- **Données sensibles hors dépôt et hors client** : définitions, textes, conditions et vérificateurs (empreintes/HMAC salés) résident exclusivement côté serveur (tables `server-only` sans accès direct `anon`/`authenticated` et/ou configuration serveur).
- **Contrôles serveur** : chaque endpoint concerné exige une session authentifiée, une validation stricte des entrées, l’idempotence des mutations (transactions atomiques) et un rate-limit adapté.
- **Tests sans spoiler** : les tests unitaires et d’intégration utilisent exclusivement des fixtures fictives.
- **Surfaces réservées** : toute page privée liée au module applique `ACCESS=PRIVATE`, `SEARCH=NOINDEX`, `CANONICAL=NONE`, `Cache-Control: private, no-store` et reste hors navigation publique, hors sitemap et hors `robots.txt`.

## 3. Gouvernance des coûts (Supabase et Vercel)

Conformément à la [gouvernance des coûts plateforme](../../operations/platform-cost-governance.md), chaque mécanique implémentée doit faire l’objet d’une **fiche de suivi de consommation** précisant :

- **Supabase** : lectures, écritures, stockage, RPC, éventuels triggers / Realtime / tâches planifiées ;
- **Vercel** : invocations serverless, poids ajouté au bundle client, bande passante et cache ;
- **Niveau estimé et compromis** : `léger`, `modéré` ou `gourmand exceptionnel` (autorisé si justifié, borné et validé explicitement), afin de préserver la liberté créative tout en gardant une vision globale maîtrisée.

## 4. Protection de la documentation privée

La spécification détaillée, l’inventaire et les contenus de conception résident dans `documentation/features/gamification/easter-eggs-private/` :

- **Ignoré par Git** dans `.gitignore` ;
- **Bloqué en `BLOCKING/critical`** par `scripts/checks/secret-audit.mjs` sur tous les scopes (`staged` / `pre-commit`, `candidate` / `pre-push`, `ref` / CI et `worktree` si suivi), quelle que soit l’extension du fichier, même en cas de `git add -f`, et sans contournement par allowlist.

## Références

- [Index des contrats gamification](./README.md)
- [Moteur de gamification](./GAMIFICATION_ENGINE.md)
- [Spécification canonique](../../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md)
- [Gouvernance des coûts plateforme](../../operations/platform-cost-governance.md)
