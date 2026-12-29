# Frontend / Backend Boundaries

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph Frontend
    PAGE[Pages]
    UI[Components]
    HOOKS[Hooks client]
  end

  subgraph Backend
    API[API Routes]
    AUTH[AuthN/AuthZ]
  end

  subgraph Domain
    ACTIONS[Actions]
    COMMUNITY[Community]
    IMPACT[Impact]
    GAME[Gamification]
  end

  subgraph Data
    SB[(Supabase)]
    EXT[Services externes]
  end

  PAGE --> UI
  UI --> HOOKS
  HOOKS --> API
  API --> AUTH
  API --> ACTIONS
  API --> COMMUNITY
  API --> IMPACT
  API --> GAME
  ACTIONS --> SB
  COMMUNITY --> SB
  IMPACT --> SB
  GAME --> SB
  API --> EXT
```

## Frontend

Chemins :

```txt
apps/web/src/app/
apps/web/src/components/
```

Responsabilités :

- rendu ;
- interaction ;
- états visuels ;
- accessibilité ;
- appels vers API ou hooks existants.

Le frontend ne doit pas :

- recevoir `service_role` ;
- décider seul d'une autorisation sensible ;
- contenir un secret ;
- accéder directement à une ressource privilégiée.

## API

Chemin :

```txt
apps/web/src/app/api/
```

Responsabilités :

- authentification si requise ;
- autorisation ;
- validation d'entrée ;
- appel domaine ;
- réponse normalisée ;
- gestion des erreurs.

Le proxy ne remplace pas les contrôles du handler.

## Domaine

Chemin principal :

```txt
apps/web/src/lib/
```

Contrats structurants :

```txt
actions/data-contract.ts
actions/unified-source.ts
actions/types.ts
domain-language.ts
```

Règles :

- ne pas dupliquer une règle métier dans plusieurs routes ;
- centraliser les capacités partagées ;
- maintenir les tests de contrat.

## Supabase

Les clients doivent être choisis selon le contexte :

- browser/anon lorsque RLS doit s'appliquer ;
- serveur lorsque le flux le nécessite ;
- service role uniquement côté serveur et seulement lorsqu'elle est justifiée.

## Server Components et Client Components

Préférer le serveur pour :

- secrets ;
- authz ;
- accès privilégié ;
- calcul métier stable ;
- réduction du bundle.

Utiliser le client pour :

- interactions navigateur ;
- état local ;
- APIs navigateur ;
- données réactives selon le pattern existant.

Ne pas ajouter `"use client"` à une arborescence entière pour faciliter un import.

## Leaflet

Les composants Leaflet sont chargés dynamiquement avec SSR désactivé.

```tsx
dynamic(() => import("./map"), { ssr: false })
```

Ne pas accéder à `window` pendant le SSR.

## Contrats à protéger par tests

- statuts actions ;
- géométrie ;
- navigation ↔ registre ;
- routes protégées ;
- API boundaries ;
- permissions ;
- RLS ;
- exports ;
- gamification ;
- quotas Vercel.

## Application compagnon

L'app mobile n'est pas un frontend de confiance privilégié.

Elle ne doit jamais embarquer `service_role`.

L'identité et l'ownership doivent rester vérifiables côté données ou serveur.

## Validation

Toute évolution de contrat backend doit avoir :

- test de régression ;
- validation API ;
- validation UI si la surface change ;
- documentation si la décision est durable.

## Bundle et hydratation (contrat de placement)

- Garder pages, layouts et compositions déclaratives côté serveur ; isoler le plus petit sous-arbre interactif qui exige le navigateur.
- Pour un effet léger (tracking, stockage local, préférence), préférer un îlot client plutôt que convertir toute une page. Réutiliser la locale existante.
- Ne différer un widget lourd (Leaflet, quiz, visualisation ou éditeur) que si le bénéfice est mesuré et que le contrat de chargement, focus, erreurs et accessibilité reste préservé.
- Utiliser `next/dynamic` et `ssr: false` dans une frontière client compatible avec Next.js ; ne pas ajouter `"use client"` à un parent pour contourner un import.
- Les props Server → Client doivent être sérialisables, minimales et sans secret, SDK privilégié ni capacité d'autorisation implicite.
- Éviter fetchs redondants, hydratation massive et données déjà disponibles dans la composition serveur.
- Ne pas importer Leaflet ou une dépendance UI lourde dans un shell global.
- Une extraction de fichier n'est pas une preuve de réduction de bundle : mesurer le build ou le diagnostic initialement motivant, puis vérifier typecheck, lint et tests de régression du périmètre.

Source de performance et de coûts : [`../operations/platform-cost-governance.md`](../operations/platform-cost-governance.md). Le présent document porte la frontière d'architecture, non une mesure de bundle persistée.

## Contenu Web éditorial (`PLAN`)

MDX est réservé à une expérimentation future de contenu éditorial ou
pédagogique local, fiable et versionné dans Git. Aucun MDX fourni librement par
un utilisateur ne doit être compilé ou rendu. Les guides Next.js livrés dans
`node_modules/next/dist/docs/` restent dans leur format Markdown natif.

MDX est compilé en JavaScript/React : il n'apporte par lui-même aucun gain de
performance, de SEO ou de capacité par rapport à TSX. Sa valeur éventuelle est
la maintenabilité éditoriale et la séparation entre rédaction et
implémentation. Une expérimentation doit réutiliser le design system, les
composants, l'i18n, les données et les calculateurs TypeScript existants, sans
dupliquer leurs responsabilités. Les Server Components restent le défaut ;
les interactions navigateur sont isolées dans les plus petits composants
clients nécessaires.

Next.js `16.5.3` est la version déclarée par `apps/web/package.json`; ni
`@next/mdx` ni sa configuration ne sont présents dans `apps/web/next.config.ts`.
Le branchement d'un compilateur ou d'une dépendance MDX reste `PLAN` et exige
une décision et une validation dédiées. Cette section ne décrit pas une
capacité runtime actuelle. Elle n'introduit ni CMS ni base documentaire
concurrente.
