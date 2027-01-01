# Audit des mesures de couverture — référence 2027-01-01

**Nature :** `AUDIT / SNAPSHOT` — photographie descriptive, sans modification de politique.
**SHA mesuré :** `cc13be33af941de45795e4e0d0681b39182a176f`
**SHA de publication :** le commit Git qui contient cette photographie est vérifié par le compte rendu final ; il est distinct du SHA mesuré lorsque le document est ajouté après la mesure.

## Résumé exécutif

États de provenance vérifiés par le générateur : web=EVIDENCE_UNVERIFIED, node=NOT_AVAILABLE, mobile=EVIDENCE_UNVERIFIED, python=EVIDENCE_UNVERIFIED. Les compteurs décrivent la mesure fournie par le rapport de chaque scope ; pour Web, le type et la méthode décrivent la portée de la campagne, séparément de la preuve de publication. La preuve de publication Web peut rester ciblée sur les fichiers instrumentables du candidat, même lorsque le rapport source vient d'une campagne globale. Un scope n'est marqué 'CI_EXACT_SHA' qu'après validation de la preuve, de l'identité du candidat, des empreintes des rapports consommés et des validateurs canoniques. Les observations instrumentées locales non attestées restent sous `observed` (`OBSERVED_NOT_ATTESTED`). Les preuves PostgreSQL, RLS, RPC, concurrence, Clerk réel et device natif ne sont pas exécutées par cette photographie.

Aucun seuil n'est activé : toutes les familles restent `OBSERVE`. Les domaines sans cible canonique restent `NO_TARGET_DEFINED` ou `RISK_CLASSIFICATION_REQUIRED`.

## Mesures par scope

| Scope | Type de mesure | Preuve de publication | Provenance | Statut observation | Origine campagne | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| web | GLOBAL | UNVERIFIED | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED | UNATTESTED_WORKTREE | 269/427 — 63.00 % | 406/665 — 61.05 % | 65/119 — 54.62 % | 240/362 — 66.30 % |
| node | NOT_RUN | NOT_AVAILABLE | NOT_AVAILABLE | BLOCKED | NOT_RUN | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED |
| mobile | GLOBAL | NOT_APPLICABLE | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED | UNATTESTED_WORKTREE | 4152/4719 — 87.98 % | 3330/4074 — 81.74 % | 1163/1372 — 84.77 % | 3514/3785 — 92.84 % |
| python | GLOBAL | NOT_APPLICABLE | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED | CURRENT_SHA_RUN | NOT_MEASURED | 640/786 — 81.42 % | NOT_MEASURED | 3047/3324 — 91.67 % |

## Exécution des campagnes et comparaison

| Scope | Commande | Résultat observé | Détail |
| --- | --- | --- | --- |
| Web | `npm run test:coverage -- --measure --base-ref=cc13be33af941de45795e4e0d0681b39182a176f` | FAIL | 15 865/15 903 tests passés ; 37 échecs dans 12 suites, 1 ignoré. Le journal conservé relève 22 ReferenceError « scoreMethod is not defined » dans 3 suites ; les 15 autres sont des divergences d'assertions, de source, de statut HTTP ou de parsing JSON. Cause racine non établie. |
| Node | `npm run test:coverage:node -- --measure` | BLOCKED | Processus actif environ 12 minutes sans récapitulatif ni rapport récent, puis interrompu. Aucun diagnostic ou journal détaillé conservé. Les rapports du 23 décembre sont exclus faute d'identité du candidat. |
| Mobile | `npm run mobile:coverage -- --measure` | PASS | 76 fichiers de tests, 581 tests passés ; observation locale conservée sans attestation CI exacte. |
| Python | `npm run test:coverage:python -- --measure` | PASS | Python 3.14.3, 171 tests passés ; observation locale conservée sans attestation CI exacte. |

Comparaison avec le 27 novembre 2026 : aucune variation en points n'est calculée. Les jeux de fichiers instrumentés diffèrent pour Web, Mobile et Python ; Node ne dispose pas de mesure actuelle. Les observations locales restent distinctes d'une preuve CI exacte.

Le run CI `53074559600` est terminé avec succès; les jobs `web-tests`, `web-coverage`, `node-coverage` ont été ignorés et n'attestent aucune mesure V8.

## Seuils et politique

- Empreinte politique : `232e68be2f75b59a91986cca486e89f297f21542605e872551b6d3c68b41c596` ; empreinte risques : `178c7ac4faa204019ce62d46b643beccf56144581bf263ac6c18bfe0645eb6c7`.
- Empreintes de scope : Web `f39357edc99c09ae1903eac2ca0cf8aacb64d390d82656b3f3f18135f37412b1`, Mobile `e50eeed2bae7b1dc71b65b93e00a5a710c451d2427cc65938c640fbd1dd9c3bd`.
- Web security : 90/85/90/90 ; business : 85/80/85/85 ; api-persistence : 85/80/85/85 (S/B/F/L).
- Web ui-presentational : `NO_TARGET_DEFINED` ; Web unclassified : `RISK_CLASSIFICATION_REQUIRED` ; Web new-code-non-critical : non mesuré car aucun préfixe n'est qualifié.
- Mobile, Node et Python : `NO_TARGET_DEFINED` dans la politique actuelle.
- Toutes les entrées de `COVERAGE_ENFORCEMENT_POLICY` sont `OBSERVE`; aucune activation `ENFORCE` n'est proposée comme effective.

