---
name: cleanmymap-quality-audits
description: "Use for CleanMyMap quality audits, test-gap mapping, coverage policy, or selecting validated work batches by functional area."
category: repository
risk: safe
source: local
tags: "[quality, audit, dead-code, duplication, top-heavy, complexity, cycles]"
---

# Audits qualité CleanMyMap

Utiliser le runner déterministe (`artifacts/quality-audits/<SHA>/`, catalogue `scripts/audits/quality-audit-catalog.mjs`) plutôt qu'un protocole ad hoc. Contrat : [testing-quality-audits.md](../../../documentation/development/testing-quality-audits.md) ; réception : [testing-quality-coverage.md](../../../documentation/development/testing-quality-coverage.md).

## Commandes canoniques

```bash
npm run audit:quality -- dead-code|duplication|top-heavy|complexity|cycles|all|coverage-duplication
npm run audit:quality -- coverage --scope=web
npm run audit:quality -- <profil> --scope=<runtime> --json
npm run quality:scope -- complexity-top-heavy --dir=<dossier>
```

Profils : `all`, `architecture`, `code`, `testing`, `debt`, `integrity`, `documentation`, `ui`, `changed`, `complexity-top-heavy`. Ce dernier mesure complexity/functionLength et top-heavy sur la même sélection; utiliser `--dir`, `--files`, `--scope`, `--base-ref` ou `--changed`. Sélecteurs communs : `--files`, `--dir`, `--scope`, `--base-ref`, `--changed`, `--measure`. Si `attentionRequired: false`, ne pas refaire d'analyse exhaustive ; analyser uniquement les deltas/décisions manquantes (sans confondre `PASS` et absence de dette historique).

## Protocole par lot

- **Clôture** : toujours ajouter explicitement `--strict` à l’audit de clôture ; un résultat `PARTIAL` ou `NOT_MEASURED` doit sortir avec un code non nul. Ne pas lire `policy=PASS` d’un producteur `informational` comme une absence de dette active : consulter ses findings, sa politique est `NOT_APPLICABLE`. Pour vérifier ou clôturer top-heavy, utiliser `npm run quality:top-heavy` ou `node scripts/checks/check-top-heavy-files.mjs --enforce` ; ne jamais omettre `--enforce`.

- **Avant** : identifier SHA, provenance, persistance des findings (actifs, résolus, justifiés, informatifs, périmés, non mesurés), cause racine commune, invariants, owners et tests.
- **Pendant** : corriger par responsabilité cohérente (pas de remplacement massif aveugle), valider et publier progressivement en `MAIN-ONLY / MULTI-WRITER COORDONNÉ`.
- **Après** : comparer avant/après (numérateurs/dénominateurs par fichier) sur périmètres compatibles, vérifier régressions et audits connexes, contrôler `npm run check:reception` et `npm run audit:quality -- coverage-duplication`. Après publication, consulter la CI du SHA publié et attribuer causalement tout échec.

## Déficits de tests par zone (offline)

```bash
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --zones --index=<quality-index.json> --json
npm run report:quality-index -- --query --index=<quality-index.json> --audit=<audit> --origin=new --page=1 --limit=25
```

Lire d'abord `## Synthèse exécutive` de `quality-index--<runId>--summary.md` (< 5 000 tokens), puis filtrer en streaming (`--audit`, `--category`, `--runtime`, `--domain`, `--file`, `--dir`, `--function`, `--severity`, `--status`, `--origin=new|historical`, `--group`, `--with-relations`, `--view=...`, `--zone=<id>`). Une page tronquée n'est jamais exhaustive. Mesure Web explicite : `--measure --base-ref=<SHA>` sur une zone unique ; ne pas grouper des fichiers sans responsabilité commune.

## Règles par famille

- **Dead-code** : vérifier consommateurs directs/indirects (imports dynamiques, ré-exports, CI, scripts, registres, baselines, fixtures, tests, docs) et classer `DELETE_PROVEN`, `INTERNALIZE`, `MIGRATE`, `RESTORE_FUNCTIONALITY` ou `KEEP_JUSTIFIED`.
- **Duplication** : analyser par famille de responsabilité (pas fingerprint par fingerprint) ; ne mutualiser que des invariants réellement communs.
- **Top-heavy** : `REVIEW_REQUIRED` est un signal, pas une obligation de split ; pas de changement mobile dans un lot web non demandé.
- **Complexity / cycles** : traiter uniquement violations, stale baselines ou deltas ; réduire la complexité globale (pas juste la métrique locale).

## Interdictions

- Aucune duplication artificielle, faux consommateur/test, wrapper/barrel factice, cast non démontré, assertion non-null injustifiée, `catch` silencieux ou suppression de scénario négatif/concurrence.
- Ne pas déplacer une dette, relancer un moteur hors runner, modifier baseline/seuil/exclusion/grâce/fingerprint en audit read-only, ni présenter une preuve absente/partielle/périmée comme un succès (respecter la suspension V8).
- Ne pas transformer les artefacts en source de vérité ; `FULL` reste réservé à une demande explicite d'audit global.
