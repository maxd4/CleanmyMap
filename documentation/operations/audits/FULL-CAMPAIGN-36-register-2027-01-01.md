# Registre opérationnel FULL-CAMPAIGN-36

Statut : `AUDIT / PARTIEL`. Cette fiche documente le plan canonique et les
résultats retrouvés; elle ne termine ni ne réceptionne une étape.

## Candidat et provenance

- Branche observée : `main`.
- `HEAD` final observé pendant cette passe :
  `2b580b389319ed22dcf2ced34a86661228a3679e`.
- `origin/main` local et distant observés :
  `848fcd437805d61dde086afcf14c4bc0314a5289`.
- Deux commits locaux sont devant `origin/main` :
  `fd0ddc35c` et `2b580b389`. L'index était vide; le worktree avait 9 fichiers
  suivis modifiés et 10 éléments non suivis. Ces changements préexistants
  n'ont pas été utilisés comme candidats propres ni modifiés par ce registre.
- Le `HEAD` a avancé de `fd0ddc35c699c59f66ac42868031780922a6096c` à
  `2b580b389319ed22dcf2ced34a86661228a3679e` pendant l'investigation. La
  vérification finale porte sur le second SHA.
- Aucune campagne `FULL`, E2E, migration, publication ou déploiement n'a été
  exécutée pendant cette passe.

## Source canonique et ordre des étapes

Le plan exécutable `FULL` est construit par
[`validation-modes.mjs`](../../../scripts/ci/validation-modes.mjs) et les
checks sont définis par
[`validation-mode-foundation.mjs`](../../../scripts/ci/validation-mode-foundation.mjs).
Le plan ajoute les contrôles initiaux, le contrôle du diff indexé et l'audit
des secrets, puis les checks `FULL`. Le second `file-naming` est dédupliqué par
`addCheck`; le plan contient donc 36 checks distincts.

Le guide [`publication-command-pipeline.md`](../../development/publication-command-pipeline.md)
est un guide général des commandes; ses versions historiques retrouvées
contiennent 31 commandes numérotées. Il n'est pas la source de l'ordre des 36
checks `FULL`.

Le classeur opérationnel actif définit la file de prompts et contient des
modèles de maintenance globale et de réception qualité, mais pas un registre
numéroté de 36 étapes. Aucun identifiant `FULL-CAMPAIGN-xx` n'a été retrouvé
dans le dépôt, le classeur actif ou les issues GitHub consultées. La séquence
ci-dessous provient du plan de code canonique et de l'artefact FULL historique,
pas d'une reconstruction à partir de la mémoire.

L'indice « Semgrep étape 18 » ne correspond pas au plan canonique retrouvé :
`semgrep-architecture` est l'étape **12**; l'étape **18** est `test:scripts`.
Le JSON FULL regroupe les résultats par verdict et ne conserve pas, à lui seul,
leur ordinal; le code du plan est l'owner de cet ordre.

## Portée de la preuve FULL retrouvée

Artefact local [`c75019c102eb5325362e79138e82550301a41c58.json`](../../../artifacts/validation/full/c75019c102eb5325362e79138e82550301a41c58.json)
:

- campagne enregistrée le `2027-01-01T00:49:42.371Z`, mode `FULL`, scope
  `WORKTREE`;
- SHA demandé : `c75019c102eb5325362e79138e82550301a41c58`;
- SHA observé à la fin : `bae64dae9ccb1e459d57a3ba86c183e1261a2fab`;
- `checkoutStable: false`, `attestationStatus: NOT_ATTESTED_CHECKOUT_CHANGED`,
  verdict `FAIL`, `releaseReady: false`;
- compteurs observés : 21 `PASS`, 12 checks `FAIL`, 3 `BLOCKED`; le champ
  `failed` contient en plus `candidate: CHECKOUT_CHANGED`, qui est un échec
  d'attestation et non une 37e étape du plan;
- les tableaux conservent les IDs et verdicts, pas les sorties détaillées de
  chaque commande ni leur configuration effective. Pour les échecs simples,
  le seul diagnostic conservé est `exit 1`.

Ces résultats décrivent ce run sur `c750…`; ils ne prouvent rien sur le `HEAD`
courant `2b580b…`. Les checks effectués à la fin du run ne sont pas attestés au
SHA demandé, malgré l'égalité des empreintes de contenu enregistrées, puisque
le SHA de complétion diffère.

