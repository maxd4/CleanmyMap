---
name: cleanmymap-ui-testing
description: "Use when CleanMyMap changes require browser interaction, Playwright, visual evidence, protected flows, or local UI reproduction."
category: repository
risk: safe
source: local
tags: "[ui, browser, playwright, screenshots, clerk, regression]"
---

# Validation UI et navigateur CleanMyMap

Revue UX : suivre la section 12 de [Design-system.md](../../../documentation/design-system/Design-system.md) et les niveaux de preuve de [TESTING.md](../../../documentation/development/TESTING.md).

## Surfaces et annonce minimale

Classer avant tout test : `PUBLIC` (sans AuthN), `PROTECTED_SERVER_ONLY` (bypass dev + rôle minimal), `PROTECTED_CLERK_CLIENT` (`useUser`/`useAuth`/`SignedIn`/`SignedOut` ou UI Clerk : le bypass serveur ne suffit pas, harness Clerk Development sur `localhost:3000` avec `CMM_DISABLE_DEV_AUTH_BYPASS=1`), `PROD_SMOKE` (aucun bypass), `E2E_MUTABLE_SUPABASE` (lane CI éphémère uniquement, jamais Docker/Supabase local).

```text
AUTH_SURFACE: PUBLIC | PROTECTED_SERVER_ONLY | PROTECTED_CLERK_CLIENT | PROD_SMOKE | E2E_MUTABLE_SUPABASE
BROWSER_HARNESS: integrated browser | Playwright | Clerk Development
AUTH_MODE: NONE | DEV_BYPASS | CLERK_DEVELOPMENT
HOST_URL: actual URL used
ROLE: actual or simulated role
PERSISTENCE: NONE | REMOTE_READONLY | CI_EPHEMERAL
```

## Règles d'exécution

- Consentement cookies : initialiser avant première navigation via `e2e/browser-validation-consent.mjs` (`choice: rejected`, `analytics: false`, `ageBand: unknown`, `localhost`/`127.0.0.1`). Pour tester la première visite, appeler `startWithoutCookieConsent(page)` avant le premier `goto`. Ne jamais masquer la bannière par CSS.
- Aucune clé Clerk Production sur `localhost` ; le bypass ne modifie ni AuthN/AuthZ ni permissions métier.
- Harness Clerk (`e2e/global.setup.ts`) : charge `apps/web/.env.local` puis `clerk.signIn({ page, emailAddress })` sans mot de passe (`TEMPORARY` si `E2E_CLERK_USER_EMAIL` absent, sinon `PERSISTENT_DEVELOPMENT`). Ne pas déclarer `AUTH_SESSION / BLOCKED` sur l'absence de mot de passe ou avant exécution réelle (`npx playwright test --project=...`, jamais `--list` seul).
- Couvrir chargement, vide, erreur, refus, succès et responsive. Une capture prouve le rendu visuel, jamais l'AuthZ ni la persistance.
- Régression/évolution critique : RED/GREEN/REFACTOR ([TESTING.md](../../../documentation/development/TESTING.md)). Tant que `COVERAGE_ENFORCEMENT_SUSPENDED` vaut `true`, la couverture V8 reste informative (sinon appliquer le gate incrémental ; ne jamais qualifier `EXEMPT_SMALL_DIFF` de PASS V8).
- Chantiers tests : partir d'une zone unique du quality index (`npm run report:quality-index -- --zones --index=<index.json> --runtime=web|mobile --domain=<domaine> --json`) ; mesure Web explicite via `--measure --base-ref=<SHA>`.

Rapporter exactement ce qui a été vérifié, le harness/URL utilisé et les écarts restants.