## Familles Web

| Famille | Fichiers | Statements | Branches | Functions | Lines | Écart S/B/F/L (pp) | Unités S/B/F/L | Objectif | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
| security | 0 | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | — / — / — / — | — / — / — / — | statements 90% (min 90%), lines 90% (min 90%), branches 80% (min 80%), functions 90% (min 90%) | NOT_MEASURED |
| business | 10 | 269/427 — 63.00 % | 406/665 — 61.05 % | 65/119 — 54.62 % | 240/362 — 66.30 % | 17.00 / 8.95 / 25.38 / 13.70 | 73 / 60 / 31 / 50 | statements 80% (min 80%), lines 80% (min 80%), branches 70% (min 70%), functions 80% (min 80%) | OBSERVE |
| api-persistence | 0 | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | — / — / — / — | — / — / — / — | statements 80% (min 80%), lines 80% (min 80%), branches 70% (min 70%), functions 80% (min 80%) | NOT_MEASURED |
| ui-presentational | 0 | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | — / — / — / — | — / — / — / — | statements 70% (min 70%), lines 70% (min 70%), branches 70% (min 70%), functions 70% (min 70%) | NOT_MEASURED |
| new-code-non-critical | 0 | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | — / — / — / — | — / — / — / — | statements 70% (min 70%), lines 70% (min 70%), branches 70% (min 70%), functions 70% (min 70%) | NOT_MEASURED |
| unclassified | 0 | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | NOT_MEASURED | — / — / — / — | — / — / — / — | statements 70% (min 70%), lines 70% (min 70%), branches 70% (min 70%), functions 70% (min 70%) | RISK_CLASSIFICATION_REQUIRED |

## Top 50 — plus grands deltas

Le détail exhaustif est dans le JSON lié. Les deltas sont calculés sur les compteurs exacts, jamais sur les pourcentages arrondis.

| Rang | Scope | Famille | Fichier | Delta max pp | Unités additionnelles max |
| ---: | --- | --- | --- | ---: | ---: |
| 1 | web | business | `apps/web/src/components/actions/actions-map-canvas-state.ts` | 80.00 | 32 |
| 2 | web | business | `apps/web/src/components/actions/actions-map-canvas-model.ts` | 80.00 | 17 |
| 3 | web | business | `apps/web/src/components/actions/map/filters/actions-map-display-mode.ts` | 36.67 | 3 |
| 4 | web | business | `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts` | 28.28 | 18 |
| 5 | web | business | `apps/web/src/components/actions/actions-map-canvas-view.tsx` | 24.00 | 13 |
| 6 | web | business | `apps/web/src/components/actions/map/layers/map-layers.shared.ts` | 22.86 | 6 |
| 7 | web | business | `apps/web/src/components/actions/actions-map-table.tsx` | 18.89 | 4 |
| 8 | web | business | `apps/web/src/components/actions/map-marker-categories.ts` | 17.93 | 20 |

## Top 50 — plus grand volume manquant

Lignes et branches sont affichées séparément ; elles ne sont pas additionnées entre métriques.

| Rang | Scope | Famille | Fichier | Lignes à couvrir | Branches à couvrir |
| ---: | --- | --- | --- | ---: | ---: |
| 1 | web | business | `apps/web/src/components/actions/actions-map-canvas-state.ts` | 27 | 13 |
| 2 | web | business | `apps/web/src/components/actions/map-marker-categories.ts` | 16 | 10 |
| 3 | web | business | `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts` | 11 | 18 |
| 4 | web | business | `apps/web/src/components/actions/actions-map-canvas-model.ts` | 8 | 17 |
| 5 | web | business | `apps/web/src/components/actions/map/layers/map-layers.shared.ts` | 4 | 6 |
| 6 | web | business | `apps/web/src/components/actions/map/filters/actions-map-display-mode.ts` | 1 | 3 |
| 7 | web | business | `apps/web/src/components/actions/actions-map-canvas-view.tsx` | 0 | 13 |

## Branches critiques non couvertes

Les lignes ci-dessous sont des points de branchement instrumentés non couverts dans les familles Web classées security, api-persistence ou business. Elles sont des priorités de test, pas une interprétation automatique de l'intention métier.

- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:101`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:109`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:111`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:112`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:120`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:121`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:127`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:128`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:136`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:147`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:149`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:153`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:156`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:157`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:160`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:165`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:189`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:226`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:232`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:233`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:237`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:240`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:246`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:381`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:382`
- `business` — `apps/web/src/components/actions/actions-map-canvas-view.tsx:402`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:66`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:71`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:72`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:73`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:77`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:78`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:79`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:83`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:84`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:85`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:111`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:137`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:143`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:187`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:190`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:265`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:266`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:270`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:276`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:279`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:285`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:290`
- `business` — `apps/web/src/components/actions/map/layers/map-layers-shape-item-model.ts:291`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:106`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:139`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:167`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:168`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:169`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:179`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:183`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:188`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:190`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:204`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:206`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:207`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:208`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:215`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:217`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:221`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:235`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:236`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:238`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:241`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:244`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:255`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:258`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:261`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:271`
- `business` — `apps/web/src/components/actions/map-marker-categories.ts:273`
- `business` — `apps/web/src/components/actions/actions-map-canvas-model.ts:23`
- `business` — `apps/web/src/components/actions/actions-map-canvas-model.ts:24`
- `business` — `apps/web/src/components/actions/actions-map-canvas-model.ts:26`
- `business` — `apps/web/src/components/actions/actions-map-canvas-model.ts:31`
- `business` — `apps/web/src/components/actions/actions-map-canvas-model.ts:34`

## Provenance et divergences d'empreintes

| Scope | Type de mesure | Méthode | Fichiers instrumentés | Origine campagne | SHA preuve | Divergences d'empreintes |
| --- | --- | --- | ---: | --- | --- | --- |
| web | GLOBAL | vitest-full | 10 | UNATTESTED_WORKTREE | `N/A` | Aucune divergence |
| node | NOT_RUN | not-run | N/A | NOT_RUN | `N/A` | Aucune divergence |
| mobile | GLOBAL | scope-wide report | N/A | UNATTESTED_WORKTREE | `N/A` | Aucune divergence |
| python | GLOBAL | scope-wide report | N/A | CURRENT_SHA_RUN | `cc13be33af941de45795e4e0d0681b39182a176f` | Aucune divergence |

## Instrumentation et artefacts

- Web : Vitest `4.1.12` avec `@vitest/coverage-v8` `4.1.12` (V8), résumé JSON et LCOV.
- Mobile : Vitest `4.1.12` avec `@vitest/coverage-v8` `4.1.12` (V8), résumé JSON et LCOV.
- Node/scripts : `c8` `12.0.0`, résumé JSON et LCOV.
- Python : `coverage.py` `7.16.2` et `pytest` `9.1.1`, rapport Cobertura ; statements/functions ne sont pas exposés par ce producteur.
- Les empreintes des rapports source et des preuves sont conservées dans l'artefact JSON ; elles ne valent pas à elles seules une preuve d'intégration externe.

## Producteurs et preuves

| Producteur | Commande | Résultat | Niveau de preuve | Limite |
| --- | --- | --- | --- | --- |
| Web | `npm run test:coverage` puis `npm run quality:coverage` | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED / EVIDENCE_UNVERIFIED | publication et rapports consommés vérifiés lorsque l'état est CI_EXACT_SHA |
| Mobile | `npm run quality:mobile-coverage` | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED / EVIDENCE_UNVERIFIED | preuve d'intégration absente si le scope reste non attesté |
| Node/scripts | `npm run test:coverage:node` | BLOCKED | BLOCKED / NOT_AVAILABLE | pas de cible canonique ; le rapport couvre le périmètre réel du producteur |
| Python | `npm run test:coverage:python` | EVIDENCE_UNVERIFIED | OBSERVED_NOT_ATTESTED / EVIDENCE_UNVERIFIED | aucune preuve CI exacte si le scope reste non attesté |
| PostgreSQL/Supabase | workflow `e2e-supabase-ephemeral` | NOT_EXECUTED | DB_SEMANTICS_NOT_EXECUTED | exécution PostgreSQL non effectuée dans cette photographie |
| E2E/natif/Clerk réel | workflows et appareils | NOT_MEASURED | NOT_MEASURED | non requis pour produire les rapports de couverture code |

## Méthode, limites et verdict

Les compteurs par fichier sont conservés dans `coverage-reference-2027-01-01.json`, avec le type de mesure (`GLOBAL`, `TARGETED` ou `UNKNOWN`), la méthode, les empreintes sources et les déficits. Pour Web, les métriques du rapport et le sous-ensemble ciblé utilisé pour la preuve de publication sont indiqués séparément. Les mesures attestées (`metrics` / `CI_EXACT_SHA`) restent distinctes des observations locales non attestées (`observed` / `OBSERVED_NOT_ATTESTED`).

**STOP CONDITION : PARTIELLE (attestation CI absente).** Les données JSON et les tableaux Markdown sont générés à partir de la même structure `reference`. Aucun faux PASS ni changement de baseline, seuil, exclusion ou politique n'a été introduit.

Artefact structuré : [`coverage-reference-2027-01-01.json`](coverage-reference-2027-01-01.json).
