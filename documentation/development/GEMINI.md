# GEMINI.md — Guide opérationnel Antigravity

Ce guide complète [AGENTS.md](../../AGENTS.md), les [règles Antigravity](../../.agents/rules/) et les contrats de domaine. Le noyau universel est défini uniquement par R01–R06 dans AGENTS.md. Lire les [procédures détaillées](../operations/agent-governance-procedures.md) seulement si le lot touche à R01, R03 ou R05 en profondeur.

## Frontières scoped

Lire intégralement les `AGENTS.md` des seuls sous-arbres touchés : [Web](../../apps/web/AGENTS.md), [API](../../apps/web/src/app/api/AGENTS.md), [Supabase](../../apps/web/supabase/AGENTS.md), [Mobile](../../apps/mobile/AGENTS.md), [Scripts](../../scripts/AGENTS.md), [Documentation](../AGENTS.md), [E2E](../../e2e/AGENTS.md), [Python](../../maintenance/python/AGENTS.md) et [GitHub](../../.github/AGENTS.md). Une frontière découverte en cours de lot devient applicable avant son édition.

`documentation/specs/mobile-strava-like/candidates/apps/mobile/AGENTS.md` est un payload CANDIDATE, pas une frontière active; ne le lire que si le candidat correspondant est consommé.

## Skills de domaine

Charger la skill pertinente avant un changement sensible :

- dépôt/publication : `cleanmymap-repo`, `cleanmymap-release-ci`;
- AuthZ/sécurité : `cleanmymap-authz-roles`, `cleanmymap-security`;
- Supabase : `cleanmymap-supabase` (Supabase local/Docker interdit; migrations seulement sous `apps/web/supabase/migrations/`);
- actions/science/formulaires : `cleanmymap-actions-participation`, `cleanmymap-scientific-indicators`, `cleanmymap-forms-validation`;
- UI/mobile/performance : `cleanmymap-design-system`, `cleanmymap-accessibility`, `cleanmymap-performance`, `cleanmymap-mobile`, `cleanmymap-i18n`, `cleanmymap-seo`, `vercel-composition-patterns`, `web-design-guidelines`;
- cartes/validation/import-export/diagnostics/tests UI : `cleanmymap-maps-geo`, `maplibre-gl`, `zod-validation`, `cleanmymap-import-export`, `cleanmymap-diagnostics`, `cleanmymap-ui-testing`;
- rapports PDF/brief IA/paquets ZIP/evals : `cleanmymap-reports`, `pdf`, `promptfoo-evals`;
- documentation/architecture : `cleanmymap-documentation`, `cleanmymap-architecture`.

## Outils Windows et commandes ciblées

Utiliser PowerShell natif ou Node.js. Choisir les validations d'après l'impact; `FULL` reste réservé à une demande explicite.

- Web : `npm run typecheck -w apps/web`; tests : `npm run test -w apps/web -- <fichier-ou-motif>`.
- Scripts : `node --test <fichier.test.mjs>`; protections : `npm run precommit:guard` ou `npm run checks:changed`.
- Gouvernance : `npm run check:doc-governance`, `npm run check:root-files`, `npm run check:utf8-fr`.
- SQL : `npm run audit:supabase-migration-trees`.
- Publication : `npm run publish:main` selon R05.

MCP Supabase et Clerk servent à l'inspection autorisée; pas de DDL manuelle ou de `migration repair`. GitHub CLI sert à consulter CI et preuves du SHA publié.
