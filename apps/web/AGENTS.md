<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Next.js local docs index

IMPORTANT: Prefer retrieval-led reasoning over pre-training-led reasoning for any Next.js tasks.

The generated rules above remain authoritative; do not copy installed docs here. The resolved package is Next.js 16.5.3. All paths below are relative to repository-root `node_modules/next/dist/docs/`; from this file under `apps/web/`, that directory is `../../node_modules/next/dist/docs/`. The check resolves from its own script path, independent of the caller's current directory. After a Next upgrade, run `node --test apps/web/scripts/check-next-doc-index.test.mjs` to verify every target.

- App Router and boundaries: `app/index.md`, `app/getting-started/project-structure.md`, `app/getting-started/server-and-client-components.md`.
- Data, caching and routing: `app/getting-started/fetching-data.md`, `app/getting-started/caching.md`, `app/getting-started/revalidating.md`, `app/getting-started/proxy.md`.
- Rendering and delivery: `app/getting-started/images.md`, `app/getting-started/metadata-and-og-images.md`, `app/guides/building.md`, `app/guides/package-bundling.md`.
- Security and validation: `app/guides/data-security.md`, `app/guides/content-security-policy.md`, `app/guides/testing/index.md`, `app/guides/testing/vitest.md`.
- Agents, upgrades and architecture: `app/guides/ai-agents/index.md`, `app/api-reference/config/next-config-js/agentRules.md`, `app/guides/upgrading/index.md`, `app/guides/upgrading/version-16.md`, `architecture/index.md`.

---

# Gouvernance locale — `apps/web`

