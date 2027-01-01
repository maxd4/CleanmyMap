# Audits opérationnels

Ce dossier contient des audits, diagnostics et photographies techniques liés à
l'exploitation de CleanMyMap.

Ces documents sont des **preuves contextualisées**, pas des contrats `CURRENT`.
Ils peuvent contenir des chemins, compteurs, probabilités, priorités ou états
qui étaient vrais au moment de l'audit mais qui ne doivent pas être appliqués
comme règles actuelles sans vérification du code et des sources canoniques.

## Règles

- conserver le contenu historique d'un audit lors d'un simple reclassement ;
- ne pas moderniser ses chemins ou conclusions uniquement pour les aligner sur
  l'état présent ;
- ne pas utiliser un audit comme source de vérité pour une règle durable ;
- lorsqu'une conclusion devient une règle durable, la documenter dans la source
  `CURRENT` du domaine puis laisser l'audit comme preuve de contexte ;
- les rapports entièrement générés et reproductibles doivent vivre sous
  `artifacts/`, pas dans ce dossier.

## Baseline SonarQube Cloud

[`CleanMyMap_SonarQube_Bilan_2026-10-13.md`](CleanMyMap_SonarQube_Bilan_2026-10-13.md)
conserve le premier snapshot SonarQube Cloud du projet
[`maxd4_CleanmyMap`](https://sonarcloud.io/project/overview?id=maxd4_CleanmyMap).
Il s'agit d'une preuve historique `SNAPSHOT / AUDIT`, liée à un SHA et à une
date d'analyse précis, et non d'un état `CURRENT` de `main`.

La configuration reproductible actuelle est portée par
[`sonar-project.properties`](../../../sonar-project.properties) et le workflow
manuel [`sonarqube-manual.yml`](../../../.github/workflows/sonarqube-manual.yml).
Le workflow est déclenchable uniquement par `workflow_dispatch`, analyse la
référence sélectionnée dans GitHub, installe d'abord le lockfile avec `npm ci`,
puis transmet uniquement le secret GitHub `SONAR_TOKEN` au scanner. Il ne se
lance ni sur `push` ni sur `pull_request`.

Le projet SonarQube Cloud doit exister sous la clé `maxd4_CleanmyMap`, et le
secret de dépôt ou d'organisation `SONAR_TOKEN` doit être configuré dans GitHub
avant la première exécution. Le workflow ne crée pas le projet, ne modifie pas
les réglages SonarQube Cloud et ne déclenche pas d'analyse depuis le checkout
local.

Les sources JS/TS/Python et les tests sont classés dans
`sonar-project.properties`; les inclusions de tests retirent automatiquement
ces fichiers du périmètre source afin de conserver une classification
disjointe. Les trois `tsconfig.json` existants sont réutilisés tels quels et
les extensions npm sont résolues par les dépendances installées par `npm ci`.
Les exclusions explicites se limitent aux dépendances et artefacts générés,
pas aux sources métier, à la couverture ou à la duplication.

La méthode canonique de qualification et de comparaison avant/après se trouve
dans [`repo-quality-rules.md`](../../development/repo-quality-rules.md).
Elle distingue SonarQube des audits internes, CodeQL, Semgrep et des tests,
et interdit de traiter un finding statique comme une preuve autonome
d'exploitabilité. Aucun rapport « après » n'est créé avant une nouvelle
analyse SonarQube réelle ; la couverture reste `NON MESURÉE` tant qu'un
rapport LCOV n'est pas produit puis déclaré explicitement dans la configuration
de l'analyse.

## Registre FULL-CAMPAIGN-36

[`FULL-CAMPAIGN-36-register-2027-01-01.md`](./FULL-CAMPAIGN-36-register-2027-01-01.md)
réconcilie l'ordre canonique du plan `FULL` avec le dernier artefact de campagne
retrouvé, qualifie l'échec d'attestation du candidat et consigne les limites du
snapshot SonarQube associé. Il s'agit d'un audit contextualisé : aucune de ses
étapes n'est déclarée terminée pour le `HEAD` courant.

## Sources courantes associées

Les règles et procédures actuelles restent dans les documents canoniques de
`documentation/operations/`, `documentation/database/`,
`documentation/security/` et `documentation/architecture/` selon la
responsabilité concernée.

## Bilans d'exécution des prompts liés aux PR

[`pr-prompt-execution-bilans-2026-10-14.md`](./pr-prompt-execution-bilans-2026-10-14.md)
conserve le snapshot des quatre lots PR exécutés les 13–14 octobre 2026.
Chaque entrée relie le prompt, la décision, le SHA, les validations locales,
les workflows distants et les limites de preuve. Ce registre est un audit
contextualisé : il ne remplace pas la PR, le code courant, les règles de
gouvernance ou une preuve de production.

## Index des preuves historiques

| Famille | Dossiers/fichiers représentatifs | Contrat CURRENT à consulter |
|---|---|---|
| SonarQube/SonarCloud | `CleanMyMap_SonarQube_*.md`, `CleanMyMap_SonarCloud_*.md` | [Règles qualité](../../development/repo-quality-rules.md), config et CI |
| Incidents de sécurité/concurrence | `audit-securite-zero-day-*.md`, `audit-race-conditions-*.md` | [Sécurité](../../security/README.md) et tests des frontières concernées |
| Vercel, invocations et quotas | `vercel-*.md` | [Coûts](../platform-cost-governance.md), [déploiement](../runbook-deploiement.md) |
| Supabase — données et actualisation | `supabase-refresh-strategy-audit.md` | [Données](../../architecture/data-governance.md), [DB](../../database/README.md) |
| Supabase — validation éphémère CI | `supabase-ephemeral-validation-2026-11-14.md` | [Plateformes de test](../../development/testing-platforms.md), [guide de tests](../../development/TESTING.md) |
| Agents et performance locale | `codex-execution-latency-*.md`, `local-workspace-performance-*.md` | Gouvernance racine et [tests](../../development/TESTING.md) |
| Conformité numérique (LCEN, RGPD, CNIL, DSA, RGAA) | [`../../legal/audit-conformite-numerique-2026-12-30.md`](../../legal/audit-conformite-numerique-2026-12-30.md) (`AUDIT`, en cours de correction) | [Juridique](../../legal/README.md), [Sécurité](../../security/README.md) |
| Parcours et interactions | `validation-transverse-interactions-2026-08-29.md` | Code, tests et fiche route CURRENT concernés |

Toute récupération de preuve doit identifier sa date, son SHA, sa méthode et ses limites avant d'en tirer une recommandation. Ne jamais agréger des chiffres issus de périodes incompatibles en inventaire CURRENT ni réécrire un audit historique uniquement pour moderniser ses chemins.

## Audit transversal du dépôt et des réglages GitHub

[Audit du 26 novembre 2026](./github-repository-audit-2026-11-26.md) :
observation du dépôt, des rulesets, des workflows et des contrôles de release.
Il s'agit d'une preuve datée, non d'un registre permanent de tâches. Les
contrats actuels restent chez leurs propriétaires.

## Références de couverture — 1er janvier et 27 novembre 2026

- **Référence du 1er janvier 2027** — [Audit des mesures de couverture](./coverage-reference-2027-01-01.md), matrice JSON [`coverage-reference-2027-01-01.json`](./coverage-reference-2027-01-01.json) : Web `GLOBAL` / publication `UNVERIFIED` avec campagne `FAIL`, Node `BLOCKED` sans métriques ni fichiers hérités, Mobile (103 fichiers) et Python (44 fichiers) observés localement sans attestation CI exacte.
- **Référence du 27 novembre 2026** — [Audit global de couverture](./coverage-reference-2026-11-27.md), matrice JSON [`coverage-reference-2026-11-27.json`](./coverage-reference-2026-11-27.json) : photographie cohérente Markdown/JSON séparant mesures attestées et observations locales `OBSERVED_NOT_ATTESTED`, avec qualification des divergences d'empreintes et origine de campagne (snapshots antérieurs `2026-10-26`, `2026-10-31` et `2026-11-26` conservés).
- [`module-test-metrics.json`](./module-test-metrics.json) : métriques par domaine métier (schéma v4), ratios tests/runtime, exhaustivité, qualité des preuves et duplication `jscpd`.

## Historique du diplôme universitaire

- [Ateliers DU](./ateliers_DU.md) : backlog historique, à requalifier avant toute exécution.
- [Journal d'impact DU](./journal_impact_DU.md) : provenance des arbitrages et ajouts de code historiques, non preuve CURRENT.