## Fiches des 36 checks

Pour chaque ligne, le périmètre est le monorepo du plan FULL et le scope
d'exécution est `WORKTREE`; le domaine propriétaire est indiqué dans la
colonne dédiée. Le plan ne déclare une dépendance qu'aux étapes 17 → 16 et
31 → 28; les autres checks n'ont pas de dépendance déclarée. L'environnement
exact et les versions effectives ne sont pas enregistrés dans le résumé. La
preuve commune est l'artefact ci-dessus, SHA `c750…`, avec complétion `bae64…`;
elle n'est pas attribuable au `HEAD` courant. `PASS`/`FAIL`/`BLOCKED` ci-dessous
sont les résultats du run historique, pas des résultats à date.

| # | ID et objectif selon le plan | Propriétaire (domaine) | Statut observé | Résultat et blocage établis | Action et réception attendue |
|---:|---|---|---|---|---|
| 1 | `diff-check` — vérifier le diff Git | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre seulement si le diff du candidat stable change; preuve attendue : sortie zéro sur le diff exact. |
| 2 | `file-naming` — convention des noms de fichiers | Gouvernance | FAIL | `exit 1`; finding et fichiers absents du résumé. Cause non établie. | Relever le diagnostic sur le candidat stable; corriger seulement les chemins attribués; preuve : gate ciblé PASS. |
| 3 | `path-integrity` — intégrité portable des chemins | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après tout changement de chemin; preuve : check exact candidat PASS. |
| 4 | `diff-check-staged` — vérifier le diff indexé | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si l'index change; preuve : contrôle staged PASS. |
| 5 | `security-secrets` — rechercher les secrets exposés | Sécurité | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre avant réception d'un candidat modifié; preuve : scan exact candidat PASS. |
| 6 | `root-file-hygiene` — hygiène des fichiers racine | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si l'arbre racine change; preuve : contrôle ciblé PASS. |
| 7 | `environment-contract` — contrat de configuration d'environnement | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement de configuration; preuve : contrat PASS avec configuration identifiée. |
| 8 | `documentation-governance` — gouvernance documentaire | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement de documentation/gouvernance; preuve : contrôle documentaire PASS. |
| 9 | `stack-documentation-drift` — dérive documentation/stack | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si contrat de stack ou docs changent; preuve : contrôle de dérive PASS. |
| 10 | `github-actions-security` — sécurité des workflows GitHub Actions | Sécurité | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si workflow ou politique change; preuve : audit exact candidat PASS. |
| 11 | `lockfile-policy` — politique des lockfiles | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement de dépendances; preuve : lockfile gate PASS. |
| 12 | `semgrep-architecture` — règles architecturales Semgrep | Sécurité | PASS | L'ID est dans `passed`. Le run confirme le check, sans exporter son ordinal; l'ordinal 12 vient du code. | Reprendre sur candidat stable selon la portée du plan; preuve : Semgrep architectural et fixtures PASS. |
| 13 | `security-deception` — contrat de déception sécurité | Sécurité | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement de ce contrat; preuve : gate ciblé PASS. |
| 14 | `typecheck` — typecheck Web | Web | FAIL | `exit 1`; diagnostics absents. Cause non établie. | Relancer typecheck Web ciblé au candidat stable, corriger les erreurs attribuées; preuve : typecheck PASS. |
| 15 | `lint` — ESLint Web | Web | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si les fichiers concernés changent; preuve : lint exact scope PASS. |
| 16 | `test:coverage` — suite Web complète et couverture V8 | Web | FAIL | `exit 1`; résumé ne contient ni test fautif ni rapport de couverture. | Extraire les diagnostics compatibles, puis tests Web et couverture ciblés; preuve : suite et rapport exacts PASS. |
| 17 | `quality:coverage` — ratchet de couverture Web | Qualité | BLOCKED | Dépendance `test:coverage` non réussie. | Après réception de l'étape 16, recalculer le ratchet sur la même base/candidat; preuve : rapport et ratchet compatibles PASS. |
| 18 | `test:scripts` — tests des scripts Node | Gouvernance | PASS | L'ID est dans `passed`. C'est l'étape 18 du plan. | Reprendre si scripts changent; preuve : tests scripts sur candidat stable PASS. |
| 19 | `python-tests` — tests Python | Python | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre si le scope Python change; preuve : suite Python exacte PASS. |
| 20 | `quality:top-heavy` — ratchet fichiers lourds | Qualité | FAIL | `exit 1`; findings non exportés dans le résumé. | Lire le rapport natif actuel, corriger les findings attribués sans déplacer la complexité; preuve : gate et baisse réelle PASS. |
| 21 | `quality:complexity` — ratchet complexité/longueur | Qualité | FAIL | `exit 1`; findings non exportés dans le résumé. | Requalifier chaque finding sur candidat stable; correction structurale et preuve complexity PASS. |
| 22 | `quality:dead-code` — ratchet exports et code mort | Qualité | FAIL | `exit 1`; findings non exportés dans le résumé. | Requalifier les consommateurs et findings actuels; preuve dead-code PASS sans assertions retirées. |
| 23 | `quality:duplication` — ratchet jscpd | Qualité | FAIL | `exit 1`; clones et justifications non exportés dans le résumé. | Mesurer le corpus exact, traiter clones attribués et valider les justifications; preuve duplication PASS. |
| 24 | `quality:cycles` — ratchet cycles d'import | Qualité | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement de graphe; preuve cycles exact candidat PASS. |
| 25 | `architecture-import-boundary` — graphe et frontières d'import | Gouvernance | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement d'imports; preuve frontières PASS. |
| 26 | `quality:mutation` — mutation testing | Qualité | FAIL | `exit 1`; score et mutants non présents dans cet artefact. | Relancer le périmètre mutation canonique stable; corriger survivants attribués; preuve score et scope compatibles. |
| 27 | `mobile:typecheck` — typecheck Mobile | Mobile | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement Mobile; preuve typecheck Mobile exact candidat PASS. |
| 28 | `mobile:test` — tests et couverture Mobile | Mobile | FAIL | `exit 1`; tests fautifs absents du résumé. | Lire les diagnostics; tests ciblés Mobile puis campagne workspace si nécessaire; preuve Mobile exacte PASS. |
| 29 | `mobile:security` — tests de sécurité Mobile | Sécurité | FAIL | `exit 1`; cas et diagnostics absents. Cause non établie. | Relever le diagnostic et corriger le code attribué; preuve de sécurité positive/négative PASS. |
| 30 | `mobile:lint` — ESLint Mobile | Mobile | PASS | L'ID est dans `passed`; détail non exporté. | Reprendre après changement Mobile; preuve lint exacte PASS. |
| 31 | `quality:mobile-coverage` — ratchet de couverture Mobile | Qualité | BLOCKED | Dépendance `mobile:test` non réussie. | Après réception de l'étape 28, recalculer sur la même base/candidat; preuve V8 Mobile et ratchet PASS. |
| 32 | `audit:vercel-ci` — audit Vercel CI | Externe | PASS | L'ID est dans `passed`; pas de preuve de déploiement impliquée. | Reprendre si configuration Vercel change; preuve audit CI exacte PASS. |
| 33 | `build` — build production Web | Build | PASS | L'ID est dans `passed`; cette preuve historique n'est pas pour le `HEAD` actuel. | Reprendre si le candidat stable change dans un scope build; preuve build du SHA cible PASS. |
| 34 | `test:e2e` — campagne E2E locale | E2E | FAIL (runner) / SUSPENDED, NOT_RUN (scénarios) | Le résumé porte `exit 1`; le compte rendu du run indique que la garde E2E a stoppé avant les scénarios. La politique actuelle suspend E2E jusqu'au 13 mars 2027 inclus. | Ne pas relancer dans ce lot; reprise uniquement après fin de suspension et autorisation explicite. Preuve attendue alors : campagne autorisée sur candidat stable. |
| 35 | `github-security-full` — alertes et état GitHub | Externe | FAIL | `exit 1`; source externe et diagnostic précis absents. Cause non établie. | Reprendre en lecture seule après candidat stable; preuve : rapport GitHub horodaté et SHA rattaché, tout blocage qualifié. |
| 36 | `supabase-full` — audit Supabase distant | Externe | BLOCKED | `BLOCKED_ACCESS`; aucune preuve d'accès ni d'audit complet. Pas de preuve de migration exécutée. | Reprendre par l'accès de diagnostic autorisé et en lecture seule; preuve : rapport structuré pour le candidat et projet identifiés, sans mutation. |

