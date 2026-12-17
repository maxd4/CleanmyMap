# GEMINI.md — Guide de Développement Antigravity pour CleanMyMap

Ce guide opérationnel complète le point d'entrée racine [`GEMINI.md`](../../GEMINI.md) et les règles découvertes sous [`.agents/rules/`](../../.agents/rules/). Il s'applique à Google Antigravity (Gemini) sans modifier les règles métier, architecturales ou de sécurité du dépôt.

---

## 1. Autorité, Lecture Explicite et Règles Applicables

- **Autorité unique des règles universelles** : [`AGENTS.md`](../../AGENTS.md) (`R01`–`R06`) est la seule source faisant foi pour tous les agents. Ce guide y renvoie sans en dupliquer le contenu ni créer de workflow parallèle.
- **Règles Antigravity complémentaires** :
  - [`.agents/rules/cleanmymap-governance.md`](../../.agents/rules/cleanmymap-governance.md)
  - [`.agents/rules/gemini-execution-rigor.md`](../../.agents/rules/gemini-execution-rigor.md)
  - [`documentation/development/validation-execution-guardrails.md`](validation-execution-guardrails.md)
  - [`documentation/development/TESTING.md`](TESTING.md)
- **Lecture explicite obligatoire avant toute édition** : l'injection automatique de contexte peut tronquer les fichiers volumineux. Lire **explicitement et intégralement** `AGENTS.md` ainsi que chaque `AGENTS.md` scoped applicable au périmètre touché :
  - [`apps/web/AGENTS.md`](../../apps/web/AGENTS.md)
  - [`apps/web/src/app/api/AGENTS.md`](../../apps/web/src/app/api/AGENTS.md)
  - [`apps/web/supabase/AGENTS.md`](../../apps/web/supabase/AGENTS.md)
  - [`apps/mobile/AGENTS.md`](../../apps/mobile/AGENTS.md)
  - [`scripts/AGENTS.md`](../../scripts/AGENTS.md)
  - [`documentation/AGENTS.md`](../AGENTS.md)
  - [`e2e/AGENTS.md`](../../e2e/AGENTS.md)
  - [`maintenance/python/AGENTS.md`](../../maintenance/python/AGENTS.md)
  - [`.github/AGENTS.md`](../../.github/AGENTS.md)

---

## 2. Routage vers les Skills Métier (`.agents/skills/`)

Charger la skill concernée **avant** toute modification sensible :

- **Socle dépôt & publication** : `cleanmymap-repo`, `cleanmymap-release-ci`
- **AuthZ, rôles Clerk & sécurité** : `cleanmymap-authz-roles`, `cleanmymap-security`
- **Base de données & migrations** : `cleanmymap-supabase` (Docker/Supabase local interdit ; migrations éditables uniquement sous `apps/web/supabase/migrations/`)
- **Actions, participation & indicateurs** : `cleanmymap-actions-participation`, `cleanmymap-scientific-indicators`, `cleanmymap-forms-validation`
- **UI, accessibilité, performance & mobile** : `cleanmymap-design-system`, `cleanmymap-accessibility`, `cleanmymap-performance`, `cleanmymap-mobile`, `cleanmymap-i18n`, `cleanmymap-seo`
- **Cartes, import/export, diagnostics & tests UI** : `cleanmymap-maps-geo`, `cleanmymap-import-export`, `cleanmymap-diagnostics`, `cleanmymap-ui-testing`
- **Documentation & architecture** : `cleanmymap-documentation`, `cleanmymap-architecture`

---

## 3. Séquence Opérationnelle en 5 Étapes

Appliquer la séquence canonique d'[`AGENTS.md`](../../AGENTS.md) (`R01`) et de [`cleanmymap-repo`](../../.agents/skills/cleanmymap-repo/SKILL.md) :

