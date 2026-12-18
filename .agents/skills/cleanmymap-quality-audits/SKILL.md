---
name: cleanmymap-quality-audits
description: "Use for CleanMyMap quality audits, test-gap mapping, coverage policy, or selecting validated work batches by functional area."
category: repository
risk: safe
source: local
tags: "[quality, audit, dead-code, duplication, top-heavy, complexity, cycles]"
---

# CleanMyMap — audits qualité

## But

Utiliser le runner déterministe du dépôt au lieu de reconstruire un protocole d'audit dans un long prompt.

## Commandes canoniques

```bash
npm run audit:quality -- dead-code
npm run audit:quality -- duplication
npm run audit:quality -- top-heavy
npm run audit:quality -- complexity
npm run audit:quality -- cycles
npm run audit:quality -- all
npm run audit:quality -- coverage-duplication
npm run audit:quality -- coverage --scope=web
```

Les artefacts régénérables sont produits sous :

```text
artifacts/quality-audits/<SHA>/
```

Le catalogue `scripts/audits/quality-audit-catalog.mjs` définit les producteurs,
leurs dépendances et les profils `all`, `architecture`, `code`, `testing`,
`debt`, `integrity`, `documentation`, `ui` et `changed`. Utiliser
`npm run audit:quality -- <profil> --scope=<runtime> --json` pour une
projection structurée. Les sélecteurs `--files`, `--base-ref` et `--changed`
permettent de limiter la sélection. Vérifier la provenance et le périmètre
des politiques avant d'interpréter les findings. `--measure` autorise les
mesures ciblées de couverture et duplication. La mutation garde sa campagne
spécialisée. Voir [le contrat des audits](../../../documentation/development/testing-quality-audits.md).
Ne pas lancer une seconde mesure lorsqu'un producteur a déjà fourni une
preuve compatible ; un rapport absent ou déclaratif ne vaut pas attestation.

## Règle principale

```text
runner déterministe
→ artefacts liés au SHA
→ attentionRequired ?
   ├─ false : ne pas refaire une analyse exhaustive
   └─ true  : analyser uniquement les deltas ou décisions manquantes
```

`attentionRequired: false` (ou un `PASS`) ne signifie pas automatiquement « aucune dette historique » ; inversement, un signal informatif ne justifie pas automatiquement une modification.

## Protocole par lot de correction

Applicable à tous les audits (`documentation/development/testing-quality-audits.md`), en préservant autonomie des agents, validation proportionnée et workflow `MAIN-ONLY / MULTI-WRITER COORDONNÉ` :

- **Avant le lot** : identifier SHA courant et provenance des rapports ; vérifier la persistance des findings historiques ; distinguer actifs, résolus, justifiés, informatifs, périmés et non mesurés ; croiser les audits par cause racine commune ; identifier invariants métier, owners canoniques, dépendances et tests.
- **Pendant le lot** : corriger par responsabilité cohérente (jamais par ordre arbitraire des findings) ; éviter les modifications concurrentes sur contrats communs ; valider progressivement et publier les lots indépendants conformes ; interdire les remplacements automatisés massifs sans vérification locale ; préserver les corrections acquises et éviter les campagnes redondantes.
- **Après le lot** : comparer les compteurs avant/après (numérateurs/dénominateurs par fichier) et contrôler les audits connexes ; vérifier références résiduelles et régressions fonctionnelles ; ne pas confondre pagination exhaustive d'une projection et exhaustivité des données sources ; vérifier que les findings disparus correspondent à des corrections réelles ; contrôler la réception conjointe couverture et duplication via `npm run check:reception` et `npm run audit:quality -- coverage-duplication` ([`testing-quality-coverage.md`](../../../documentation/development/testing-quality-coverage.md)) ; conserver les preuves compatibles et signaler les blocages restants.

## Déficits de tests par zone

Après un audit coverage/architecture, générer l'index offline et consulter
seulement les rapports déjà présents :

```bash
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --zones --index=<quality-index.json> --json
npm run report:quality-index -- --query --index=<quality-index.json> --audit=<audit> --origin=new --page=1 --limit=25
```

Pour exploiter un audit `all` sans saturer le contexte :
1. Lire d'abord la section `## Synthèse exécutive` de `quality-index--<runId>--summary.md` (< 5 000 tokens).
2. Utiliser `npm run report:quality-index -- --query --index=<quality-index.json> ...` en streaming pour filtrer par `--audit`, `--category`, `--runtime`, `--domain`, `--file`, `--dir`, `--function`, `--severity`, `--status`, `--origin=new|historical`, `--group`, `--with-relations`, `--view=findings|files|groups|relations|coverage|testability|maintainability|evolution` (`--page`, `--limit`, `--json`). Une page tronquée n'est jamais présentée comme exhaustive.

