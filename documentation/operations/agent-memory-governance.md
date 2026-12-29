# Agent Memory Governance

## Architecture mémoire session
```mermaid
flowchart LR
  A[AGENTS.md] --> C[Session bootstrap]
  B[documentation/sessions/project_context.md] --> C
  C --> E[Execution session]
  E --> F[Local ignored session note]
  F -. explicit --shared .-> D[documentation/sessions/history/latest-session.md]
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

## Résoudre une contradiction entre sources

La demande courante fixe l'objectif et le périmètre autorisés ; elle ne prouve
pas un fait technique. Une passation, une conversation, un bilan généré ou une
note récente apporte du contexte et des pistes, jamais une preuve qui remplace
les sources ci-dessous. Pour chaque affirmation contestée, qualifier sa
question et son périmètre avant de choisir une source :

| Question | Source faisant autorité | Qualification et trace à relever |
|---|---|---|
| Quelle règle ou quel invariant s'applique ? | `AGENTS.md` et l'`AGENTS.md` scoped applicable, puis le contrat spécialisé `CURRENT`. | Propriétaire, portée, statut documentaire, chemin et révision examinée. Les décisions `ADR` ne s'appliquent que dans leurs conditions et tant qu'elles ne sont pas remplacées. |
| Quel comportement le dépôt implémente-t-il ? | Code, configurations et schémas courants du périmètre, complétés par leurs tests directs. | Séparer observation statique de preuve exécutée ; nommer le candidat, les fichiers et symboles, la commande, le résultat, l'environnement et les limites. Un test prouve seulement les cas qu'il exerce. |
| Qu'est-ce qui est publié, exécuté ou actif à distance ? | Référence Git distante vérifiée pour la publication ; plateforme ou système concerné pour exécution, migration et déploiement. | Cible, révision ou identité de run, date/heure, statut exact, portée et artefact ou résultat consulté. Un commit publié ne prouve ni migration, ni déploiement, ni fonctionnement. |
| Que s'est-il passé auparavant, ou quelle hypothèse reste ouverte ? | `HISTORY`, `SNAPSHOT`, `AUDIT`, preuves datées et objets Git pertinents. | Provenance, date/révision et statut. Ces sources décrivent leur période et ne deviennent pas un état courant par récence. |
| Quelle est l'intention ou la prochaine action ? | Demande courante, puis passation et note opérationnelle de session. | Auteur/source, date, lot et limites. Ces éléments orientent le travail mais ne certifient pas l'état du dépôt ou d'un service. |

`CURRENT` décrit le contrat applicable ; `PLAN` une décision ou un travail
ouvert ; `AUDIT` une preuve contextualisée ; `HISTORY` et `SNAPSHOT` un état
passé ; `LEGACY` un mécanisme ou contrat conservé pour compatibilité. Ces
étiquettes qualifient le document, elles ne prouvent pas à elles seules que le
code, le déploiement ou les preuves correspondent. La tête publiée vérifiée
détermine ce qui est dans `main`; un hunk local ou un candidat non publié ne la
remplace pas. Inversement, `main` ne prouve pas l'état d'une plateforme distante.

En cas de contradiction entre un contrat `CURRENT` et le code, ne pas choisir
silencieusement l'un comme vrai : rapporter `DOCUMENTATION_DRIFT`, comparer les
versions exactes, vérifier le comportement attendu et observé, puis corriger
le propriétaire approprié. Si la question porte sur une contribution locale,
examiner séparément son diff et son attribution ; ne pas la décrire comme
publiée. Si les preuves sont insuffisantes pour départager les sources, garder
explicitement `HYPOTHÈSE` ou `MANQUANT` et rouvrir le propriétaire original.

Pour une conclusion réutilisable, enregistrer dans le suivi interne la source,
son propriétaire et son statut, la portée, la révision ou l'identité distante,
la date, la preuve et ses limites. Une référence à un bilan ne remplace pas
l'inspection de l'objet sous-jacent. Les prompts et comptes rendus destinés à
l'utilisateur suivent `AI_WORKFLOW.md` : ne pas y recopier de numéro de SHA ;
les références exactes nécessaires à R05 restent dans le suivi et les preuves
internes.

### Réouvrir les sources originales

Revenir à la source originale ciblée lorsque la passation ne permet pas de
trancher une décision, notamment si :

- le chemin, le propriétaire, le statut, la révision/date ou la portée manque ;
- le code, le contrat `CURRENT`, le candidat local et `origin/main` divergent,
  ou un commit ultérieur pertinent n'a pas été vérifié ;
- une affirmation d'exécution, d'intégration, de migration, de déploiement ou
  de réception ne possède pas sa preuve correspondante ;
- le statut est `PARTIEL_ISOLATED`, une preuve indispensable est `MANQUANT`, ou
  le compte rendu ne sépare pas les faits observés des hypothèses ;
- la source opérationnelle est `STALE` ou son âge peut changer la décision.

Rouvrir d'abord l'owner ou l'objet exact qui peut résoudre l'incertitude
(contrat, diff/blob/commit, test, run CI ou système distant), puis suivre ses
références directes. Ne pas relire toute la conversation, tous les logs ou tout
le dépôt si une source ciblée suffit. Si les sources accessibles ne départagent
pas la contradiction, la signaler explicitement comme ambiguïté au lieu
d'inférer une résolution.

### États de réalisation à ne pas confondre

Les passations distinguent les états suivants ; l'un n'implique pas
automatiquement le suivant :

1. **conçu** — solution ou décision formulée ;
2. **candidat** — proposition ou patch préparé, pas encore intégré ;
3. **intégré** — changement incorporé dans l'arbre de travail ou la branche
   candidate identifiée ;
4. **committé** — objet Git attribué créé ;
5. **publié** — objet vérifié sur la référence distante visée ;
6. **validé** — contrôles requis réellement exécutés et réussis sur un candidat
   compatible ;
7. **migré** — changement de données ou de schéma observé sur la cible ;
8. **déployé** — révision déployée vérifiée sur la plateforme visée ;
9. **réceptionné** — critères de réception applicables satisfaits avec les
   preuves requises.

Rapporter chaque état seulement avec sa preuve propre. Par exemple, publication
et validation locale peuvent être établies séparément ; aucune ne suffit à
conclure à une migration ou à un déploiement.

### Cas de décision sur table

| Cas | Sources comparées | Décision déterministe |
|---|---|---|
| Le README `CURRENT` décrit un comportement que le code courant n'implémente pas. | Contrat propriétaire `CURRENT`, code/configuration et tests directs du même périmètre. | Marquer `DOCUMENTATION_DRIFT`; le contrat décrit l'attendu, le code décrit l'implémenté. Vérifier les tests et l'historique pertinent avant de corriger l'owner ; ne pas présenter l'un comme preuve de l'autre. |
| Un ancien bilan affirme qu'un commit a été publié, mais `main` a avancé depuis. | Objets Git et `origin/main` rafraîchi ; commits ultérieurs touchant le chemin ou la preuve. | Retirer du bilan toute conclusion non confirmée par les objets actuels. Vérifier l'équivalence de contenu et la compatibilité des preuves ; les commits concurrents hors scope restent étrangers. |
| Une passation indique `PARTIEL_ISOLATED` sans preuve distante. | Commit/candidat publié, worktree et preuve distante de la cible concernée. | Conserver `PARTIEL_ISOLATED`; rouvrir uniquement la référence ou le service visé. Ne pas convertir la publication d'un sous-lot en validation, déploiement ou réception du lot entier. |

## Contexte permanent, retrieval et compression

Le contexte permanent contient les invariants de `AGENTS.md`, les frontières
des `AGENTS.md` scoped et les contrats canoniques nécessaires au domaine. Ce
document gouverne la sélection du contexte; `project_context.md` reste un index
semi-stable et `AI_WORKFLOW.md` décrit les rôles et la passation.

Le contexte temporaire contient l'objectif, le périmètre, les contraintes, les
fichiers touchés et les preuves de la session. Le bootstrap le résume pour la
reprise; `session:close` garde par défaut ces faits dans une note locale ignorée.
Ne promouvoir dans Git que les décisions ou règles durables et leur owner.

| Besoin | Retrieval ciblé avant lecture large |
|---|---|
| Domaine | Trouver le README et l'owner avec `rg --files`; lire le `AGENTS.md` scoped et le contrat canonique concernés. Rechercher ensuite symboles et termes exacts avec `git grep`/`rg`. |
| Runtime | Partir du manifest, de la configuration et de l'entrée concernée; suivre callers et tests directement liés. Utiliser AST ou le graphe d'imports pour les dépendances structurelles. |
| Dépendances et consommateurs | Chercher imports, appels et références exactes avec `git grep`, puis examiner le sous-graphe AST/import pertinent. GitNexus complète cette recherche seulement si son index existe et correspond à la tête vérifiée. |
| Historique ou provenance | Consulter Git et les preuves datées via N5 seulement si la chronologie ou l'attribution peut changer la décision. |

Élargir la lecture uniquement si la source ciblée laisse une question ouverte.
La recherche textuelle, structurelle ou symbolique précède toute recherche
vectorielle; aucun RAG vectoriel n'est requis par défaut.

La compression est non destructive : supprimer une répétition démontrée
uniquement après avoir nommé son owner de remplacement et vérifié les marqueurs
normatifs. Garder les obligations de sécurité, validation, intégrité et
publication complètes dans leur source canonique; conserver les faits de
session, références utiles et limites dans la note de reprise.

## Source-of-truth layers
1. `AGENTS.md` (stable rules)
- Global operating rules and response style.
- Update rarely (only when process changes).

2. `documentation/sessions/project_context.md` (semi-stable project context)
- Architecture, stack, critical files, and validation commands.
- Update when architecture or workflows change.

3. `documentation/sessions/history/latest-session.md` (shared cross-cutting state)
- Only active blockers and risks that matter across sessions; Git is the primary
  source for current branch, published commits and worktree state.
- Update only when an explicitly shared summary is useful.
4. `.local/session-close/latest-session.md` (ignored local session note)
- Default destination for `npm run session:close`; bounded to 4 KiB and never
  participates in Git publication.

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

`npm run session:compact` regroupe le bootstrap et le statut du budget dans une
sortie; `npm run session:bootstrap` et `npm run session:budget` restent
disponibles séparément. Le bootstrap reprend `HEAD`, `origin/main`, les cinq
derniers commits publiés et les compteurs Git exacts; il limite la liste des
fichiers affichés et indique le nombre omis. Le mode `--with-budget` rapporte
le budget PASS/FAIL en une ligne compacte sans changer le comportement bloquant
de `session:budget`.

Pour condenser un log CI déjà téléchargé ou reçu sur stdin, utiliser le lecteur
read-only `node scripts/ci/summarize-ci-failure-log.mjs [fichier]`. Il retire
les séquences ANSI et les lignes de progression décoratives, compacte les
warnings identiques avec leur compteur, sélectionne les signatures d'échec et
leur contexte borné, puis indique les lignes omises. L'entrée est limitée par
défaut à 8 Mio et la sortie à 16 Kio; le script ne fait aucun appel réseau et
ne modifie pas le log source.
Une date de plus de 14 jours est signalée comme `STALE`, sans bloquer le
démarrage. `session:close` écrit par défaut une note locale ignorée; `--shared`
demande explicitement la mise à jour du fichier partagé. Cette mise à jour
déduplique et fait tourner les entrées pour respecter huit puces par section,
140 lignes et 1 600 caractères hors espaces, même si l'entrée dépassait déjà
les limites.

## Update cadence
- `AGENTS.md`: monthly or by explicit process decision.
- `documentation/sessions/project_context.md`: when runtime topology or conventions change.
- `.local/session-close/latest-session.md`: every session close by default.
- `documentation/sessions/history/latest-session.md`: only explicit `--shared`.

## Session protocol

Before a substantive write, run `npm run session:compact`; it combines
bootstrap and budget. Run either command separately only when needed. At close,
`npm run session:close -- --done "..." --next "..." --risk "..."` writes a
bounded local note by default. Add `--shared` only for an active cross-session
fact that must be published; keep it short and factual.

## Anti-drift rules
- Do not duplicate stable rules in `latest-session.md`.
- Do not store volatile TODO lists in `AGENTS.md`.
- Keep each section concise and deduplicated.
- Keep shared history to active cross-cutting blockers and risks; omit published
  lot history and volatile CI status.
- Keep `documentation/sessions/history/latest-session.md` within 140 lines,
  eight items per section and 1,600 non-whitespace characters.