Les évolutions significatives respectent le [contrat de défaillance bornée](../../documentation/operations/platform-cost-governance.md#défaillance-bornée-et-maîtrise-des-ressources), notamment pour les appels serveur, calculs et tâches automatiques.

Ce fichier hérite de la gouvernance racine. Il ajoute uniquement les règles
propres à l'application web ; les règles spécialisées des API, de Supabase et
des scripts sont définies dans les `AGENTS.md` de ces sous-arbres.

## Stack web

- Next.js avec App Router, React et TypeScript selon le manifeste du workspace ;
- les versions déclarées et la divergence entre surfaces sont décrites dans
  `apps/web/package.json` et la matrice canonique
  `documentation/development/runtime-version-matrix.md`.

Les versions exactes ne doivent pas être recopiées ici : le manifeste et la
matrice sont les sources de vérité du lot concerné.

## Découverte et frontière de travail

Pour une tâche web, commencer par `apps/web/`, ce fichier, le README du
workspace et la documentation canonique directement concernée. Consulter le
reste du dépôt — notamment `apps/mobile` — seulement lorsqu'une dépendance, un
contrat partagé, un consommateur, un test ou un impact transversal est
effectivement identifié. Les écritures suivent cette frontière ; elles peuvent
atteindre un owner externe nécessaire, par exemple Supabase ou un contrat
partagé, mais ne doivent pas créer une copie concurrente du comportement.

Les métriques et audits Web utilisent le scope canonique `web` :
`node scripts/checks/check-complexity-policy.mjs --scope=web`,
`node scripts/checks/check-maintainability.mjs --scope=web`,
`node scripts/checks/check-type-safety.mjs --scope=web`,
`node scripts/checks/check-top-heavy-files.mjs --scope=web --enforce` et
`npm run audit:quality -- all --scope=web`. Un contrôle `all` reste le verdict
monorepo ; scripts, E2E, documentation, vendor, workflows et contrats
partagés restent transversaux. Une modification limitée au Web doit privilégier
les validations Web, sans omettre un contrat ou une dépendance partagée
identifiée.

Concevoir dès l’écriture des fonctions courtes, cohésives et strictement typées, avec marge sous les cibles de la [règle qualité canonique](../../documentation/development/quality-fix-rigor.md).

## Identité et domaine web

- Clerk reste le fournisseur d'identité principal du web ;
- préserver la distinction entre `Role`, `SessionRole` et `Parcours` ;
- modifier avec prudence les contrats d'identité et de profil dans :

  ```txt
  apps/web/src/lib/domain-language.ts
  apps/web/src/lib/profiles.ts
  apps/web/src/lib/authz.ts
  apps/web/src/lib/auth/
  apps/web/src/proxy.ts
  ```

## Propriété des règles métier web

Avant d'ajouter une formule, un seuil, un score, un classement, un badge, une
catégorie ou un statut web, rechercher son équivalent et son owner dans le
code, les tests et la documentation. Une valeur numérique non triviale doit
indiquer son unité et sa signification, appartenir à une policy ou un contrat
nommé lorsqu'elle gouverne plusieurs branches, et avoir une origine ou une
justification identifiable. Une suite de nombres littéraux dans une fonction
ne constitue pas un contrat suffisant.

Un concept métier possède une identité stable indépendante de son libellé.
Avant d'introduire un libellé utilisateur ou un synonyme de statut, niveau,
badge, rôle, état ou catégorie : rechercher le vocabulaire existant, vérifier
son owner et son état `CURRENT`, `COMPATIBILITY` ou `LEGACY`. Les modules
métier retournent de préférence l'identifiant ou l'état stable ; les libellés,
traductions et variantes typographiques sont résolus par le catalogue ou la
couche de présentation appropriée.

Les tests web protègent un invariant identifiable, pas la structure courante
de l'implémentation. Pour une règle à seuil, couvrir lorsque pertinent la
valeur juste sous le seuil, le seuil exact, juste au-dessus, l'absence ou la
valeur nulle, ainsi que l'interaction avec le niveau supérieur. Rechercher un
élément par son identifiant, sa clé ou son prédicat métier ; l'index n'est un
contrat que lorsque l'ordre l'est. Les niveaux de preuve et la qualité des
assertions sont détaillés dans `documentation/development/TESTING.md`.

Lors d'une correction structurelle ou d'un refactoring web, préserver résultats
métier, unités, arrondis, valeurs limites, versions scientifiques, distinctions
`null`/`undefined`/zéro/absent/erreur, états intermédiaires/annulations
asynchrones et compatibilité ; poser des tests de caractérisation proportionnés
avant un refactoring à risque insuffisamment couvert, sans imposer de validation
exhaustive systématique. Pour les interfaces web, ne pas supprimer fonctionnalité,
information utile, aide contextuelle ou avertissement pour réduire la densité
UI, ni uniformiser artificiellement des interfaces aux besoins distincts ;
préserver parcours, permissions, états (vide, chargement, erreur, confirmation),
design system, accessibilité, dimensions responsive et interactions, distinguer
heuristique de densité et défaut UX démontré, et vérifier le rendu navigateur
des changements visuels significatifs.

## Auth locale et validations navigateur

Avant toute validation navigateur, classifier la surface et annoncer le
protocole choisi :

- `PUBLIC` : aucune AuthN ; utiliser le navigateur intégré ou Playwright public
  selon le besoin, sans bypass.
- `PROTECTED_SERVER_ONLY` : AuthN/AuthZ uniquement côté serveur ; utiliser le
  lanceur local canonique avec `CMM_DEV_AUTH_BYPASS=1` et le rôle minimal.
  Le port 3000 est préféré mais le lanceur peut basculer ; utiliser l'URL
  réellement annoncée, jamais une URL supposée.
- `PROTECTED_CLERK_CLIENT` : la surface consomme `useUser`, `useAuth`, les UI
  Clerk, `SignedIn`/`SignedOut` ou exige une session navigateur réelle. Le
  bypass serveur est insuffisant : utiliser le harness Playwright Clerk
  Development, `localhost:3000` strict, `CMM_DISABLE_DEV_AUTH_BYPASS=1` et
  l'état de session produit par le global setup. `/onboarding` est un exemple
  explicite.
- `PROD_SMOKE` : utiliser uniquement une vraie session Clerk Production selon
  le playbook, sans bypass local.
- `E2E_MUTABLE_SUPABASE` : lane CI éphémère dédiée uniquement ; jamais Docker
  ou Supabase local sur le poste.

Le harness Clerk utilise `E2E_CLERK_USER_EMAIL` comme source unique du compte
réel. Sans cette variable, le cycle est `TEMPORARY` et seul l'utilisateur de
test créé par le run, avec son marqueur distant vérifié, peut être supprimé.
Avec cette variable, le cycle est `PERSISTENT_DEVELOPMENT` : le compte est
réutilisé ou provisionné une fois avec des credentials `*_test`, puis jamais
supprimé automatiquement. Ne jamais attribuer implicitement un rôle privilégié
et ne jamais mettre mot de passe, code, cookie, token ou `storageState` dans
les logs, les commits ou les artefacts publics. Une session humaine
préautorisée reste un repli manuel sans copie de secret ni contournement de
l'AuthZ ; un scénario admin exige un compte déjà autorisé et n'entraîne aucune
élévation implicite.

Annoncer avant le test :

```text
AUTH_SURFACE: PUBLIC | PROTECTED_SERVER_ONLY | PROTECTED_CLERK_CLIENT
BROWSER_HARNESS: INTEGRATED_BROWSER | PLAYWRIGHT_CLERK
AUTH_MODE: NONE | DEV_BYPASS | CLERK_DEVELOPMENT
HOST_URL: URL réellement utilisée
ROLE: rôle réel/simulé
PERSISTENCE: NONE | REMOTE_READONLY | CI_EPHEMERAL
```

Les rôles de bypass acceptés sont exactement `benevole`, `coordinateur`,
`scientifique`, `entreprise`, `elu`, `admin` et `max`. Choisir le rôle minimal
correspondant au scénario ; `max` n'est jamais le choix par défaut.

Ne jamais injecter de clés Clerk Production dans `localhost`. Le bypass ne
modifie ni les permissions métier ni les contrôles centraux d'AuthN/AuthZ. Si
le serveur échoue avec `Invalid local Clerk configuration`, classifier
`CLERK_BOOT_CONFIG` séparément d'une session manquante et utiliser une
configuration Clerk Development cohérente.

Dans le rapport, classifier tout blocage parmi `AUTH_SESSION`,
`CLERK_BOOT_CONFIG`, `AUTHZ_ROLE`, `BROWSER_PERMISSION` et
`HOST_ENVIRONMENT`.

## Frontières Server/Client

- préserver la séparation entre Server Components, Client Components, Server
  Actions et services existants ;
- garder les Client Components minimaux et ne pas déplacer de logique sensible
  vers le client ;
- ne pas ajouter `"use client"` sans nécessité vérifiée ;
- préserver les contrats, composants et consommateurs existants avant toute
  modification de structure.

## Ouverture des liens et documents

- La politique canonique est portée par `CmmButton` pour les liens d'action :
  les URL HTTP(S) externes et ressources documentaires consultables (PDF,
  images et documents Markdown compris) s'ouvrent dans un nouvel onglet avec
  `rel="noopener noreferrer"` et une indication accessible localisée FR/EN ;
  les routes
  internes ordinaires, fragments, parcours de redirection et
  d'authentification restent dans l'onglet courant. `/docs/` et
  `/documentation/` sont des ressources documentaires et s'ouvrent dans un
  nouvel onglet.
- Les liens HTML et `next/link` directs qui pointent explicitement vers une URL
  externe ou un document consultable suivent la même règle. Indiquer
  l'ouverture dans un nouvel onglet dans le libellé visible ou accessible.
  Appliquer `target="_blank"` et `rel="noopener noreferrer"` ensemble.
- Les téléchargements utilisent l'attribut `download` ou l'ouverture
  programmée d'un téléchargement et ne naviguent pas vers le fichier. Les URL
  signées Supabase Storage restent intactes et ne sont ni reconstruites ni
  privées de leurs paramètres.
- `mailto:` et `tel:` restent des liens natifs du gestionnaire utilisateur.
  Les ouvertures programmatiques de consultation utilisent une fenêtre
  distincte et ne remplacent pas la page active. Ne pas intercepter
  globalement les clics ni définir de `base target`.
- Exécuter `npm run check:link-opening-policy -w apps/web` pour contrôler les
  liens HTML et Next `Link` statiques externes/documentaires ; les liens
  dynamiques doivent passer par `CmmButton` ou déclarer explicitement la
  politique et leur intention de consultation/téléchargement.
- `CmmButton` et `check-link-opening-policy.mjs` partagent le même classifieur
  d'URL : il couvre notamment les liens externes protocol-relative (`//...`),
  les documents `.md`/`.markdown`, les routes documentaires et les schémas
  `mailto:`/`tel:`. `asChild` conserve les tokens `rel` existants et sécurise
  tout `target="_blank"` explicite.

## Modularité préventive web

Avant d'écrire une fonctionnalité substantielle ou d'ajouter une responsabilité
à un fichier web, décider explicitement `EXTEND_EXISTING`, `CREATE_MODULE` ou
`RESTRUCTURE_FIRST` après avoir vérifié la taille et la croissance attendue du
fichier, ses responsabilités existantes, ainsi que les invariants, effets,
consommateurs, état, lifecycle et tests propres à la nouvelle responsabilité.
Une responsabilité autonome rejoint directement son owner définitif ; elle ne
doit pas être ajoutée au composant, hook ou point d'entrée historique par seule
commodité.

- avant l'implémentation d'une fonctionnalité substantielle, identifier sa
  responsabilité, son owner canonique, les responsabilités déjà présentes,
  les consommateurs et les frontières d'effets ; décider explicitement entre
  extension cohésive et module autonome ;
- un composant ou une fonctionnalité web qui combine des dérivations métier
  significatives, de l'état ou des effets et un rendu JSX substantiel doit
  être structuré dès le départ par responsabilités ;
- lorsque ces frontières existent réellement :
  - logique pure et dérivations : module `*.model.ts` ou domaine existant ;
  - état, APIs navigateur, lifecycle et effets : hook, controller ou service
    approprié ;
  - rendu : composant ou vue ;
  - accès réseau ou persistence : couche existante appropriée ;
- ne pas imposer ces suffixes si une autre structure canonique du domaine est
  meilleure ;
- les APIs navigateur (`window`, `navigator`, `localStorage`, media queries,
  downloads, clipboard, etc.) ne doivent pas contaminer inutilement la
  logique pure ;
- garder `"use client"` au plus près de la frontière réellement interactive ;
- si une nouvelle page ou section comporte plusieurs panneaux autonomes ayant
  des données, états ou évolutions indépendantes, les composer depuis un shell
  plutôt que tout écrire dans le même composant ;
- une façade publique légère est préférable lorsque plusieurs modules internes
  composent une même fonctionnalité ;
- ne pas déplacer du JSX dans des composants artificiels qui n'ont aucune
  autonomie sémantique.
- si plusieurs responsabilités autonomes sont identifiées, décider les
  frontières model, hook/controller, service et vue avant d'écrire le point
  d'entrée ; ne pas écrire d'abord un composant monolithique en prévoyant un
  chantier de découpage ultérieur ;
- si aucune frontière naturelle n'est démontrée, conserver l'extension dans
  l'owner existant ; chaque fichier runtime instrumentable modifié doit respecter
  la boucle obligatoire de tests et les objectifs de réception définis dans
  `AGENTS.md` et `documentation/development/testing-quality-coverage.md`.
  `COVERAGE_ENFORCEMENT_SUSPENDED` reste à `true` et ne bloque pas la
  publication Git, mais la clôture `TERMINE` / `réceptionné` exige l'atteinte
  des objectifs par fichier et des preuves comportementales (sinon `PARTIEL`) ;
  aucun seuil n'est réduit.

La modularisation utile fait partie de l'implémentation de la fonctionnalité ;
elle n'est pas un chantier facultatif à reporter après livraison lorsque les
frontières sont déjà prévisibles.

Après l'implémentation, relire les tailles avant/après, les responsabilités
nouvelles, les fonctions et composants touchés, les imports et consommateurs,
ainsi que la séparation Server/Client. Vérifier qu'aucune responsabilité
autonome n'a été oubliée et qu'aucun monolithe n'a seulement été déplacé dans
un hook, controller, helper ou sous-composant.

Lorsqu'un lot a explicitement pour objectif de modulariser un fichier
top-heavy, la modularisation n'est terminée que si le fichier atteint au plus
80 % du seuil REVIEW en lignes et en octets (actuellement 400 lignes et
32 KiB). Une exception est permise seulement si poursuivre le split créerait
des modules artificiels sans responsabilité autonome ; elle doit être
explicitement justifiée dans le rapport. Les modules extraits doivent respecter
les targets de complexité et de longueur applicables au code nouveau.

## UI web

- appliquer le [contrat canonique de concision des textes visibles Web et
  Mobile](../../documentation/design-system/UI_COPY_CONCISION.md) ;
- appliquer l'invariant global de textes publics en français à l'UI web ;
- charger Leaflet avec `next/dynamic` et `{ ssr: false }` lorsque la surface
  l'utilise ; ne pas accéder aux APIs navigateur pendant le SSR ;
- ne pas modifier la homepage, le header global ou le footer global sans
  demande explicite :

  ```txt
  apps/web/src/app/page.tsx
  apps/web/src/components/accueil/
  ```

- pour les scores, conserver le stockage interne `0–100`, mais présenter les
  valeurs en pourcentage (`63 %`, `63,5 %`) sans multiplier ni diviser ;
  utiliser `apps/web/src/lib/formatters/score.ts` et maintenir son garde
  anti-régression ;
- avant toute modification UI, lire `documentation/design-system/README.md`,
  `documentation/design-system/BLOC_COLOR_SYSTEM_PREMIUM.md`,
  `documentation/pages_site/INDEX.md` et la fiche canonique de la page ;
- réutiliser les composants canoniques comme `CmmCard`, `CmmButton` et
  `PageHeader` ;
- respecter la famille de page et les palettes documentées, éviter les retours
  à la ligne décoratifs, et traiter les états de chargement, vide, erreur,
  accès refusé, succès, mobile et accessibilité lorsque c'est pertinent ;
- la règle complète des scores et ses exceptions techniques sont documentées
   dans `documentation/design-system/ui-score-formatting.md`.

### Cible UI fournie par image ou mockup

Lorsqu'un utilisateur fournit une image, une maquette, une capture ou une
version cible UI, cette référence visuelle est prioritaire pour la composition,
les proportions, la hiérarchie, la densité, les alignements, les espacements,
les tailles relatives, les rayons, la palette, le style des boutons et cartes,
les retours à la ligne, la quantité d'icônes et la position ou l'ordre des
éléments. Le lot vise une fidélité stricte à la cible : une divergence visible
importante signifie que le lot est incomplet ; « proche » ou « dans l'esprit »
ne suffit pas.

- Reproduire fidèlement les textes visibles : formulation, casse, accents,
  ponctuation, retours à la ligne demandés et libellés explicitement retirés.
- Si un détail de la cible est incompatible avec une contrainte fonctionnelle,
  le design system, l'accessibilité ou les données runtime, conserver le
  résultat le plus proche possible avec les primitives canoniques, signaler
  chaque écart restant et en expliquer la nécessité ; ne jamais remplacer
  silencieusement la cible par une approximation libre.
- Valider réellement le rendu sur `localhost`, comparer aux images de référence
  sur desktop et sur les largeurs pertinentes, puis corriger jusqu'à disparition
  des écarts majeurs. La validation finale doit distinguer les éléments alignés,
  les écarts résiduels, leur justification et la preuve visuelle disponible.
- Si l'utilisateur exclut le header ou le footer, ne pas les réinventer pour
  embellir le mockup ; cette exclusion fait partie du périmètre visuel.

## Validation web ciblée

Pour une correction d'hydratation, rendre le composant avec `hydrateRoot` et
capturer `onRecoverableError` ; un rendu serveur seul ne prouve pas l'absence
d'erreur d'hydratation. Pour les lectures annulables, vérifier le signal
`AbortController` transmis et qu'une réponse obsolète ne remplace pas l'état
actuel. Lorsque le code possède des effets React 19 sensibles au cycle de vie,
exécuter le scénario sous `StrictMode` et vérifier la symétrie setup/nettoyage
sans supposer qu'un effet ne tourne qu'une fois.

Pour une modification limitée à l'application web, choisir les validations qui
couvrent le comportement et les consommateurs affectés. Exemples de commandes :

```bash
npm run typecheck -w apps/web
npm run lint -w apps/web
npm run test -w apps/web -- <test-file-or-pattern>
```

Ajouter les checks de route, de documentation ou de sécurité lorsqu'ils sont
directement concernés ; ne pas lancer une validation runtime globale pour une
modification documentaire seule.
Pour les changements de code, sélectionner les tests des consommateurs
directement affectés. N'élargir le contrôle que si le risque ou le résultat le
justifie; un changement documentaire n'exige pas de validation runtime globale.
Tout lot conforme est commité et poussé immédiatement sur `main`; les preuves
complémentaires relèvent de la CI et ne retardent pas la publication. Les hooks
gardent les contrôles de sécurité, secrets et intégrité applicables.
Une validation complémentaire `BLOCKED`, `PENDING` ou `NOT_RUN` n'arrête pas la
publication; rapporter uniquement sa cause, les vérifications faites et la
preuve restante à obtenir. Corriger les défauts Web démontrés avant publication.

- Pour tout lot touchant les pages légales, le consentement cookies, les formulaires collectant des données personnelles, la rétention, les uploads, les exports PDF, les en-têtes HTTP ou l'accessibilité, consulter aussi la référence datée `documentation/legal/audit-conformite-numerique-2026-12-30.md` (`AUDIT`, remédiation en cours ; vérifier l'état réel dans le code avant toute affirmation de conformité ou de correction).

## Skills applicables

Charger selon la surface touchée sous `.agents/skills/` : `vercel-composition-patterns` (composants React 19), `vercel-react-best-practices` et `cleanmymap-performance` (conseils de performance React/Next à appliquer seulement après vérification de leur pertinence locale), `web-design-guidelines` (revue UX/a11y/formulaires/copy), `maplibre-gl` (MapLibre v6, Leaflet, GeoJSON), `zod-validation` (schémas Zod v4), `cleanmymap-reports` / `pdf` / `promptfoo-evals` (rapports PDF, brief Markdown IA, ZIP et evals), et `cleanmymap-ui-testing`.
