# Agent Memory Governance

## Architecture mémoire session
```mermaid
flowchart LR
  A[AGENTS.md] --> C[Session bootstrap]
  B[documentation/sessions/project_context.md] --> C
  D[documentation/sessions/history/latest-session.md] --> C
  C --> E[Execution session]
  E --> F[Session close update]
  F --> D
```

## Récupération progressive du contexte

ChatGPT, Codex et Gemini suivent les mêmes niveaux. Commencer au niveau
nécessaire à la demande et approfondir lorsqu'une décision manque de preuves.

| Niveau | Source et usage |
|---|---|
| N0 | Point d'entrée de l'agent et demande courante pour identifier le rôle et le périmètre. |
| N1 | [AGENTS.md](../../AGENTS.md) et les instructions scoped applicables pour les règles et invariants. |
| N2 | [Index documentaire](../README.md) et index du domaine pour trouver le propriétaire du contrat. |
| N3 | Contrat canonique du domaine et décisions applicables pour préciser les obligations. |
| N4 | Code, diff, tests et configuration concernés pour vérifier l'état effectif. |
| N5 | Historique Git, preuves datées et mémoire de session lorsque la question exige une provenance ou un état antérieur. |

Une source de niveau supérieur précise la recherche sans remplacer les règles
applicables. Vérifier les faits sur les sources actuelles. Consulter une mémoire
privée uniquement dans le canal autorisé et pour le périmètre utile.

## Nature de la mémoire

- **Normative** — règles durables et invariants dans leur owner canonique,
  notamment `AGENTS.md` et les contrats spécialisés.
- **Décisionnelle** — choix motivés et leurs conditions dans les ADR ou
  décisions du domaine. Vérifier leur applicabilité avant réutilisation.
- **Opérationnelle** — état de session, preuves et prochaines actions dans les
  sources de session prévues ci-dessous. Leur fraîcheur se vérifie sur le
  checkout et les services concernés.

Transférer seulement les règles durables dont l'owner, le périmètre et les
conditions d'application sont établis. Résumer les faits utiles avec leur
provenance et leur date lorsque nécessaire. Ne pas exporter de conversations
brutes, secrets ou données privées dans Git. Une observation de session ne
devient normative qu'après décision explicite et mise à jour de son owner.

## Purpose
Keep agent context stable across sessions while minimizing token waste.

## Mémoire persistante - système de travail autonome

Cette couche formalise la boucle de travail attendue pour les tâches non triviales. Elle sert de repère opératoire pour garder des réponses fiables, évolutives et testées.

### Cycle obligatoire

1. Planifier
- analyser la demande en profondeur ;
- identifier l'objectif final, les contraintes, les risques et les informations manquantes ;
- définir une stratégie avant toute exécution.

2. Décomposer
- séparer la tâche en sous-tâches claires lorsque cela réduit le risque ;
- raisonner en rôles logiques distincts comme analyse, code, test et debug ;
- maintenir un contexte explicite pour chaque sous-tâche.

3. Exécuter
- appliquer un changement ciblé ;
- éviter les placeholders, les faux raccourcis et les contournements ;
- garder la modification cohérente avec l'architecture et le design system.

4. Tester
- vérifier le cas nominal ;
- couvrir les cas limites et les cas d'erreur ;
- lancer les vérifications pertinentes disponibles dans le dépôt.

5. Corriger
- partir de la cause racine ;
- corriger de manière ciblée ;
- re-tester après correction avant de conclure.

6. S'améliorer
- consigner les erreurs significatives, leur cause et leur correction ;
- réutiliser ce retour d'expérience dans les sessions suivantes ;
- éviter la répétition des mêmes défauts.

7. Répondre
- fournir une synthèse claire des changements ;
- indiquer ce qui a été testé et ce qui reste à vérifier ;
- signaler explicitement les risques résiduels.

## Source-of-truth layers
1. `AGENTS.md` (stable rules)
- Global operating rules and response style.
- Update rarely (only when process changes).

2. `documentation/sessions/project_context.md` (semi-stable project context)
- Architecture, stack, critical files, and validation commands.
- Update when architecture or workflows change.

3. `documentation/sessions/history/latest-session.md` (volatile session memory)
- Recent done, in-progress, next, and risks.
- Update at the end of each meaningful session.

### Format et fraîcheur de la mémoire volatile

`latest-session.md` suit un format généré unique :

```md
# Latest Session

Updated: YYYY-MM-DD

## Done
- ...

## In Progress
- ...

## Next
- ...

## Risks
- ...
```

`npm run session:bootstrap` et `npm run session:budget` valident ce format et
échouent si la structure est invalide. Une date de plus de 14 jours est
signalée comme `STALE`, sans bloquer le démarrage ; elle ne devient à nouveau
actuelle qu'après une mise à jour par `npm run session:close`. Les sections sont
limitées à huit entrées et la date `Updated:` est écrite automatiquement par le
générateur.

## Update cadence
- `AGENTS.md`: monthly or by explicit process decision.
- `documentation/sessions/project_context.md`: when runtime topology or conventions change.
- `documentation/sessions/history/latest-session.md`: every session close.

## Session protocol
Start:
1. Run `npm run session:bootstrap`.
2. Run `npm run session:budget`.
3. Confirm scope and risks.

Close:
1. Run `npm run session:close -- --done "..." --next "..." --risk "..."`.
2. Keep entries short and factual.

## Anti-drift rules
- Do not duplicate stable rules in `latest-session.md`.
- Do not store volatile TODO lists in `AGENTS.md`.
- Keep each section concise and deduplicated.
- Keep `documentation/sessions/history/latest-session.md` below line budget (140 lines, 8 items/section).
