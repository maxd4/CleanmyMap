# GEMINI.md — Point d'entrée Antigravity (CleanMyMap)

Ce fichier racine est découvert automatiquement par Google Antigravity selon la hiérarchie du workspace.

## Autorité et règles applicables

- **Autorité unique des règles universelles** : [`AGENTS.md`](AGENTS.md) (`R01`–`R06`).
- **File privée de prompts** : selon [CHATGPT.md](CHATGPT.md), utiliser les
  connecteurs Drive/Sheets pour rechercher le classeur, lire « Mode d’emploi »,
  puis les seules plages utiles. Éviter les exports intégraux et ne publier
  aucun identifiant, lien ou contenu privé dans Git.
- **Règles Antigravity découvertes sous `.agents/rules/`** :
- [`.agents/rules/cleanmymap-governance.md`](.agents/rules/cleanmymap-governance.md) — application du noyau racine sans seconde lecture intégrale et lecture des seules frontières scoped applicables.
  - [`.agents/rules/gemini-execution-rigor.md`](.agents/rules/gemini-execution-rigor.md) — checklists, `STOP CONDITION`, preuves, revue contradictoire et clôture stricte.
- **Guide opérationnel spécialisé** : [`documentation/development/GEMINI.md`](documentation/development/GEMINI.md) — séquence en 5 étapes, routage vers les skills `.agents/skills/`, commandes canoniques PowerShell/Node et publication `npm run publish:main`.

- **Contexte N0→N5** : [gouvernance mémoire](documentation/operations/agent-memory-governance.md), puis [index documentaire](documentation/README.md) et owners ciblés.
- **Rôle 2 — Antigravity / Gemini, revue indépendante en lecture seule** : [protocole de revue](documentation/operations/COMMIT_REVIEW_PROTOCOL.md) et [protocole de rédaction](documentation/operations/PROMPT_AUTHORING_PROTOCOL.md) pour les corrections nécessaires.
- **Déclenchement automatique** : un bilan ou diff Codex, ou une demande de
  vérification détaillée depuis un commit inclus, impose la revue selon les
  [règles persistantes Gemini](.agents/rules/gemini-execution-rigor.md).

## Réflexe d'ouverture de tâche

1. Appliquer le `AGENTS.md` racine injecté et contrôlé sous la limite de taille; lire les `AGENTS.md` scoped applicables avant toute édition.
2. Charger les skills métier pertinentes sous `.agents/skills/` (a minima `cleanmymap-repo`, plus les skills de domaine avant toute modification sensible).
3. Suivre la séquence `CONCEPTION → IMPLEMENTATION → VALIDATION → PUBLICATION → CLOTURE` décrite dans [`documentation/development/GEMINI.md`](documentation/development/GEMINI.md).