Les statuts des checks 1–36 proviennent des listes `passed`, `failed` et
`blocked` de l'artefact. Pour les étapes marquées `FAIL`, sauf la garde E2E,
l'artefact ne contient pas la cause racine. Aucune hypothèse de diagnostic
n'est promue en cause établie.

## SonarQube fourni et contrat de l'exporteur

Le chemin annoncé avec un sous-dossier `Nouveau dossier` n'existe pas dans
l'environnement. Le fichier
`CleanMyMap_SonarQube_15526cd6b549_2027-01-01-10-56-37.json` a été trouvé dans
le dossier parent `Downloads/plan CMM septembre/`; son SHA-256 est
`4a128b60cf5aab5440d73b080876e3cbd8d8931ca83ce845998ae90fd6609085`.
Le SHA d'analyse embarqué est
`15526cd6b5498b8e4f9472756752706458ab266f`, à 41 commits ancêtre du `HEAD`
`2b580b389319ed22dcf2ced34a86661228a3679e`. Il ne décrit donc pas le `HEAD`
actuel. Le `HEAD` diffère aussi de la référence distante et le worktree est
dirty.

Faits de l'export :

- Quality Gate `ERROR`; quatre conditions en erreur : nouvelle fiabilité `4`
  au-dessus de `1`, nouvelle sécurité `3` au-dessus de `1`, nouvelle couverture
  `0.0` sous `80`, duplication nouvelle `5.6` au-dessus de `3`.
