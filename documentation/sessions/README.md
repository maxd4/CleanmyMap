# Sessions — index de mémoire pour Codex

**Statut : CONTEXT / HISTORY, jamais CURRENT pour le comportement applicatif.** Le bootstrap reprend d'abord l'état Git (`HEAD`, `origin/main`, log court et status). Les règles de [AGENTS.md](../../AGENTS.md), les `AGENTS.md` scoped et [project_context.md](./project_context.md) restent les sources de contrat; [history/latest-session.md](./history/latest-session.md) ne contient que les risques transverses actifs.

Les scripts `scripts/dev/session-bootstrap.mjs`, `scripts/dev/context-budget-check.mjs` et `scripts/dev/update-session-memory.mjs` possèdent les contrôles de format, budget, stale et clôture. `npm run session:compact` regroupe bootstrap et un résultat de budget compact dans un appel, avec statut Git par compteurs et liste bornée; `npm run session:bootstrap` reste disponible sans contrôle de budget et `npm run session:budget` conserve son rapport détaillé. `npm run session:close` écrit par défaut une note bornée sous `.local/session-close/` (ignorée par Git); ajouter `--shared` pour modifier explicitement `history/latest-session.md`, que le générateur compacte automatiquement sous ses limites.

## Ressources disponibles

| Chemin | Type | Usage |
|---|---|---|
| `history/` | HISTORY/SNAPSHOT | Décisions et historiques de sessions, lecture ciblée |
| `context/` | CONTEXT | [modèle de prompts](./context/economie_token_prompt_template.md) et autres ressources réellement présentes |
| `assets/` | REFERENCE | Diagrammes, [légendes](./assets/LEGENDES.md) et [schémas sources](./assets/SOURCE_SCHEMAS.md) |
| `templates/` | REFERENCE | Templates existants et [schéma de rubrique](./templates/schema-rubrique.md) |
| [handover-explorer-search-2026.md](./handover-explorer-search-2026.md) | HISTORY | Passation datée, non preuve du runtime actuel |

Ne pas recréer les anciens fichiers de contexte, supports de soutenance ou assets absents simplement parce qu'un index historique les cite. Les pages de session ne remplacent ni les contrats métier ni les résultats des tests. À la clôture, utiliser le générateur; réserver `--shared` aux blocages ou risques transverses encore actifs, sans historique de lots publiés ni statut CI volatil.