Filtrer par runtime/domaine/sous-domaine ou demander une seule zone avec
`--zone=<id>`. Cette consultation ne lance aucun test et aucune mesure. Un
chantier de tests doit traiter une zone fonctionnelle cohérente, lire les
contrats et déficits, identifier les scénarios métier absents, ajouter des
tests comportementaux, mesurer volontairement cette zone, comparer avant/après
et publier le lot attribué. Une mesure Web explicite utilise
`--measure --base-ref=<SHA>` avec une zone unique ; le runner lié au candidat
sélectionne ses tests consommateurs et garde le gate désactivé pendant la
suspension V8. Les groupes multi-couches ne sont formés que par un test direct
commun dans le graphe. Les dépendances partagées sont rapportées séparément.
Ne pas grouper des fichiers sans responsabilité commune pour augmenter un
pourcentage.

## Dead-code

Ne pas transformer un finding Knip en suppression automatique. Avant toute
suppression, internalisation ou déplacement, vérifier consommateurs directs et
indirects (imports dynamiques, ré-exports, workflows CI, scripts, registres de
gouvernance, baselines, fixtures, tests, documentation) et mettre à jour toute
référence obsolète. Si une revue est requise, respecter les classifications
canoniques de `AGENTS.md` :

```text
DELETE_PROVEN
INTERNALIZE
MIGRATE
RESTORE_FUNCTIONALITY
KEEP_JUSTIFIED
```

## Duplication

Analyser les clones par **famille de responsabilité**, jamais fingerprint par fingerprint si le même invariant est en jeu. Ne mutualiser que des responsabilités et invariants réellement communs (jamais une simple ressemblance syntaxique) et ne jamais remplacer une duplication locale par une abstraction plus complexe que le problème initial. Respecter les qualifications et priorités de `AGENTS.md`.

## Top-heavy

- `REVIEW_REQUIRED` est un signal, pas une décision de split.
- Une décision architecturale déjà acquise n'est pas à refaire sans delta pertinent.
- La proximité au seuil est informative, pas une décision.
- Aucun changement mobile dans un lot web hors demande explicite.

## Complexity et cycles

Traiter uniquement les violations, stale baselines ou deltas réellement signalés. Ne pas réinventer des seuils ni relever une baseline pour rendre le résultat vert. Tout refactoring issu d'un audit doit réduire la complexité globale (jamais seulement la métrique du fichier ou de la fonction mesurée), après vérification des propriétaires canoniques et abstractions existantes, et évaluation des effets sur performance, couplage, testabilité et lisibilité.

## Interdictions

- ne pas dupliquer constantes, formules, identifiants de version ou contrats pour
  satisfaire un analyseur, ni créer de consommateurs ou tests artificiels pour
  rendre un export utilisé (un faux positif démontré se traite par réglage ciblé
  du détecteur ou justification canonique) ;
- ne pas déplacer une dette vers un autre fichier ou une autre catégorie d'audit,
  ni accumuler des centaines de modifications transversales sans découpage et
  validation progressive par responsabilité et risque ;
- ne pas pratiquer de découpage artificiel pour réduire seulement le nombre de
  lignes ou la complexité d'une fonction, ni multiplier barrels, façades,
  wrappers, paramètres booléens ou niveaux d'indirection au détriment des
  frontières métier, dépendances orientées, contrats publics et runtimes Web/Mobile ;
- ne pas introduire de conversions de types non démontrées, assertions non-null
  injustifiées, `catch` silencieux ni parallélisation d'opérations dépendantes ;
  poser des tests de caractérisation proportionnés avant un refactoring à risque
  peu couvert, et distinguer correction structurelle et anomalie métier
  découverte (identifiée et traitée explicitement) ;
- ne pas introduire de tests sans assertion comportementale pertinente, mocks
  neutralisant le comportement à vérifier, snapshots actualisés sans analyse
  des différences, suppression de scénarios négatifs/limites/erreurs/concurrence,
  exclusions d'instrumentation masquant une couverture insuffisante, directives
  de désactivation/casts/contournements pour satisfaire un analyseur,
  modification d'identités/fingerprints pour contourner un ratchet, ni
  transformation d'une preuve absente, périmée ou partielle en succès ;
- exiger une comparaison avant/après sur périmètres et configurations
  compatibles, vérifier les nouveaux findings dans les audits connexes et
  distinguer dette résolue, dette déplacée, finding reclassé, exception
  justifiée (mécanismes canoniques) et mesure devenue indisponible, en
  respectant la suspension V8 : aucune amélioration de métrique ne peut être
  présentée comme un progrès sans preuve correspondante ;
- ne pas relancer le même moteur hors runner pour fabriquer un second rapport ;
- ne pas modifier baseline, seuil, grâce, exclusion ou justification pendant un audit read-only ;
- ne pas transformer les artefacts en nouvelle source de vérité ;
- garder l'audit borné aux deltas et zones concernés ; `FULL` est réservé à
  une demande explicite d'audit global et ne conditionne pas une fonctionnalité
  ni une publication Git ordinaire. Après publication d'un lot d'audit, vérifier
  les résultats CI du SHA publié et attribuer causalement toute régression par
  comparaison au parent ou à une référence compatible.