- `issuesOpen`: `1071` annoncés, `1071` exportés, extraction déclarée complète.
- quatre métriques non rapportées : `branch_coverage`,
  `new_branch_coverage`, `sca_count_any_issue` et `sca_count_any_security`.
- `snapshotAtomic: false`; `readyForComparison: true`.
- `analysis` et `analysisAfter` concordent sur la même analyse, date et SHA;
  cela ne lie pas l'analyse au `HEAD` courant et ne rend pas atomique la collecte
  des endpoints.

Le contrat Sonar utilisé par ce fichier est désormais versionné dans
[`scripts/audits/sonarqube-export-console-chrome.js`](../../../scripts/audits/sonarqube-export-console-chrome.js)
(importé depuis `SONARQUBE export console chrome.txt`, schéma
`cleanmymap-sonarqube-export-v3`). Son SHA-256 exact est
`126e82ce56658f3d2167955ba7cabf01540711b5f0a5c610f1abf386c1e7b920`.

Usage (lecture seule, sans secret) :
1. Ouvrir le projet `maxd4_CleanmyMap` sur `https://sonarcloud.io` (ou `https://sonarqube.us`).
2. Copier le contenu intégral de `scripts/audits/sonarqube-export-console-chrome.js` dans la console DevTools du navigateur.
3. Le script effectue uniquement des `GET` same-origin (HTTPS), n'exporte ni token ni identifiant, puis télécharge `CleanMyMap_SonarQube_<sha>_<horodatage>.json` à joindre aux artefacts GitHub du même SHA.
4. Contenu exporté : métadonnées d'analyse avant/après (`analysis` / `analysisAfter`), `qualityGate`, `measures` (29 métriques core + 2 optionnelles SCA), `issuesOpen`, `issuesResolved` (plafonné à 10 000 avec `cappedAtLimit`), `hotspots`, `rules`, `completeness`, `errors` et `warnings`.

Limites connues de la version v3 :
- L'exporteur initialise `snapshotAtomic` à `false` et ne le rend jamais vrai.
- Il calcule `readyForComparison` à partir de la concordance des analyses, de la
  complétude des issues ouvertes et hotspots, de la complétude du Quality Gate et
  de `coreUnavailable === 0`; il ne vérifie pas `unreportedMetrics` ni
  `snapshotAtomic`. Le marqueur `readyForComparison` n'atteste donc ni la
  complétude de ces quatre métriques ni l'atomicité du snapshot.