1. **CONCEPTION** : fixer `SESSION_START_SHA`, l'owner, les invariants, les critères d'acceptation et la `STOP CONDITION`. Inventorier les consommateurs **directs et indirects** avant toute modification ou suppression de RPC, types, routes, permissions, registres ou contrats métier (imports dynamiques, ré-exports, baselines, CI, scripts, tests, documentation `CURRENT`).
2. **IMPLEMENTATION** : livrer le lot complet (code, consommateurs, contrats AuthZ, tests positifs/négatifs et documentation `CURRENT` impactée). En SQL, vérifier signatures, types, contraintes, triggers, grants et fixtures avant modification (`apps/web/supabase/AGENTS.md`).
3. **VALIDATION** : exécuter les validations discriminantes du domaine et de ses frontières sur le candidat exact (`DEVELOPMENT` par défaut ; `FULL` uniquement sur demande explicite). Distinguer tests statiques, unitaires/comportementaux et preuves d'intégration.
4. **PUBLICATION** : committer avec une intention préalable (`prepareCommitAttributionIntent`, trailer `CleanMyMap-Attribution-Intent`, `finalizeCommitAttribution`) dans un index isolé sans `git add -A`, puis publier immédiatement via `npm run publish:main`. Vérifier la présence des commits attribués sur `origin/main` et consulter les résultats CI du SHA publié.
5. **CLOTURE** : distinguer explicitement `implémenté`, `committé`, `publié`, `validé`, `migré`, `déployé` et `réceptionné`. Ne clôturer `TERMINE` / `réceptionné` que lorsque la `STOP CONDITION` et la réception par fichier ([`testing-quality-coverage.md`](testing-quality-coverage.md), `npm run check:reception`) sont satisfaites ; sinon maintenir `PARTIEL` malgré une publication Git conforme.

---

## 4. Autonomie, Obstacles et Discipline de Validation

- **Résolution autonome** : diagnostiquer et corriger les régressions attribuables au lot sans abandonner au premier échec. Préserver les hunks et fichiers dirty étrangers sans demande interactive sur leur auteur.
- **Pas de relance aveugle** : consulter les diagnostics structurés et respecter le registre `validation-investigation-state.mjs` (`retry-check`) — aucune relance identique sans hypothèse causale et indice nouveau.
- **Statuts de validation stricts** : ne jamais confondre une validation complémentaire indisponible ou suspendue (`BLOCKED`, `PENDING`, `NOT_RUN`, `SUSPENDED / NOT_RUN`) avec un `PASS` ni avec un blocage réel de `DEVELOPMENT`. Pendant la suspension E2E (`scripts/ci/e2e-campaign-policy.mjs`), une campagne E2E `SUSPENDED / NOT_RUN` ne bloque ni commit, ni push, ni clôture `DEVELOPMENT`.
- **Invariants non négociables** : un seul owner par comportement, comportement fail-closed, aucune régression AuthN/AuthZ/RLS (`service_role` ne remplace jamais la vérification Clerk utilisateur), aucun affaiblissement de test ou de seuil pour obtenir un vert artificiel.

---

## 5. Runners Canoniques et Outils (Windows PowerShell 5.1)

Utiliser les commandes natives PowerShell (`Select-Object`, `Select-String`, `Test-Path`) ou Node.js plutôt que les utilitaires POSIX (`grep`, `head`, `&&`).

### Commandes canoniques fréquentes
- **Typecheck Web** : `npm run typecheck -w apps/web`
- **Tests unitaires Web ciblés** : `npm run test -w apps/web -- <fichier-ou-motif>`
- **Tests Node ciblés (`scripts/`)** : `node --test <fichier.test.mjs>`
- **Garde-fous pre-commit / surface modifiée** : `npm run precommit:guard` ou `npm run checks:changed`
- **Gouvernance documentation, agents & skills** : `npm run check:doc-governance` (`check-documentation-governance.mjs` + `check-agent-governance.mjs` + `npm run check:agent-skills`)
- **Hygiène racine & encodage FR** : `npm run check:root-files` et `npm run check:utf8-fr`
- **Audit arbre migrations Supabase** : `npm run audit:supabase-migration-trees`
- **Publication canonique sur `main`** : `npm run publish:main`

### Outils et MCP configurés
- **Supabase MCP (`supabase_mcp`)** : inspection en lecture des schémas, contraintes, fonctions et migrations appliquées sur le projet distant (sans DDL manuelle ni `migration repair`).
- **Clerk MCP (`clerk_clerk`)** : inspection des applications, utilisateurs, sessions et configuration Clerk.
- **GitHub CLI (`gh`)** : suivi des runs CI (`ci`, `supabase-sql-proof-ephemeral`, `Supabase migration convergence`, `Supabase encrypted backup`).
