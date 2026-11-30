# Gouvernance locale — `e2e`

Ce fichier hérite de `AGENTS.md`. `documentation/development/TESTING.md` reste
la source de vérité des procédures, commandes et contrats E2E.

- Classer chaque parcours selon sa surface : `PUBLIC`,
  `PROTECTED_SERVER_ONLY` ou `PROTECTED_CLERK_CLIENT`.
- Pour les parcours navigateur authentifiés Clerk, utiliser Clerk Development
  et les projets, fixtures et setup/teardown Playwright existants.
- Aucune Supabase locale mutable persistante hors de la lane CI éphémère
  prévue ; les campagnes persistantes utilisent uniquement cette lane.
- Ne jamais publier de `storageState`, cookies, tokens, traces/HAR ou vidéos
  contenant des données sensibles.
- Avant d'ouvrir les logs Playwright bruts, captures ou traces, lire d'abord
  `artifacts/ci/playwright-diagnostic.json` s'il existe ; consulter ensuite
  seulement les éléments locaux strictement liés aux signatures encore
  inexpliquées. Le diagnostic compact ne remplace pas les preuves détaillées.
  Le plafond est de 4 Ko ; une analyse plus large peut définir
  `CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES` et conserver sa sortie locale dans un
  chemin distinct avec `CMM_PLAYWRIGHT_DIAGNOSTIC_PATH`.
- Le global setup (`e2e/global.setup.ts`) charge `apps/web/.env.local`,
  exécute `clerkSetup({ dotenv: false })` puis `clerk.signIn({ page, emailAddress })`
  sans mot de passe (`E2E_CLERK_USER_PASSWORD` n'est jamais requis). Il déduit
  `TEMPORARY` de l'absence de `E2E_CLERK_USER_EMAIL` et
  `PERSISTENT_DEVELOPMENT` de sa présence. Seul un utilisateur temporaire dont
  le marqueur distant et l'adresse de test concordent peut être supprimé ; le
  compte persistent ne l'est jamais automatiquement.
- Le setup Playwright s'exécute dans un processus distinct des workers : il
  transmet l'identité provisionnée par `artifacts/playwright/clerk/runtime-user.json`
  (fichier éphémère ignoré, supprimé par le teardown). Les scénarios lisent
  cette identité via `e2e/worker-clerk-identity.mjs` ; ils ne déduisent pas
  l'identité temporaire des seules variables d'environnement du setup.
- Pour la lane E2E persistante, l'origine de l'application, le bind Next et
  l'origine Playwright restent tous `http://localhost:3000`. Cette cohérence
  évite les erreurs de proxy `socket hang up` reproduites avec un bind
  `127.0.0.1` et des requêtes `localhost`.
- Interdiction de déclarer `AUTH_SESSION / BLOCKED` sur l'absence de mot de
  passe, sur l'absence de `E2E_CLERK_USER_EMAIL` pour un scénario compatible
  `TEMPORARY`, ou sur la simple inspection du terminal avant chargement effectif
  de `apps/web/.env.local` et exécution réelle du harness (`npx playwright test --project=...`, jamais `--list` seul).
- Les scénarios admin utilisent uniquement un compte déjà autorisé ou une
  session humaine préautorisée ; le setup n'élève aucun compte.
- Respecter les projets Playwright et les fixtures existants ; ne pas créer une
  seconde matrice ni une seconde procédure E2E.