- L'export capture l'état **live** de SonarQube Cloud, pas les artefacts LCOV/XML produits par la CI.
- L'export interne
  [`quality-export-projection.mjs`](../../../scripts/audits/quality-export-projection.mjs)
  porte sur les audits qualité du dépôt; ce n'est pas l'exporteur de ce JSON
  Sonar.

Pour une comparaison ultérieure, il faut un candidat stable identifié par SHA,
un export Sonar dont `analysis.sha` égale ce SHA, un export complet des métriques
requises (aucune métrique core non rapportée), les résultats de couverture et
de contrôles GitHub CI rattachés au même SHA, les empreintes des configurations
utilisées, et l'identité de l'analyse conservée avant/après collecte. Une
preuve d'atomicité doit venir du contrat API/exporteur ou d'un instantané
immuable; `readyForComparison` ne la remplace pas.

## Incohérences et ordre des blocages

1. **Forme / provenance — attestation du FULL invalide.** Le checkout a changé
   entre candidat et complétion (`c750…` → `bae64…`). Les 36 résultats ne sont
   pas une réception d'un SHA final; la correction suivante doit obtenir un
   candidat stable et des preuves détaillées par check.
2. **Forme / source — preuves détaillées incomplètes.** Le résumé ne porte pas
   les sorties/configurations des commandes en échec; leurs causes restent
   inconnues sauf dépendances nommées et accès Supabase. Il faut relier les
   rapports natifs au SHA avant de proposer des corrections de fichiers.
3. **Forme / métriques Sonar — export incomplet et non atomique.** Le fichier
   est antérieur de 41 commits au `HEAD`, `snapshotAtomic` est false et quatre
   métriques manquent malgré `readyForComparison: true`. Une nouvelle
   comparaison attend un export cohérent sur un candidat stable.
4. **Fond / qualité — échecs du run historique.** Le Quality Gate Sonar est en
   échec sur `15526…`; plusieurs checks qualité, Web et Mobile ont aussi
   `FAIL` sur `c750…`. Ces constats sont réels pour les exécutions archivées,
   mais ne prouvent pas un défaut du `HEAD` courant. Requalifier sur cible stable
   avant toute correction.
5. **Accès / externe — Supabase et GitHub.** L'audit Supabase est
   `BLOCKED_ACCESS`; l'audit GitHub est `FAIL` sans diagnostic détaillé.
   Reprise en lecture seule avec preuves horodatées et identifiants de cible.
6. **Politique — E2E.** Les scénarios restent `SUSPENDED / NOT_RUN`; ils ne
   sont pas une action de reprise dans cette passe.

## Lots de correction proposés après stabilisation

Les lots ci-dessous ne sont pas exécutés ici. L'artefact ne fournit pas assez
de diagnostics pour attribuer des fichiers exacts; les chemins sont donc des
owners probables, à confirmer par les rapports natifs du candidat repris.

| Lot | Étapes | Fichiers/owners probables | Validation ciblée | Réception |
|---|---|---|---|---|
| Web/nommage | 2, 14, 16, 17 | Sorties de `scripts/checks/check-file-naming.mjs`, diagnostics TS/Vitest Web et fichiers attribués; source exacte inconnue tant que les rapports manquent. | `npm run check:file-naming`, `npm run typecheck -w apps/web`, tests concernés, puis couverture et ratchet coverage. | Diagnostics sans finding non attribué; étapes 2/14/16 PASS et 17 PASS avec mesure même SHA/base. |
| Ratchets structurels Web | 20–23 | Fichiers issus des rapports `top-heavy`, `complexity`, `dead-code`, `duplication` et owners de justifications. | Les quatre commandes canoniques sur candidat stable; tests directs des modules touchés. | Réduction démontrée par famille, aucun nouveau finding équivalent, aucune assertion/seuil/baseline affaibli. |
| Mutation | 26 | Fichiers réellement inclus dans le rapport Stryker et configuration de son scope. | `npm run quality:mutation` avec rapports complets rattachés au candidat. | Survivants traités ou exception documentée par preuve; score mesuré et comparable. |
| Mobile | 28, 29, 31 | Résultats Vitest Mobile et tests de sécurité Mobile; le résumé ne nomme aucun fichier. | Tests Mobile et sécurité ciblés, puis `quality:mobile-coverage` après tests passants. | Étapes 28/29 PASS; couverture et ratchet 31 PASS sur le même SHA. |
| GitHub | 35 | `scripts/ci/audit-github-release.mjs` et état distant exact. | Audit en lecture seule sur candidat stable; diagnostic des API/permissions. | Rapport horodaté attaché au SHA, erreurs externes distinguées des défauts de code. |
| Supabase | 36 | `scripts/ci/audit-supabase-release.mjs` et inspections read-only autorisées. | Accès CLI/MCP en lecture seule; aucun replay mutable dans ce lot. | Rapport structuré sur projet et candidat identifiés; aucune mutation requise pour déclarer l'audit. |

## Contrôle documentaire de cette passe

- Les 36 lignes correspondent aux 36 IDs du plan FULL construit par la source
  canonique; l'échec de `candidate: CHECKOUT_CHANGED` reste une méta-attestation.
- Aucun finding n'est marqué terminé sur la seule base de ce registre.
- Aucun test, audit FULL, E2E, migration, publication ou déploiement n'a été
  exécuté pour produire cette fiche.

## Réévaluation et remédiation ciblée

Cette réévaluation a commencé sur le `HEAD` `2b580b389319ed22dcf2ced34a86661228a3679e`, avec un worktree partagé et dirty. Après publication du lot de nommage, le candidat exact est `90d9ea45905c5743f4dc85487edbe90316f1c6d9`; `origin/main` a été refetché et converge sur ce SHA. Les commandes ci-dessous qui ont lu le worktree sont `WORKTREE_LIVE`, pas une preuve d'attribution exclusive au SHA, car d'autres changements concurrents restent présents.

### Résultats courants par étape réévaluée

| Étapes | Statut observé | Preuve et portée |
|---|---|---|
| 2 — `file-naming` | PASS (lot publié) | Le finding actif visait `profiles-handle-concurrency.mjs`, désormais renommé `profiles-handle-concurrency.test.mjs`. Le scanner ignorait mal une ancienne entrée Git supprimée : il prend maintenant en compte les fichiers présents dans le worktree. `npm run check:file-naming` passe; le test ciblé des suppressions passe. Lot publié par `90d9ea45905c5743f4dc85487edbe90316f1c6d9`. |
| 14 — `typecheck` | FAIL (worktree live) | `npm run typecheck -w apps/web` échoue à `chat-message-item.tsx:219`, où `previous_handle` manque au type de profil. Le flux chat a des changements concurrents non attribués. Pas de correction dans ce lot. |
| 16 — `test:coverage` | NOT_RUN (suite complète) | Trois fichiers API précédemment signalés passent en ciblé, 71/71 tests. Cela ne prouve pas la suite Web complète ni son rapport de couverture. |
| 17 — `quality:coverage` | PENDING | La preuve de suite Web complète/coverage de l'étape 16 manque encore. |
| 20 — `quality:top-heavy` | FAIL (worktree live) | Un nouveau dépassement REVIEW : `apps/web/src/components/account/use-account-setup-controller.ts` (610 lignes); un fichier dépasse le plafond REVIEW déjà ratifié : `scripts/reports/generate-coverage-reference.mjs` (786 lignes). Quatorze fichiers dépassent leur seuil KIND. La gate ciblée du lot de nommage ne signale aucun finding bloquant attribué à ses fichiers. |
| 21 — `quality:complexity` | FAIL (worktree live) | 155 059 métriques, 276 FAIL, 408 REVIEW, 106 améliorations mesurées et un baseline stale. Les logs listent des findings de plusieurs owners, dont de nombreux fichiers Web/Mobile propres au dépôt et des changements concurrents; aucune correction globale n'est attribuée par ce scan. |
| 22 — `quality:dead-code` | PASS (worktree live) | Deux exécutions : 7 KEEP_JUSTIFIED légitimes, 45 historiques dont 38 résolus et aucun actionable, nouveau finding ou KEEP stale. |
| 23 — `quality:duplication` | FAIL (worktree live) | 18 violations de ratchet : runtime 1 clone qualifié et +1008 lignes; tests 595 nouveaux fingerprints et +2984 lignes; fixtures 2 fingerprints nouveaux; SQL tests 18 fingerprints et +266 lignes. Les rapports complets par clone doivent être rattachés avant attribution des fichiers. |
| 26 — `quality:mutation` | FAIL / attribution incomplète | Portée annoncée : `qualification.ts`, `permissions.ts`, `impact-calculators.ts`, `action-update-status.ts`; preuve `WORKTREE_LIVE_NOT_ATTRIBUTABLE`. Score 94,30 % contre 97,32 % au baseline, 15 mutants survivants et un fichier de baseline manquant. `qualification.ts` est dirty par un autre travail; le rapport ne permet pas de confirmer l'écart sur le seul HEAD. |
| 28 — `mobile:test` | PASS (worktree live) | `npm run mobile:test`: 76 fichiers, 586/586 tests. |
| 29 — `mobile:security` | PASS (worktree live) | `npm run mobile:security`: 31/31 tests. |
| 31 — `quality:mobile-coverage` | PASS (worktree live, observation) | 87,98 % statements, 81,74 % branches, 84,77 % functions, 92,84 % lines. `COVERAGE_CHANGED_LINES_STATUS: NOT_MEASURED`; la gate est `OBSERVE`, pas un ratchet enforceable. |
| 35 — `github-security-full` | PENDING | Pas relancé indépendamment; la CI de publication n'est pas un substitut à cet audit ciblé. |
| 36 — `supabase-full` | BLOCKED_ACCESS (preuve historique) | Pas de nouvel accès de diagnostic en lecture seule confirmé. Aucun replay DB n'a été exécuté. |
| 34 — `test:e2e` | SUSPENDED / NOT_RUN | Aucune exécution dans cette passe; la garde reste applicable jusqu'au 13 mars 2027 inclus, puis autorisation explicite requise. |

Les contrôles ciblés du lot publié ont passé :
`node --test scripts/ci/select-e2e-sql-plan.test.mjs scripts/ci/run-supabase-sql-proof.test.mjs scripts/checks/dead-code-policy.test.mjs` (76/76),
`node --test scripts/checks/check-file-naming.test.mjs` (13/13),
`npm run check:lot-quality -- --base-ref=2b580b389319ed22dcf2ced34a86661228a3679e --files=<11 chemins attribués>` (`PASS`; complexity 0, top-heavy 8 consultatifs, gaming 0, type-safety 0), et
`npm run quality:gaming -- --base-ref=2b580b389319ed22dcf2ced34a86661228a3679e --files=<9 fichiers analysés>` (`PASS`). Le hook pré-commit a aussi passé ses contrôles staged : workspace sentinels, secret audit (10 fichiers), historique migrations (682), syntaxe SQL (0) et whitespace.

Le commit `90d9ea45905c5743f4dc85487edbe90316f1c6d9` est publié sur `main`. À la vérification, SQL proof et script portability étaient `in_progress`; CI et Quality debt SARIF étaient `pending`. Ils ne constituent pas encore des résultats PASS.

### Prochaines actions et reprises

1. Reprendre le lot Web/chat avec son owner concurrent : corriger/valider le type `previous_handle`, puis relancer le typecheck et les tests directs du chat.
2. Sur un candidat stable sans changements non attribués, produire les diagnostics complets de la suite/coverage Web et des ratchets complexity, top-heavy, duplication et mutation. Répartir les findings par propriétaire et corriger chaque cause active sans baisser les ratchets; les exclusions historiques ne suffisent pas à laisser un finding actif.
3. Pour mutation, réparer l'absence du fichier de baseline et examiner les mutants survivants après retrait de l'ambiguïté `qualification.ts`; accepter les findings des fichiers propres uniquement s'ils se reproduisent sur le SHA exact.
4. Réexécuter `github-security-full` en lecture seule avec un rapport attribué au SHA. Obtenir l'accès diagnostic Supabase autorisé avant de reprendre l'étape 36.
5. Pour Sonar, l'exporteur reste hors dépôt et aucun owner versionné n'a été confirmé. Ne pas traiter les 1 071 findings de `15526cd6…` comme findings du nouveau HEAD. Reprise avec owner de l'exporteur, analyse sur SHA stable, métriques core complètes et preuve d'atomicité du snapshot.
6. Garder l'étape E2E suspendue jusqu'à la fin de la garde et l'autorisation explicite.
