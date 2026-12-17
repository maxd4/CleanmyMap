# Couverture runtime et SonarQube

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — qualité et couverture.

## Couverture runtime et ratchet

La couverture est mesurée par le provider officiel V8 correspondant à la
version de Vitest installée (`@vitest/coverage-v8@4.1.12`). La commande :

```bash
npm run test:coverage
```

exécute la suite Vitest Web complète et produit le résumé JSON ignoré par Git
dans `apps/web/coverage/coverage-summary.json`, ainsi qu'une preuve liée au
candidat dans `apps/web/coverage/coverage-evidence.json`. Cette preuve contient
l'empreinte du candidat Git, de la configuration Vitest/coverage et de
l'environnement pertinent ; elle n'est réutilisable que si tous ces éléments
convergent. Le périmètre instrumenté est
le runtime testable sous `apps/web/src`. Les tests, déclarations `.d.ts`,
fichiers générés, les fichiers de types purs explicitement référencés dans la
configuration Vitest et les conventions d'entrée App Router Next (`page`,
`layout`, `loading`, `error`, `not-found`, `robots`, `sitemap`, `template`,
`default`, etc.) sont exclus. Les routes API et les modules métier restent
inclus ; aucune exclusion n'est motivée par une couverture faible.

Le Mobile dispose d'un producteur Vitest indépendant :

```bash
npm run quality:mobile-coverage
```

Il produit `apps/mobile/coverage/coverage-summary.json`, son LCOV et sa
preuve `coverage-evidence.json` avec `scope: mobile`. Les agrégations et
préparations SonarQube consomment les rapports Web et Mobile séparément ; il
n'existe pas de couverture monorepo déduite par addition des deux résumés.
Une preuve est réutilisable uniquement pour le même SHA, la même configuration
et le même scope. `generate-module-test-metrics.mjs` applique la même règle aux
deux scopes et classe une observation non attestée sans la convertir en PASS.

Les producteurs Node et Python disposent également d'un mode de mesure
informative ciblée ou complète pendant la suspension (`--measure`), sans
réactiver de gate bloquant la publication :

```bash
npm run test:coverage:node -- --measure
npm run mobile:coverage -- --measure
npm run test:coverage:python -- --measure
```

## Politique ciblée de couverture runtime et objectifs de réception

La politique canonique de `scripts/checks/coverage-policy.mjs` impose les
seuils par fichier créé ou modifié dans le diff exact du candidat. La mesure
historique globale conserve son statut actuel et n'active pas ces seuils sur
tout le stock ancien.

### Objectifs Web (`COVERAGE_RISK_FAMILIES`)

| Famille primaire | Instructions / lignes | Branches | Fonctions |
| --- | ---: | ---: | ---: |
| Sécurité (`security`) | 90 % | 80 % | 90 % |
| Métier (`business`) | 80 % | 70 % | 80 % |
| API et persistance (`api-persistence`) | 80 % | 70 % | 80 % |
| UI présentative et autres modules (`ui-presentational`, `new-code-non-critical`, `unclassified`) | 70 % | 70 % | 70 % |

### Objectifs Node et Python (`NODE_PYTHON_RISK_FAMILIES`)

| Catégorie | Statements | Lines | Functions | Branches |
| --- | ---: | ---: | ---: | ---: |
| Sécurité, AuthZ, intégrité des données et preuves (`security-authz-integrity`) | 90 % | 90 % | 90 % | 80 % |
| CI, migrations, publication et gates critiques (`ci-migrations-publication`) | 90 % | 90 % | 90 % | 80 % |
| Métier, API et persistance (`business-api-persistence`) | 80 % | 80 % | 80 % | 70 % |
| Autres modules Node et Python (`other-node-python`) | 80 % | 80 % | 80 % | 75 % |
| UI présentative (`ui-presentational`) | 70 % | 70 % | 70 % | 70 % |

Pour Python (`maintenance/python/coverage.xml`, format Cobertura), seules les
métriques `lines` et `branches` sont publiées par l'outil : `statements` et
`functions` restent explicitement `NOT_MEASURED` (`COBERTURA_METRIC_NOT_PUBLISHED`)
sans bloquer la réception lorsque `lines` et `branches` respectent la cible.
Mobile conserve ses seuils existants (`80 %` sur les quatre métriques).

Les seuils s'appliquent à chacune des métriques applicables : statements,
lignes, fonctions et branches. Aucun taux moyen ou domaine agrégé ne compense
un fichier insuffisant. La cible nominale reste l'objectif qualité. Le gate
ciblé par fichier accepte une tolérance maximale de 5 points de pourcentage sous
chaque cible nominale, indépendamment pour chaque métrique ; un tel résultat est
affiché `PASS_WITH_TOLERANCE` avec le détail des métriques concernées. Un écart
supérieur à 5 points échoue et interdit la réception (`PARTIEL`). Cette
tolérance n'est appliquée qu'une fois au gate par fichier, ne se cumule pas avec
d'autres marges et ne constitue jamais un objectif nominal. Elle ne dispense
jamais de tests comportementaux des invariants critiques de sécurité,
d'autorisation, d'intégrité des données et de persistance, ni de preuves
PostgreSQL/RLS, concurrence ou E2E lorsqu'elles sont applicables. Les tests
artificiels, mocks neutralisant le comportement contrôlé, assertions
tautologiques ou faibles, et changements opportunistes des cibles nominales,
baselines, exclusions ou dénominateurs sont interdits.

## Boucle obligatoire de développement, tests discriminants et réception runtime

<a id="corrections-runtime-apres-revue-de-commits"></a>

Cette politique universelle s'applique à ChatGPT, Codex, Gemini et à tous les
agents intervenant sur CleanMyMap pour **toute création ou modification runtime**
(y compris un prompt correctif rédigé après revue de commits). Les corrections
exclusivement documentaires restent exemptées de tests runtime artificiels.

### Distinction publication / réception

`COVERAGE_ENFORCEMENT_SUSPENDED` reste à `true` et la suspension E2E actuelle
(`scripts/ci/e2e-campaign-policy.mjs`) est conservée : aucun gate global ne
bloque la publication Git (`git commit`, `npm run publish:main`). En revanche,
**il est interdit de déclarer `TERMINÉ` ou `réceptionné` un lot runtime dont les
objectifs de tests ciblés par fichier, les scénarios comportementaux et les
preuves discriminantes ne sont pas atteints**. Les corrections conformes sont
publiées progressivement, mais le verdict reste `PARTIEL` tant que la réception
reste insatisfaite. Une simple progression de couverture ne permet jamais de
clôturer un lot.

### Boucle obligatoire

Pour chaque création ou modification runtime :

1. Identifier les owners, consommateurs directs et indirects, dépendances et
   invariants concernés.
2. Mesurer la couverture et la duplication initiales sur le périmètre attribué
   (`npm run audit:quality -- coverage-duplication`).
3. Cartographier tous les chemins pertinents, fonctions, conditions, branches et
   transitions.
4. Construire une matrice des scénarios attendus.
5. Ajouter les tests comportementaux positifs, négatifs, limites, erreurs,
   permissions, concurrence, idempotence et persistance applicables (sans
   introduire de nouveaux tests strictement identiques).
6. Couvrir également les chemins préexistants insuffisamment testés dans le
   périmètre directement concerné.
7. Exécuter les véritables points d'entrée et vérifier les contrats entre
   modules, scripts, workflows et services (pour Supabase : preuves
   PostgreSQL, pgTAP, RLS et concurrence sur environnements éphémères).
8. Mesurer la couverture et la duplication finales sur le périmètre attribué,
   traiter les duplications significatives dans les fichiers modifiés ou
   justifier les répétitions intentionnelles conservées, et poursuivre les
   ajouts jusqu'à atteindre les objectifs. La dette historique hors périmètre
   ne bloque pas une correction indépendante.

### Objectifs d'amélioration de la duplication (distincts des seuils bloquants)

- `runtime` : maintenir puis réduire progressivement sous **1 %** ;
- `tests` : atteindre moins de **3 %** ;
- `fixtures/data` : éviter toute régression injustifiée (`0` nouveau clone).

Ces objectifs d'amélioration orientent la trajectoire qualité sans remplacer les
seuils bloquants du ratchet canonique. Toute modification artificielle des
seuils, exclusions, baselines, assertions ou classifications est interdite.

Ne jamais s'arrêter au seul test de reproduction du défaut initial. Toute
exception résiduelle nécessite une justification précise et un arbitrage
explicite du propriétaire (`ownerApprovedBy` + `approvalRef`). Une mesure
indisponible reste `NOT_MEASURED`, jamais `PASS`.

### Qualité discriminante des tests

Pour chaque correction critique, démontrer que les tests détectent réellement le
défaut corrigé, par caractérisation avant/après ou mutation ciblée lorsque
possible (en réutilisant l'outillage existant `scripts/checks/check-mutation.mjs`
sans lancer de campagne globale systématique). Ne fixer aucun quota minimal de
tests ou de lignes de tests : privilégier la protection effective des
comportements.

### Contrôle automatique de réception (`npm run check:reception`)

Le contrôle `npm run check:reception` (`scripts/checks/check-reception.mjs` et
`scripts/checks/reception-gate.mjs`) vérifie automatiquement :

- les fichiers sous cible (refusant une couverture insuffisante malgré une
  progression, sans compensation par moyenne globale) ;
- les fichiers instrumentables omis par rapport au diff candidat ;
- les preuves périmées ou rattachées à un autre SHA candidat ;
- les métriques manquantes (`NOT_MEASURED` refusé, hors métriques Cobertura
  non publiées pour Python) ;
- les scénarios critiques non validés et preuves discriminantes manquantes (chaque
  preuve d'exécution exige un artefact vérifié rattaché au SHA candidat exact et
  portant un résultat effectif `PASS` / `exitCode: 0`, sans assimiler une
  commande déclarée à une preuve indépendante) ;
- les exceptions non autorisées (refusées sans arbitrage explicite) ;
- la duplication via les rapports attestés (`--coverage-duplication-report` ou
  `duplication`) : refus en cas de nouveaux clones injustifiés, de nouveaux tests
  strictement identiques, de duplications significatives non traitées dans les
  fichiers modifiés, de preuve absente ou périmée, de rapport `JSCPD_SCOPED_RUN`
  non rattaché au `candidateTreeSha` exact du candidat (`candidateTreeVerified`),
  ou de métriques/politique manipulées (sans bloquer sur la dette historique
  hors périmètre).

Ce contrôle est informatif pour la publication et **ne doit jamais devenir un
hook bloquant le push**.

Les exigences de réception ci-dessus sont normatives ; la présence d'un
contrôle automatique ne garantit pas encore qu'il vérifie toutes ses preuves.
Au SHA `80507611`, les chemins déclaratifs du CLI, la qualification des
exceptions et la validation de certains rapports conjoints ne suffisent pas
à établir une attestation indépendante. Le verdict automatique seul ne
dispense donc pas de la revue des preuves.

#### Durcissement de la réception conjointe (PLAN)

La réception doit être vérifiable indépendamment du JSON soumis. Lier le
diff attribué à un parent et un candidat vérifiés ; refuser une base absente,
arbitraire ou un périmètre artificiellement réduit. Sélectionner également les
tests modifiés et les changements non instrumentables pertinents pour la
duplication. Les suppressions et renommages conservent leur traçabilité.
Une absence de fichier applicable ou de métrique ne vaut pas PASS.

Réutiliser les producteurs et validateurs d'artefacts existants : vérifier
les SHA/arbre, hashes, empreintes de politiques, versions, sélections effectives,
résultats d'exécution et rapports sources. Une projection conjointe doit
dériver ses données des rapports validés, et non leur substituer des valeurs
déclarées. Le résultat d'un scan jscpd, son ratchet et sa réception de lot
sont des états distincts ; les fingerprints sont qualifiés dans leur catégorie
et sur les occurrences pertinentes.

Les métriques avant/après proviennent de références compatibles et sont
rapportées par fichier sans compensation globale. Un dénominateur nul doit
être prouvé par le rapport instrumenté ; une métrique non publiée (notamment
Cobertura) est distinguée d'une absence de mesure. La tolérance de couverture
reste distincte de l'atteinte nominale et d'un arbitrage propriétaire.
Les scénarios et preuves discriminantes sont liés à une exécution réelle.
Une approbation propriétaire doit provenir d'une source indépendante du rapport
soumis et couvrir le fichier, la métrique et l'écart exacts.

Tester la CLI et les producteurs avec des rapports fabriqués, des fichiers
omis, des preuves incompatibles, des approbations inventées et des métriques
invalides, ainsi qu'avec un rapport effectivement produit et vérifié.
La détection de tests identiques suit le contrat structurel décrit dans
[Duplication et structure](./testing-quality-structure.md).
Aucun nouveau hook de publication ni levée de suspension n'est introduit.
Les critères d'acceptation restent ceux de la boucle obligatoire ci-dessus.

#### Classification de risque actuelle (CURRENT)

L'implémentation attribue chaque fichier Web instrumentable à un owner primaire
déterministe : sécurité d'abord, puis API/persistance, métier, UI explicitement
présentative, les chemins explicitement qualifiés non critiques, ou
`unclassified` lorsque la qualification manque. Les règles sont ordonnées dans
le moteur unique ; un fichier peut correspondre à plusieurs préfixes
historiques, mais une seule famille de risque reçoit ses métriques.
Les routes `src/app/api/**` restent donc dans la mesure et sont attribuées à
`api-persistence`, sauf les routes d'account qui relèvent prioritairement de la
sécurité. La projection historique `persistence` conserve son préfixe API pour
ne pas invalider la baseline actuelle ; elle reste une vue informative de
compatibilité et ne doit pas être additionnée aux familles de risque.
La vue historique `actions` peut conserver son préfixe large
`src/components/actions/` pour la compatibilité des baselines. Dans le moteur
de risque, ce préfixe qualifie explicitement les composants du workflow métier
des actions ; cette qualification est une attribution de responsabilité par
préfixe, pas une preuve détaillée indépendante pour chaque fichier. Les règles
plus spécifiques et l'ordre de priorité restent la source de l'attribution
primaire.

Les propriétaires sensibles connus sont explicitement qualifiés dans le moteur,
notamment le fournisseur de jetons Clerk/Supabase, les contrats runtime Chat,
la gestion des rôles d'administration, le langage d'autorisation serveur, la
préparation métier SPOGOMI et la transition de modération. Les primitives
`src/lib/time/civil-date.ts` et `src/lib/time/utc-runtime.ts` relèvent du
métier ; le répertoire `src/lib/time/` n'est donc pas qualifié globalement en
UI. Les services communautaires de pagination et de lecture sont attribués à
`api-persistence`, tandis que la similarité relève de `business` selon leurs
responsabilités exécutées.

Les fichiers instrumentables non reconnus par une règle explicite restent
dans `unclassified` et reçoivent le seuil générique de 70 % sur les quatre
métriques. Ils ne sont ni omis ni traités comme non concernés.

## Cartographie fonctionnelle des déficits

Le rapport `coverage-final.json` (Istanbul, produit par V8/Vitest) complète le
résumé et LCOV avec les compteurs et positions exacts des statements,
fonctions et branches. Le rapport brut est lié par SHA-256 à
`coverage-evidence.json` (schema 4) ; un rapport non attesté ou périmé ne
fournit pas de localisations exploitables. Les statements ne sont jamais
déduits des lignes. La valeur `0 %` reste distincte d'une métrique
indisponible, d'un fichier absent du rapport, d'une preuve non vérifiée ou
d'une preuve périmée.

Le quality index réutilise le graphe d'import architectural pour l'inventaire
`runtime > domaine > sous-domaine > fichier > symbole/bloc`. Les compteurs
agrégés sont additionnés avant le calcul du pourcentage. Les responsabilités
Web et Mobile restent séparées ; les cibles Web proviennent de
`coverage-policy.mjs`, et Mobile conserve sa politique globale indépendante.
Un test direct commun à plusieurs fichiers apparaît comme groupe de contrat
avec ses participants. Une dépendance partagée reste une dépendance et ne
devient pas membre de chaque zone. Les relations ambiguës demeurent des
relations, sans fusion de domaine inférée.
Le catalogue expose aussi `testAttribution` : `COMPLETE` exige un graphe
architectural vérifié pour le SHA de l'index et sans import interne non résolu ;
`INCOMPLETE` et `UNVERIFIED` signifient qu'une liste vide de consommateurs ne
prouve pas l'absence de tests. La mesure volontaire exécute toujours le
sélecteur Vitest réel et échoue explicitement si aucun test consommateur ne
peut être exécuté.

L'index qualité complet reste une projection des cinq rapports de gate, des
rapports auxiliaires présents et de l'agrégat `all`. Son contrat de complétude
ne change pas. Pour découvrir les zones sans exécuter `audit:quality all`, le
producteur autonome réutilise l'inventaire Git, le graphe architectural exact
et les rapports de couverture frais disponibles :

```bash
npm run report:quality-index -- --catalog --sha=<SHA> --output=artifacts/coverage-publication/<SHA>/web/zone-catalog.json --runtime=web
```

Le catalogue expose les provenances `inventory`, `architecture` et `coverage`.
Une source absente ou non vérifiée reste explicitement indisponible ; les
métriques sans rapport frais sont `NOT_MEASURED` et ne sont jamais reconstruites
à partir d'un rapport partiel. Le catalogue est informatif et n'est pas un
index qualité exhaustif.

Après avoir produit un audit qualité qui inclut `coverage` et `architecture`,
générer l'index offline complet puis consulter son catalogue sans lancer Vitest :

```bash
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --zones --index=artifacts/quality-audits/<SHA>/quality-index--<runId>--index.json --json
npm run report:quality-index -- --zones --index=<index.json> --runtime=web --domain=components --subdomain=actions --zone=web:components:actions
```

Une mesure volontaire ciblée est explicite et uniquement disponible pour le
runtime Web. Elle vérifie l'index exact par rapport à `HEAD`, exige un
arbre candidat propre, sélectionne les fichiers instrumentables de cette seule
zone et exécute les tests consommateurs `vitest related`. Le fichier `--index`
peut désigner soit l'index qualité complet, soit le catalogue autonome produit
ci-dessus. Pour préserver un checkout partagé, lancer la mesure dans la matérialisation `DYNAMIC_CANDIDATE`
du SHA exact. Le rapport V8 frais, le manifeste des tests réellement exécutés
et `observation.json` sont alors conservés sous
`artifacts/coverage-publication/<SHA>/web/zone-observations/<id>/`. Cette
observation reste informative et n'exécute pas le gate de publication :

```bash
npm run report:quality-index -- --zones --index=<index.json> --zone=web:components:actions --measure --base-ref=<SHA-complet>
```

Cette observation volontaire ne change pas `COVERAGE_ENFORCEMENT_SUSPENDED`.
La consultation ne déclenche aucune mesure ; après une mesure, relancer
l'audit `coverage` et générer un nouvel index pour comparer les compteurs au
même SHA et aux mêmes fichiers. Les domaines du graphe décrivent une
classification architecturale existante, pas une preuve autonome de contrat
métier ; les groupes de contrat ne sont fusionnés que lorsque le graphe
montre un consommateur de test direct commun.
Les fichiers non instrumentables restent documentés par le périmètre technique
existant : tests et `__tests__`, déclarations `.d.ts`, fichiers générés, points
d'entrée App Router (`page`, `layout`, `loading`, `error`, `not-found`,
`robots`, `sitemap`, `template`, `default`) et fichiers de types purs
explicitement listés. Un fichier n'est jamais exclu pour cause de faible
couverture.

La photographie exhaustive la plus récente, générée depuis les rapports
locaux disponibles et conservant les limites de provenance (observations non attestées
`EVIDENCE_UNVERIFIED` / `OBSERVED_NOT_ATTESTED`), est publiée dans l'[audit de
référence de couverture du 27 novembre 2026](../operations/audits/coverage-reference-2026-11-27.md),
avec sa [matrice structurée par fichier](../operations/audits/coverage-reference-2026-11-27.json)
et les métriques par module dans [`module-test-metrics.json`](../operations/audits/module-test-metrics.json).
Les photographies historiques antérieures restent conservées à titre de
référence ([26 octobre 2026](../operations/audits/coverage-reference-2026-10-26.md),
[matrice 26 octobre 2026](../operations/audits/coverage-reference-2026-10-26.json) et
[26 novembre 2026](../operations/audits/coverage-reference-2026-11-26.md)).
Cet audit est un `SNAPSHOT` descriptif : il ne remplace ni cette politique, ni
les baselines, ni une décision d'activation `ENFORCE`.

Cette évolution incrémente l'empreinte de classification risque. Les rapports
Web existants deviennent donc incompatibles jusqu'à une nouvelle mesure fiable,
tandis que les baselines historiques et leurs domaines de compatibilité restent
inchangés ; aucune baseline n'est relevée ou remplacée par ce correctif.

### Classification P2-A — photographie du 27 octobre 2026

La campagne P2-A a rejoué le classificateur canonique sur les 2 326 fichiers
Web du snapshot `coverage-reference-2026-10-26.json`, dont 1 445 étaient
`unclassified`. Les owners démontrés par les matrices de traçabilité, les
contrats sécurité et les modules runtime ont été ajoutés dans l'ordre
`security > api-persistence > business > ui-presentational`. Le résultat de la
reclassification est :

| Famille primaire | Fichiers après reclassification | Origine principalement qualifiée |
| --- | ---: | --- |
| `security` | 356 | chat, notifications, identité/account, admin, analytics, observabilité et langage d'autorisation |
| `api-persistence` | 366 | services serveur, adapters externes, stores, modules de données et lecture des rapports communautaires |
| `business` | 1 439 | actions, gamification, learning, SPOGOMI, rapports, pilotage, rubriques métier, dates et similarité |
| `ui-presentational` | 165 | navigation, contenu, formatage, documentation et surfaces sans effet métier |
| `unclassified` | 0 | aucune décision résiduelle dans ce snapshot |

Les 1 445 fichiers initialement non classifiés reçoivent désormais une famille
primaire ; aucun fichier n'est supprimé du corpus instrumentable et aucun
fichier n'est compté dans deux familles. Les quatre décisions démontrées sont
`domain-language.ts` → `security`, `civil-date.ts` → `business`,
`report-events.ts` → `api-persistence` et `feedback-similarity.ts` →
`business`.

Cette reclassification change l'attribution et l'empreinte
(`3c341077b40b736da099a047d87ba85dc6f668c0444f6021a5d1307410574bcd`) ; elle
ne constitue pas un gain de couverture. Le snapshot historique du 26 octobre
reste inchangé. Une couverture Web complète doit être régénérée sur le SHA
exact du candidat après cette évolution de l'empreinte ; un rapport WORKTREE
ou antérieur à cette reclassification ne constitue pas cette preuve.

### Photographie mesurée du 31 octobre 2026 — cible 80 %

La mesure ci-dessous est rattachée au candidat
`e99974f003c62def97073732f5591eaac69ba19d`, avec la méthode canonique et les
rapports ignorés par Git. Le rapport d'audit reproductible est
`artifacts/quality-audits/e99974f003c62def97073732f5591eaac69ba19d/coverage--7c71b018-4ba8-4a98-b2db-da6b4aef554f--report.json` ; son résumé est
dans le même répertoire. Le moteur utilisé est
`scripts/checks/check-coverage-insights.mjs`, invoqué par
`npm run audit:quality -- coverage` ; aucun calcul de couverture monorepo n'est
effectué. Les pourcentages sont calculés sur les compteurs `covered / total` et
affichés à deux décimales ; le minimum supplémentaire est
`max(0, ceil(0,80 × total) - covered)`.

| Périmètre | Métrique | Couvert / total | Mesure | Écart à 80 % | Minimum supplémentaire | Preuve |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Web | statements | 57 744 / 72 991 | 79,11 % | -0,89 pt | 649 | `MEASURED` |
| Web | branches | 51 753 / 75 651 | 68,41 % | -11,59 pt | 8 768 | `MEASURED` |
| Web | functions | 15 295 / 19 722 | 77,55 % | -2,45 pt | 483 | `MEASURED` |
| Web | lines | 53 202 / 65 078 | 81,75 % | +1,75 pt | 0 | `MEASURED` |
| Mobile | statements | 1 769 / 1 942 | 91,09 % | +11,09 pt | 0 | `MEASURED` |
| Mobile | branches | 1 152 / 1 342 | 85,84 % | +5,84 pt | 0 | `MEASURED` |
| Mobile | functions | 555 / 656 | 84,60 % | +4,60 pt | 0 | `MEASURED` |
| Mobile | lines | 1 500 / 1 557 | 96,34 % | +16,34 pt | 0 | `MEASURED` |
| Node | statements | 42 969 / 62 630 | 68,61 % | -11,39 pt | 7 135 | `DIAGNOSTIC_ONLY` |
| Node | branches | 11 288 / 14 438 | 78,18 % | -1,82 pt | 263 | `DIAGNOSTIC_ONLY` |
| Node | functions | 2 026 / 2 553 | 79,36 % | -0,64 pt | 17 | `DIAGNOSTIC_ONLY` |
| Node | lines | 42 969 / 62 630 | 68,61 % | -11,39 pt | 7 135 | `DIAGNOSTIC_ONLY` |
| Python | statements | — | `NOT_MEASURED` | — | — | Cobertura ne mesure pas cette métrique |
| Python | branches | 562 / 766 | 73,37 % | -6,63 pt | 51 | `MEASURED` |
| Python | functions | — | `NOT_MEASURED` | — | — | Cobertura ne publie pas cette métrique |
| Python | lines | 2 451 / 2 883 | 85,02 % | +5,02 pt | 0 | `MEASURED` |

Les compteurs Mobile proviennent de `apps/mobile/coverage/coverage-summary.json`;
le provider affiche `96,33 %` pour les lignes, tandis que le ratio exact
`1 500 / 1 557` arrondi à deux décimales donne `96,34 %`. Node a produit
`scripts/coverage/coverage-summary.json`, mais `npm run test:coverage:node` a
échoué sur trois contrats (`check-complexity-policy.test.mjs` deux fois et
`generate-modularity-radar.test.mjs` une fois) : aucun rapport Node n'est donc
attesté pour ce candidat et ses compteurs ne doivent pas être utilisés comme
preuve d'intégration. Python a exécuté `137` tests et a produit
`maintenance/python/coverage.xml`. Les preuves Web, Mobile et Python sont sous
`artifacts/coverage-publication/<SHA>/<scope>/`.

La suite Web exacte a exécuté `1 590` fichiers de test (`1` ignoré), soit
`9 339` tests (`1` ignoré), avec `npm run test:coverage -w apps/web`. Elle a
été exécutée après le commit Vercel `f664ed0d1`; les commits ultérieurs jusqu'à
`e99974f` ne modifient que `scripts/checks/duplication-justifications.json`.
La preuve finale a donc été recalculée et attestée pour `e99974f`, sans
réutiliser un rapport Web d'un autre périmètre instrumenté. L'audit global reste
`MIXED` tant que Node ne possède pas de preuve publiée.

#### Déficits Web observés par fichier

Le rapport d'audit contient la liste exhaustive des `2 405` fichiers Web, les
compteurs par métrique, les fonctions `FN/FNDA` issues du LCOV et les lignes de
branches non couvertes. Les premiers fichiers sous 80 %, classés par taux
croissant, sont :

| Métrique | Fichier | Domaine | Couvert / total | Taux | Non couvert | Indications LCOV / branches |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Branches | `components/sections/rubriques/promotion-request-form.tsx` | `business` | 0 / 92 | 0 % | 92 | lignes 42, 53, 55, 60, 65, 86, 90, 95, 98, 100, 103, 115, 119, 123, 125, 142, 148, 164, 168, 173, 211, 215, 220, 231, 249, 252, 260, 267, 270, 278, 290, 301, 312, 315, 318, 323, 331, 341, 348, 350, 353, 360, 370 |
| Branches | `components/sections/rubriques/trash-spotter-section.tsx` | `business` | 0 / 84 | 0 % | 84 | lignes 18, 19, 20, 23, 26, 27, 31, 32, 39 |
| Branches | `components/chat/hooks/use-chat-shell-sidebar.ts` | `security` | 0 / 72 | 0 % | 72 | lignes 65, 77, 79–84, 113, 117, 123, 144, 146–151, 155, 157, 159, 167–174, 180–186, 190–191 |
| Functions | `components/admin/creator-inbox-panel.tsx` | `security` | 0 / 28 | 0 % | 28 | `FNDA:0` pour les 28 fonctions du fichier |
| Functions | `components/account/account-settings-editor.view.tsx` | `security` | 0 / 23 | 0 % | 23 | `FNDA:0` pour les 23 fonctions du fichier |
| Statements | `components/chat/hooks/use-chat-state.ts` | `security` | 0 / 50 | 0 % | 50 | LCOV `DA` non exécutées |
| Lines | `components/profil/use-impact-profile-actions.ts` | `security` | 0 / 39 | 0 % | 39 | LCOV `DA` non exécutées |

Les noms de fonctions non exécutées restent ceux du LCOV, notamment
`requestPublish`, `cancelPublication` et `confirmPublish` dans
`use-before-action-workflow.ts`, `parseGeoJsonPolygon`, `parseGeoJsonMultiLine`
et `downloadBlob` dans `actions-map-export.utils.ts`, ainsi que
`useChatShellSidebar` dans `use-chat-shell-sidebar.ts`. Les lignes de branches
et fonctions de tous les autres fichiers sont dans le rapport d'audit et dans
`apps/web/coverage/lcov.info`; aucune liste partielle ci-dessus ne remplace
l'inventaire exhaustif.

#### Classement du potentiel de traitement

Ce classement est déterministe : branches non couvertes décroissantes, puis
fonctions non couvertes, statements, lines et chemin. Il mesure un volume
observé, pas un gain de test garanti.

| Rang | Fichier | Domaine | Branches non couvertes | Fonctions non couvertes | Scénarios comportementaux à préparer |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | `components/sections/rubriques/promotion-request-form.tsx` | `business` | 92 | 16 | validation, rôles, soumission, erreurs et reprise |
| 2 | `components/sections/rubriques/trash-spotter-section.tsx` | `business` | 84 | 6 | états vide, données invalides, urgence et affichage |
| 3 | `lib/actions/action-buddy.ts` | `business` | 81 | 2 | AuthZ, projection privée, conflits et erreurs DB |
| 4 | `components/sections/rubriques/rejoindre-une-action.past-actions.tsx` | `business` | 80 | 10 | historique, pagination, claim et erreurs |
| 5 | `components/sections/rubriques/community/action-needs-panel.tsx` | `business` | 79 | 11 | projection publique/privée, cache, états et absence de données |
| 6 | `components/actions/map/export/actions-map-export.utils.ts` | `business` | 79 | 6 | GeoJSON polygon/multiline, données vides et téléchargement |
| 7 | `lib/pdf-export/simple-pdf-primitives.ts` | `business` | 74 | 22 | nombres, métadonnées, couleurs et entrées malformées |
| 8 | `components/chat/hooks/use-chat-shell-sidebar.ts` | `security` | 72 | 8 | AuthN/AuthZ, sélection, chargement, reprise et effets |
| 9 | `components/actions/action-declaration/before/use-before-action-workflow.ts` | `business` | 71 | 11 | pré-actions, publication, annulation et transitions |
| 10 | `components/spogomi/spogomi-admission-request-card.tsx` | `business` | 70 | 24 | modération, rôles, soumission, annulation et erreurs |

#### Plan de campagnes vers 80 %

Les campagnes sont ordonnées par risque et responsabilité, en priorisant les
contrats AuthN/AuthZ, API/persistance, modération et géométrie avant la UI
présentative. Les gains et les déficits résiduels après campagne sont
`NON MESURÉS` : ils devront être recalculés après l'exécution des tests ; aucun
gain prévisionnel n'est déduit du volume de lignes.

| Priorité | Campagne indépendante | Périmètre / invariants | Preuve attendue | Gain et résidu |
| ---: | --- | --- | --- | --- |
| P0 | Sécurité et frontières privées | `use-chat-shell-*`, account, creator inbox, `app-errors`, routes API ; AuthN/AuthZ, erreurs 4xx/5xx, no-store et absence de fuite | tests comportementaux Web + routes HTTP | `NON MESURÉ` jusqu'au run |
| P1 | Actions et soumission | formulaire de promotion, action-buddy, past-actions, before workflow ; rôles actifs, transitions, idempotence, erreurs de persistance | tests composant/API et fixtures canoniques | `NON MESURÉ` jusqu'au run |
| P1 | Cartographie et exports | `actions-map-export.utils`, map-feed et géométrie ; topologie, GeoJSON, données absentes et export | tests de contrat et intégration locale | `NON MESURÉ` jusqu'au run |
| P1 | SPOGOMI et modération | admission card/panels, review/closure/import routes ; autorisation, transitions et refus | tests HTTP/route + contrats de service | `NON MESURÉ` jusqu'au run |
| P2 | Communauté et apprentissage | action-needs, trash-spotter, quiz, gamification ; projections, états vides et branches de contenu | tests comportementaux ciblés | `NON MESURÉ` jusqu'au run |
| P3 | UI présentative | navigation ribbon/theme, feedback callout et composants sans effet métier | tests de rendu/interaction, sans déplacer les seuils métier | `NON MESURÉ` jusqu'au run |

Après chaque campagne, le même producteur et le même moteur doivent être
rejoués ; l'acceptation est le compteur exact `covered / total`, la preuve
candidate du même SHA, zéro test échoué et le recalcul indépendant des quatre
métriques. Une couverture Vitest ne constitue toujours pas une preuve
`EXECUTED_DB_CONTRACT` pour PostgreSQL/RLS/RPC/triggers, ni une preuve Clerk,
production ou d'intégration SonarQube Cloud.

Les métriques globales Web, mobile, Node et Python restent des indicateurs de
suivi ; cette politique ne crée aucun objectif global obligatoire de 70 % ou
80 %, et ne remplace aucune baseline sans nouvelle mesure fiable ratifiée.
Pour Supabase SQL, RLS, RPC et triggers, la couverture Vitest de lignes n'est
pas une preuve : les invariants critiques exigent un `EXECUTED_DB_CONTRACT`
réel, conformément aux niveaux de preuve de `TESTING.md`. En l'absence de cette
exécution, le compte rendu doit conserver `DB_SEMANTICS_NOT_EXECUTED`.

## Exécution substantielle des macro-lots de couverture

Cette section s'applique à tout lot de couverture qui vise plusieurs fonctions,
routes, services, propriétaires runtime ou invariants métier. Elle ne transforme
pas une correction locale en campagne globale. Pour les prompts correctifs après
revue de commits, la portée ciblée définie dans « Corrections runtime après revue
de commits » s'applique aussi lorsqu'une seule régression a déclenché le travail.
Les changements exclusivement documentaires restent hors de ce périmètre.

### Matrice d'acceptation obligatoire

Avant la première modification, le lot établit une matrice bornée, à partir du
`main` réellement inspecté, des instructions de dépôt applicables, des contrats `CURRENT`
et des tests existants. Pour chaque objectif ou invariant retenu, la matrice
contient au minimum :

| Champ | Contenu attendu |
| --- | --- |
| Objectif / invariant | propriété métier ou technique à démontrer |
| Owner runtime | fichier ou module canonique qui prend la décision |
| Preuve existante | tests, assertions et niveau de preuve réellement exécuté |
| Lacune | scénario absent, assertion trop faible ou branche non exercée |
| Risque | impact sécurité, données, métier, concurrence ou confidentialité |
| Validation | suite ciblée, mesure, contrat PostgreSQL ou autre preuve requise |

La présence d'un fichier de test ne vaut pas couverture comportementale : la
matrice examine les assertions, les effets observables et les chemins réellement
exécutés. Elle inclut, lorsque le contrat le requiert, les chemins positifs et
négatifs, l'identité ou le rôle insuffisant, la ressource étrangère, l'entrée
invalide, les erreurs de dépendance et de persistance, la reprise, le retry,
l'idempotence, la concurrence, les projections et l'absence d'effets indus.

### Règle d'exécution complète

Un défaut corrigé, une suite existante passée, un commit publié ou une mesure
ciblée ne clôturent pas à eux seuls un macro-lot. Après chaque correction, le
lot revient à sa matrice pour :

1. identifier les invariants et propriétaires encore non traités ;
2. compléter les tests des autres chemins directement concernés ;
3. exécuter les validations applicables et rattacher les résultats au candidat
   mesuré ;
4. mesurer à nouveau le même périmètre lorsque la couverture est un objectif ;
5. vérifier la `STOP CONDITION` globale avant tout verdict `terminé`.

Une publication intermédiaire peut être nécessaire pour isoler une correction,
mais elle est alors rapportée comme étape partielle et non comme clôture du
macro-lot.

### Tests à valeur métier

Chaque invariant retenu doit être protégé par des assertions sur le résultat,
les mutations, les effets secondaires et les données exposées. Les tests ne
doivent pas seulement vérifier la présence d'un helper, d'un mock, d'un client
privilégié ou d'un texte attendu. Sont interdits : les tests sans assertion
comportementale pertinente, les mocks qui neutralisent précisément le
comportement à vérifier, les snapshots actualisés sans analyse des différences,
la suppression de scénarios négatifs, limites, erreurs ou concurrence pour
simplifier les tests, ainsi que les tests redondants ou ajoutés uniquement pour
augmenter un compteur.

Pour une règle numérique, couvrir les limites pertinentes, notamment la valeur
nulle ou absente, zéro observé, valeur négative, dénominateur absent et valeurs
juste avant, sur et après le seuil lorsque ces états appartiennent au contrat.
Pour une mutation, vérifier aussi le refus, l'absence d'écriture privilégiée,
la reprise après erreur et l'idempotence lorsque ces propriétés sont requises.

### Mesure comparable et limites de preuve

Lorsqu'une mesure avant/après est demandée ou disponible, elle utilise le même
projet, le même périmètre, les mêmes exclusions, la même méthode et une
provenance explicite. Le rapport conserve le SHA exact et les quatre métriques
`covered / total` : statements, branches, functions et lines. Il distingue la
couverture ciblée de la couverture globale et liste les fichiers et branches
critiques encore insuffisamment exercés.

Il est interdit de modifier une baseline, un seuil, un dénominateur ou une
exclusion (y compris une exclusion d'instrumentation visant à masquer une
couverture insuffisante) pour améliorer le résultat. Lorsqu'une amélioration de
métrique est revendiquée, elle doit s'appuyer sur une comparaison avant/après
sur des périmètres et configurations compatibles et respecter la suspension
actuelle de l'enforcement V8. Une mesure ciblée ne remplace pas une mesure
globale lorsque celle-ci fait partie de l'objectif. Rapportées explicitement,
les situations `NOT_MEASURED`, `NOT_RUN`, `BLOCKED_*`, `FAIL` et
`DB_SEMANTICS_NOT_EXECUTED` ne deviennent jamais un succès par défaut, ni une
preuve absente, périmée ou partielle.

### Clôture ciblée des lots Web et Mobile — 22 novembre 2026

Les lots de tests publiés sur le `main` `e174cd88ffa8f23135ae4f86a500f98c9e50f192`
comprennent les frontières d'accès aux actions (`e046996`), les transitions
métier et la publication de rapports (`6d623eb`), le partage d'un rapport
(`81cd574`) et la reprise/finalisation d'une mission Mobile (`e174cd8`). Les
changements présents dans le worktree pour ce bilan ne modifient que cette
source documentaire ; les autres modifications locales sont étrangères au lot.

La validation Web `TARGETED` a exécuté les six suites propriétaires, soit
101 tests : accès public, accès rétrospectif, API Mobile action, publication de
rapport, service covoiturage et store des demandes de promotion. Les compteurs
V8 concernent exactement les six owners ci-dessous, pas tout `apps/web/src` :

| Owner Web | Branches initiales consignées | Statements finaux | Branches finales | Functions finales | Lines finales |
| --- | ---: | ---: | ---: | ---: | ---: |
| `api/actions/[actionId]/public/route.ts` | 38,88 % ; dénominateur initial non conservé | 21/30 | 8/18 | 1/1 | 21/30 |
| `api/actions/[actionId]/retrospective/route-access.ts` | 0 % ; dénominateur initial non conservé | 17/17 | 19/19 | 2/2 | 17/17 |
| `api/mobile/actions/[actionId]/route.ts` | 18/41 (43,90 %) | 42/51 | 27/41 | 6/8 | 36/41 |
| `api/reports/generations/[id]/publication/route.ts` | 30/51 | 69/71 | 46/51 | 6/6 | 54/54 |
| `lib/actions/action-rides-service.ts` | 36/115 | 141/143 | 109/115 | 29/29 | 113/113 |
| `lib/admin/promotion-requests-store.ts` | 35/99 | 89/91 | 82/99 | 21/22 | 85/85 |

Le total `TARGETED` Web est statements `379/403` (94,04 %), branches
`291/343` (84,83 %), functions `65/68` (95,58 %) et lines `326/340`
(95,88 %). Les rapports initiaux détaillés par statement, fonction et ligne
n'ont pas tous été conservés ; ces métriques initiales sont donc
`NOT_MEASURED`. Les taux initiaux de la route publique et de l'accès
rétrospectif n'ont pas de dénominateur conservé. Plusieurs sources runtime ont
évolué depuis les mesures historiques ; ce total ciblé n'est pas comparable à
la photographie Web globale du 31 octobre. Il ne remplace pas une mesure Web
globale, volontairement non exécutée dans cette clôture.

Pour Mobile, la comparaison avant/après du lot de reprise est entre son parent
publié `81cd5747147484ad5c297464b822fe1779773b2e` et le candidat
`e174cd88ffa8f23135ae4f86a500f98c9e50f192`, sur le même scope V8, la même
configuration et les mêmes dénominateurs :

| Métrique Mobile | Initial | Final | Évolution des éléments couverts |
| --- | ---: | ---: | ---: |
| Statements | 2 486/2 779 (89,46 %) | 2 498/2 779 (89,88 %) | +12 |
| Branches | 1 790/2 122 (84,35 %) | 1 799/2 122 (84,77 %) | +9 |
| Functions | 682/798 (85,46 %) | 684/798 (85,71 %) | +2 |
| Lines | 2 144/2 259 (94,91 %) | 2 153/2 259 (95,31 %) | +9 |

La mesure finale Mobile a exécuté 402 tests dans 45 fichiers et satisfait le
ratchet existant de 80 % sur les quatre métriques. Elle inclut toutefois cinq
fichiers `tests/support` non nommés `.test.*` : `79` statements, `37` branches,
`54` functions et `67` lines instrumentés. La configuration actuelle exclut
les suites `.test.*`, `__tests__`, déclarations et vendor ; elle n'exclut pas
ces helpers. Les nombres Mobile décrivent donc le périmètre effectivement
instrumenté, helpers compris, sans correction artificielle du dénominateur.

Des écarts restent visibles par owner malgré les agrégats conformes : les
branches finales Web sont `8/18` sur l'API publique et `27/41` sur la route
Mobile action. Côté Mobile, les fichiers de présentation
`features/actions/action-create.tsx` et `features/account/account.tsx` restent
sous 80 % respectivement en statements/functions (`68,85 %`/`64,15 %` et
`82,35 %`/`78,46 %`). Ces valeurs sont des pistes résiduelles, pas des défauts
runtime démontrés ; elles ne justifient ni changement de seuil, ni exclusion,
ni assertion artificielle.

Validations ciblées de clôture : `mobile:typecheck`, `mobile:test`
(45 fichiers/402 tests), `mobile:security` (30/30), `mobile:lint` et
`quality:mobile-coverage` passent. Le test comportemental Web du partage de
rapport passe également (1 test). `expo-doctor` échoue à 20/21 sur le `main` :
11 dépendances Expo ont des versions de patch antérieures à celles attendues
par le SDK. Le contrôle Playwright `e2e/action-sharing.spec.ts` est `NOT_RUN` :
il poste un message par `/api/chat` avec une fixture persistante et nécessite
la lane Supabase éphémère autorisée.

### Porte de clôture et livrable

Avant `VERDICT_REVIEW: terminé`, le compte rendu répond explicitement à ces
questions :

1. Tous les objectifs et propriétaires du périmètre ont-ils été traités ?
2. Quels nouveaux tests protègent chaque invariant retenu ?
3. Quelles branches critiques restent sans preuve ?
4. Quels fichiers runtime ont réellement gagné en couverture ?
5. Quels échecs sont préexistants, parallèles, introduits ou bloquants ?
6. Les validations et niveaux de preuve sont-ils correctement qualifiés ?
7. Le candidat publié et la convergence du `main` ont-ils été vérifiés ?

Si un objectif important, un fichier sous cible, une métrique manquante ou une
preuve indispensable reste non traité, le verdict est `PARTIEL` ou `BLOQUÉ`, même
si les tests exécutés sont verts et que le commit est publié. Chaque bilan
runtime fournit obligatoirement :

- les fichiers concernés et leur catégorie de risque ;
- les quatre métriques applicables avant/après, par fichier, avec numérateurs et
  dénominateurs (`covered / total`) ;
- les nouveaux scénarios comportementaux réellement exécutés ;
- les preuves discriminantes et d'intégration pertinentes ;
- les déficits résiduels et exceptions autorisées (avec référence d'arbitrage) ;
- le verdict de réception (`TERMINÉ`, `PARTIEL` ou `BLOQUÉ`) lié au candidat
  exact et contrôlable par `npm run check:reception`.

Cette porte de clôture reste proportionnée : elle n'impose ni `FULL`, ni une
quantité arbitraire de tests, ni une nouvelle abstraction de harness. Elle
interdit seulement de présenter un sous-ensemble validé comme l'achèvement
d'un objectif de couverture plus large.

### Garde progressive et activation explicite

Le moteur unique porte aussi `COVERAGE_ENFORCEMENT_POLICY`, versionné dans
`scripts/checks/coverage-policy.mjs`. Chaque périmètre possède un état explicite
:

**Suspension temporaire active depuis le 2026-11-29 :** la bascule unique
`COVERAGE_ENFORCEMENT_SUSPENDED` dans `scripts/checks/coverage-policy.mjs`
vaut `true` pendant la suspension et `false` pour restaurer l'enforcement
configuré. Jusqu'à nouvel ordre,
tous les états Web, Mobile, Node et Python sont informatifs pour tous les lots.
Les mesures, rapports et objectifs nominaux restent disponibles sans être une
condition de commit, publication, FULL ou RELEASE. Les tests comportementaux,
les contrôles de sécurité/intégrité et les preuves PostgreSQL/RLS, concurrence
et E2E ne sont pas suspendus. La reprise de l'enforcement exige une instruction
explicite ultérieure ; aucun seuil, baseline, exclusion ou ratchet n'est modifié.

Lorsque le switch est désactivé (`false`), seuls les scopes déjà configurés
`ENFORCE` deviennent bloquants. La mesure Web ciblée travaille alors par
fichier : première mesure de tout le périmètre cumulé, conservation des
résultats conformes et tolérés, puis nouvelle mesure des seuls fichiers
déficitaires. Le résumé composite sélectionne une ligne et un enregistrement
LCOV complets par fichier, conserve les dénominateurs et l'origine de chaque
mesure, et le gate final continue de vérifier le SHA candidat et la base exacts.
Un lot inférieur à 100 lignes ajoutées et supprimées cumulées peut être marqué
`EXEMPT_SMALL_DIFF` sans mesure V8 obligatoire, mais ce statut n'est ni une
mesure ni un PASS. Les changements critiques, binaires, générés ou lockfiles
restent mesurés ; tout déficit obligatoire déjà constaté empêche l'exemption.
À partir de 100 lignes, la preuve par fichier est obligatoire. Cette voie ne
modifie pas la suspension active, les seuils nominaux, la tolérance de cinq
points ni les exigences globales `FULL`/`RELEASE`.

- `OBSERVE` mesure les historiques et affiche leurs quatre ratios exacts
  `covered / total` sans activer de seuils sur tous les fichiers anciens ;
- `ENFORCE` n'est applicable qu'après une modification explicite de la
  politique. Son entrée doit conserver sa `policyVersion` et une activation
  portant une version et le SHA complet du commit source. Une activation
  incomplète ou non versionnée est invalide.

Pour un périmètre `ENFORCE`, le résumé courant doit être lisible, valide,
complet et cohérent avec son périmètre instrumenté et sa politique. Un rapport
absent, invalide, obsolète, incomplet, rattaché à un autre candidat ou une
classification incompatible produit un échec ; aucune baseline ni exclusion
ne peut être ajustée automatiquement pour retrouver un succès. La comparaison
historique conserve ses statuts de compatibilité (`PASS`, `PASS_WITH_GRACE`,
`INFORMATIVE_REGRESSION`, `UNAVAILABLE`), mais son statut informatif ne
neutralise jamais `COVERAGE_ENFORCEMENT_STATUS: FAIL`. Toute mesure obligatoire
`NOT_MEASURED`, une comparaison obligatoire `UNAVAILABLE` ou une preuve absente
fait échouer le périmètre `ENFORCE` ; `NOT_MEASURED` n'est jamais un succès dans
cet état. La commande retourne alors un code non nul. Une activation sans seuil
numérique et mesure effectivement implémentée est refusée ; Node et Python
restent donc `OBSERVE`. Le périmètre Web `candidateFiles` et Mobile sont
actuellement `OBSERVE` sous la suspension globale : une ligne candidate
absente, une métrique incomplète ou une mesure sous cible est informative et ne
bloque pas le gate. Les seuils nominaux et la tolérance existante restent
documentés comme objectifs ; aucun seuil n'est modifié. Les invariants
comportementaux critiques restent exigés quelle que soit la couverture
numérique. Les domaines historiques restent `OBSERVE` pour ne pas imposer les
seuils au code ancien non modifié.

Web et mobile sont contrôlés séparément. Les rapports Node (`scripts/coverage/`)
et Python (`maintenance/python/coverage.xml`) restent des producteurs distincts
suivis séparément ; le moteur ne fabrique pas de couverture monorepo agrégée.
Les invariants Supabase SQL, RLS, RPC et triggers continuent d'exiger des tests
PostgreSQL exécutés, et non une couverture Vitest de lignes.

### Preuve de publication et rattachement au candidat

La publication Codex et le pré-push utilisent le même contrôle
`scripts/ci/coverage-publication.mjs`. Il ne mesure pas une seconde fois la
couverture : il vérifie la preuve produite par le rapport, son empreinte de
fichiers, le hash du résumé et du LCOV, la configuration lue dans l'arbre Git
du candidat et le SHA complet du candidat. La validation canonique est
également appliquée aux rapports Web matérialisés dans l'artefact de
publication ; une simple empreinte de manifeste ne suffit donc pas lorsque
l'enforcement est actif. Une preuve `WORKTREE` n'est acceptée
que si `HEAD`, `refs/heads/main` et le worktree sont cohérents ; une preuve
`DYNAMIC_CANDIDATE` provient de l'arbre Git éphémère exact. Une preuve absente,
illisible, falsifiée, périmée ou rattachée à un autre SHA échoue lorsqu'un
périmètre est `ENFORCE`; durant la suspension, cette preuve reste informative.
Pour Web, les fichiers concernés sont redérivés par
Git depuis `baseRef` et le SHA candidat ; aucune allowlist transmise par un
appelant ne peut réduire ce périmètre. Le résumé V8 est contrôlé pour chaque
fichier candidat sans compensation par `total`.

Les preuves sont écrites sous `artifacts/coverage-publication/<SHA>/<scope>/`
et restent ignorées par Git. Une preuve de publication est réutilisée pour le
même SHA ; une preuve Web peut aussi être reprise pour un autre SHA si le gate
canonique confirme la même base et le même arbre Git exact. Les tests
comportementaux sont alors réexécutés. Si l'arbre runtime diffère, la preuve
complète n'est pas réutilisée ; la réutilisation sélective par fichier entre
candidats distincts reste à démontrer. Les preuves ne changent jamais
automatiquement une baseline, une classification ou une exclusion. Les
changements documentaires seuls, y
compris un Markdown sous `apps/web/`, n'exigent aucune suite de couverture.
Les changements Web runtime instrumentables produisent les tests
comportementaux `vitest related`; une preuve V8 ciblée peut également être
produite à titre informatif. Le périmètre est la réunion déterministe des chemins runtime réellement
modifiés dans chacun des commits envoyés, y compris ceux ensuite annulés. La
preuve lie SHA de base/candidat, empreintes source et tests, configuration,
politique et dénominateurs des quatre métriques par fichier. Les changements
de moteur, policy, publisher ou workflow sans runtime concerné déclenchent
leurs tests de gouvernance et contrôles de sécurité, sans campagne V8 globale
par défaut. Les producteurs mobile, scripts/Node et Python restent distincts ;
SQL exige sa preuve PostgreSQL.

Les preuves de couverture utilisent le schéma v3 : les clés des sources JSON
et les champs `SF:` LCOV sont rapprochés par un identifiant POSIX relatif au
dépôt (par exemple `apps/web/src/lib/module.ts`), indépendamment de la racine
temporaire du producteur. Les collisions après normalisation et les sources
ambiguës sont rejetées. `summarySha256` couvre le résumé canonique ;
`summaryRawSha256` et `lcovSha256` conservent les empreintes des octets bruts.
Le lecteur accepte explicitement le schéma historique v2 avec son calcul
historique ; les nouveaux producteurs n'émettent que le contrat v3.

Le runner Web ciblé écrit aussi `coverage-diagnostics.json` dans le même dossier
`artifacts/coverage-publication/<SHA>/web/`, rattaché au SHA candidat et à sa
base exacte. Il réutilise le résultat de `runCoverageCheck` et les rapports
LCOV déjà produits pour distinguer échec des tests, déficit mesuré et preuve
invalide, puis liste les fichiers/familles/métriques bloquants, les éléments
non exercés et les suites exécutées. Il écrit ce diagnostic même si le gate
échoue et ne relance pas Vitest pour le construire. L'artefact reste compact et
ne recopie ni LCOV, ni résumé V8, ni logs ; la CI le téléverse séparément lors
d'un échec de gate.

Dans GitHub Actions, `web-tests` téléverse les rapports Web et la preuve de
publication dans une archive commune ; `web-coverage` la télécharge à la
racine du checkout afin de restaurer simultanément
`apps/web/coverage/**` et `artifacts/coverage-publication/**`. Il vérifie ces
emplacements avant d'exécuter le gate de publication ciblé. En `FULL`, le job
exécute toujours la comparaison globale `quality:coverage` ; une preuve ciblée
ne la remplace jamais. Les tests des moteurs de politique et du gate restent
obligatoires lorsqu'ils changent, indépendamment du besoin de V8 runtime.

Le flux durable est donc : implémentation → index isolé et candidat immuable →
contrôles rapides et validations longues pré-commit sur ce candidat → commit
exact → gates canoniques dépendant du SHA avant push → publication immédiate et
vérification du SHA distant.
Seuls les changements affectés par un défaut obligatoire démontré et non
résolu restent dirty/hors staging ; les sous-ensembles indépendants conformes
sont publiés même si une campagne globale reste incomplète. Avant une clôture
partielle, inventorier les changements restants et démontrer leurs dépendances
bloquantes. Ni absence V8, ni divergence globale, ni worktree dirty, ni
attribution historique inconnue ne bloque un lot conforme. Pendant la
suspension, la mesure ciblée peut servir au diagnostic, sans exiger une boucle
de seuils.
`OBSERVE` reste un diagnostic
historique chiffré ; il ne peut pas être présenté comme une conformité.
`ENFORCE` est bloquant avant l'envoi normal. `NOT_MEASURED` n'est jamais PASS ;
il exige une impossibilité réelle d'instrumentation motivée et des preuves
comportementales compensatoires. La CI post-push vérifie
le SHA publié et publie ses artefacts, mais ne peut pas empêcher
rétroactivement un push ; une garantie serveur exige une protection GitHub
appropriée activée séparément. Un échec global déjà présent sur la base ne
peut être écarté de la publication incrémentale que si sa présence sur la base
et son indépendance du candidat sont établies. Toute nouvelle régression ou
dépendance affectée non validée reste bloquante. `FULL` et `RELEASE_READY`
conservent les seuils globaux, ratchets et preuves d'intégration.

La couverture des lignes ajoutées ou modifiées est préparée par la combinaison
d'un diff Git et du LCOV du même candidat :

```bash
node scripts/checks/check-coverage.mjs --base-ref=<commit-ou-ref> --current-ref=<commit-ou-ref>
```

La base Git est obligatoire et doit être une révision vérifiable ; elle n'est
jamais devinée. Sans base, sans ligne instrumentable ou sans mesure LCOV
complète, le résultat est `COVERAGE_CHANGED_LINES_STATUS: NOT_MEASURED`, et non
`0 %`. Une ligne LCOV avec `DA:<ligne>,0` est au contraire une mesure réelle à
`0 %`. Les lignes non critiques visent 80 % minimum et 90 % en cible ; les
lignes critiques visent 90 %. Une ligne `unclassified` reste `NOT_MEASURED`
pour la conformité jusqu'à sa qualification explicite. Les commentaires,
accolades et déclarations TypeScript non exécutables absents du LCOV sont
exclus du dénominateur seulement lorsque la source du candidat permet de les
identifier ; une ligne exécutable absente reste une mesure incomplète. Le
ratio `covered / total` est comparé sans arrondi ; l'arrondi est réservé à
l'affichage. Cette méthode reste `OBSERVE` tant que son coût, sa reproductibilité
et son rattachement au candidat n'ont pas été ratifiés.

La commande de contrôle est :

```bash
npm run quality:coverage
```

Elle compare les quatre métriques globales — statements, branches, functions
et lines — au baseline réel de `main` dans
`scripts/checks/coverage-baseline.json`. La baseline a été mesurée sur le SHA
`a900d227041b1dcd39cf9a971b4fa31d8eb1e643`, le 18 septembre 2026, sans seuil
arbitraire : statements `56.86 %`, branches `47.22 %`, functions `57.19 %` et
lines `57.39 %`. La comparaison historique reste informative : une baisse
bornée peut être classée `PASS_WITH_GRACE`, tandis qu'une baisse au-delà de
l'enveloppe est classée `INFORMATIVE_REGRESSION`. Aucun de ces deux résultats
ne fait échouer la commande. La marge globale est de `0.25` point de
pourcentage ; pour chaque métrique, la marge effective est le maximum entre
cette valeur et une unité mesurée (`100 / baseline.total`). Les ratios exacts
`covered / total` sont comparés, et non les pourcentages JSON arrondis.

Le même ratchet historique est calculé pour les domaines mesurables
`auth-authz`, `actions`, `formalities`, `route-calculs` et `persistence`. Leurs
valeurs de départ et leurs chemins sont dans la baseline ; elles ne constituent
pas des objectifs historiques inventés ni les nouvelles familles de risque.
Les marges sont de `0.25` point pour
`auth-authz` et de `0.75` point pour chacun des quatre autres domaines, avec la
même règle d'unité mesurée. Une petite baisse bornée est reportée avec
`COVERAGE_GRACE <scope>.<metric>` et le statut `PASS_WITH_GRACE` ; elle ne
modifie jamais la baseline. Une baisse au-delà de l'enveloppe conserve tous ses
détails dans le rapport et le statut `INFORMATIVE_REGRESSION`, mais reste
non bloquante. Une baseline absente, malformée ou obsolète rend la comparaison
historique `UNAVAILABLE` sans invalider une mesure courante correctement
produite en `OBSERVE`. En `ENFORCE`, cette mesure historique obligatoire reste
un échec fail-closed. En revanche, un résumé courant invalide, une preuve obligatoire
manquante ou une preuve ne correspondant plus au candidat échoue strictement.

Une amélioration de la baseline doit être ratifiée par une modification
explicite de ce fichier et ne peut pas régresser silencieusement. Les métriques
historiques ne sont jamais recalculées automatiquement.

`quality:coverage` peut consommer un rapport existant ; `npm run quality:coverage
-- --from-existing-summary` est checker-only. Pendant la suspension, rapport ou
preuve absent/invalide produit `NOT_MEASURED` informatif et ne relance pas
Vitest ni ne bloque. Dans la CI, les jobs Web lancent les tests comportementaux
sans V8 obligatoire ; les rapports courts éventuels sont facultatifs.
`checks:development` n'ajoute pas une suite instrumentée.

Les étapes CI `Duplication ratchet` et `GitNexus cycle ratchet (skipped by
policy)` restent exécutées avec `continue-on-error: true` afin de conserver
leurs logs et preuves même lorsqu'une gate échoue. Le step final de résumé
valide ensuite chaque preuve : `PASS` et `PASS_WITH_GRACE` doivent être
rattachés au candidat courant et à une baseline ancêtre ; le cycle
`SKIPPED_BY_POLICY` est accepté uniquement comme suspension explicite et ne
contribue jamais à un score `PASS`. Un `FAIL`, une baseline obsolète, une
preuve manquante, invalide ou rattachée à un autre SHA fait échouer
`web-quality`. Pendant la suspension, les rapports V8 absents ou invalides
restent informatifs et ne bloquent pas `web-coverage` ; les suites
comportementales et contrôles indépendants conservent leur statut normal.

Le même moteur V8 peut mesurer séparément le mobile. Les objectifs nominaux
restent à 80 % en instructions, branches, fonctions et lignes. Pendant la
suspension, l'absence, l'incomplétude ou un résultat sous seuil ne bloque pas
publication ni FULL ; les tests comportementaux et contrôles indépendants
restent requis.

```bash
npm run quality:mobile-coverage
```

Le périmètre mobile est défini par `apps/mobile/vitest.config.ts` : suites
`.test.*`, `__tests__`, déclarations et vendor sont exclus, mais les helpers
non `.test.*` sous `tests/support` restent instrumentés. Sa
baseline indépendante est `scripts/checks/coverage-mobile-baseline.json`,
ratifiée sur le SHA `5c0a7bde2193fe4ac88241bc0f06aa5bab6068c2` avec une mesure
vérifiée : statements `47.56 %` (`420/883`), branches `40.41 %` (`196/485`),
functions `47.89 %` (`114/238`) et lines `49.25 %` (`396/804`). Aucun
pourcentage mobile n'est
agrégé avec le web et le mobile ne possède pas de domaines web artificiels.
Une baisse mobile est donc comparée indépendamment sur les quatre métriques.
La mesure produit également `apps/mobile/coverage/coverage-evidence.json` et
une preuve de publication mobile sous
`artifacts/coverage-publication/<SHA>/mobile/`. Cette preuve est liée au SHA
exact du candidat, à l'empreinte de configuration mobile, au résumé JSON et au
LCOV ; le gate vérifie ces éléments séparément du Web. Une preuve mobile d'un
autre candidat, un résumé ou LCOV modifié, une configuration divergente, une
mesure absente ou incomplète ne peut donc pas être réutilisée comme succès.
Les preuves valides du même candidat peuvent être réutilisées sans relancer
Vitest. Pendant la suspension, l'échec d'un seuil ou l'absence d'une preuve V8
ne bloque pas la lane mobile CI ; l'échec des tests comportementaux, sécurité,
typecheck ou lint reste bloquant selon son contrat.

Les couvertures Web et mobile produites par Vitest/V8, Node par c8/V8 et Python
par coverage.py mesurent chacune leur propre périmètre instrumenté ; leurs
pourcentages ne sont pas additionnés pour fabriquer un taux monorepo. Ainsi,
une couverture Web de `75–76 %` ne signifie pas que la
couverture globale SonarQube Cloud vaut `75–76 %` : SonarQube recalcule ses
propres dénominateurs sur les fichiers effectivement analysés et les rapports
effectivement importés. L'absence du rapport Web peut donc réduire la mesure
SonarQube affichée sans démontrer une baisse de la qualité des tests Web. Toute
comparaison avant/après exige la même méthode, le même SHA candidat, les mêmes
fichiers instrumentés, le même périmètre, les mêmes exclusions et les mêmes
dénominateurs ; sinon elle est `NON_COMPARABLE`.

Les rapports CI Web/Node ont une couverture suivie séparément ; les extensions
d'observabilité des générateurs existants ajoutent, sans nouveau seuil bloquant
ni score arbitraire :

- `module-test-metrics` (`schemaVersion: 4`, `scripts/reports/generate-module-test-metrics.mjs` + `scripts/reports/test-quality-signals.mjs`) :
  réconciliation des campagnes (`campaignCompleteness` : fichiers suivis vs inclus y compris `mobile_node_dedicated` et Playwright `.test.ts`,
  exclusions `LEGITIMATE_INFRA` / `CONDITIONAL_POLICY` / `CANDIDATE_SPEC_NON_INTEGRATED` / `UNJUSTIFIED_OR_ORPHAN`,
  marqueurs `skip`/`todo`/`only`, raccordement CI), qualité des preuves
  (`proofQuality` : candidats heuristiques `assertionLessCandidates` et
  `mockHeavyCandidates`, croisement des catalogues API/permissions/transitions/SQL avec distinction des suites statiques `STATIC_BEHAVIOR_SUITE`/`STATIC_INTEGRATION_SUITE` sans assimilation à une exécution,
  synthèse Stryker avec `sourceCommit` et domaines critiques non évalués) et `diagnostics` par
  domaine séparant `DEMONSTRATED_DEFECT` (uniquement sur mesure attestée), `HEURISTIC_SIGNAL` et `UNAVAILABLE_MEASUREMENT`.
- `coverage-insights` (`scripts/checks/check-coverage-insights.mjs`) :
  projection optionnelle `differentialCoverage` via `measureChangedLineCoverage`
  et classification par famille de risque lorsque `--base-ref` est fourni (`NOT_MEASURED` sinon), également relayée par `run-quality-audit.mjs`.
- `quality-index` (`scripts/reports/quality-index-triage.mjs`) :
  projection `triage.testQuality` dérivée des mesures existantes (`metrics.branches.pct`) avec priorité, preuve, provenance et action recommandée.
- `cicd-metrics-report` (`scripts/reports/cicd-metrics-report.mjs`) :
  fiabilité et coût par job (`slowestJobs`, `retriedRuns`, `incompleteRuns`, `recurringFailures`, `apiCompleteness`,
  classification `CANCELLED` / `INFRA_OR_TIMEOUT` / `FLAKY_OR_INDETERMINATE` / `REGRESSION_OR_PERSISTENT_FAIL` / `INCOMPLETE_OR_PENDING`,
  groupement par workflow, SHA et runner OS, et comparabilité conditionnée au workflow, runner OS et périmètre).

### Rapports de couverture importés par SonarQube Cloud

Le workflow manuel `sonarqube-manual.yml` produit quatre rapports distincts
avant le scan : les LCOV Web et mobile générés par Vitest, le LCOV Node généré
par `c8` à partir de la suite `node:test` des répertoires `scripts/` et
`apps/web/scripts/`, et le rapport Cobertura XML de `coverage.py` pour
`maintenance/python/src` et `maintenance/python/scripts`. Les tests, fixtures
et fichiers de test sont exclus du périmètre Node ; les tests Python ne sont
pas une source instrumentée.

Les chemins déclarés dans `sonar-project.properties` restent la source
canonique. `scripts/checks/prepare-sonarqube-coverage.mjs` possède deux modes.
Le mode `STRICT`, utilisé par les producteurs, échoue si un rapport est
absent, vide, pointe vers un fichier inexistant, ne contient aucune mesure de
ligne, ou si les sources et métriques LCOV ne correspondent pas à leur résumé
JSON. Le même contrôle vérifie les classes et mesures du rapport Python.

Le workflow manuel sépare la préparation des couvertures du scan. Les quatre
producteurs sont indépendants et un échec reste publié comme `FAIL`. Un rapport
n'est téléversé que si son producteur et sa validation stricte ont réussi ; un
LCOV partiellement écrit après un échec n'est jamais récupéré. Le job d'analyse
canonique utilise le mode `SONAR_FULL` : les quatre producteurs, les quatre
validations, les rapports importables et leur provenance du même SHA/run sont
nécessaires avant d'autoriser le scanner. Le mode `SONAR_PARTIAL` reste
disponible pour un diagnostic indépendant, mais il n'autorise plus une nouvelle
publication sur le projet SonarQube canonique.

En mode `FULL` explicite de `ci.yml`, le garde-fou final attend les cinq jobs
de tests `web-tests`, `web-coverage`, `mobile-validation`, `node-coverage` et
`python-validation` en état `success`. Pendant la suspension, les artefacts V8
peuvent manquer et leur provenance n'est pas vérifiée par ce garde-fou ; un job
de tests absent, `skipped`, annulé ou en échec reste bloquant.

Les résultats indépendants sont affichés sous la forme :

```text
SONAR_ANALYSIS_STATUS: COMPLETE | FAILED | NOT_RUN
SONAR_COVERAGE_STATUS: COMPLETE | PARTIAL | UNAVAILABLE
SONAR_TESTS_STATUS: PASS | FAIL | NOT_RUN
SONAR_INTEGRITY_STATUS: PASS | FAIL | NOT_RUN
ANALYZED_SHA: <sha>
```

Pour chaque domaine, la preuve indique le producteur, le validateur,
l'import ou l'omission et sa raison. Une analyse `COMPLETE` avec une couverture
`PARTIAL`, des tests `FAIL` ou une intégrité `FAIL` est refusée par la
finalisation et ne constitue pas une publication canonique valide.
`SONAR_INTEGRITY_STATUS: PASS` exige que chaque rapport importé soit validé et
rattaché au même SHA et au même `run_id`; un rapport absent, corrompu, malformé
ou d'une autre provenance est omis, documenté dans le manifeste et empêche le
mode `SONAR_FULL`. Les artefacts sont nommés avec le `run_id` et rattachés au
SHA exact du workflow.
Le manifeste final permet de retrouver le SHA réellement analysé et les
couvertures effectivement transmises. Une couverture partielle ne peut pas
devenir, sans qualification, une nouvelle référence comparable pour la
couverture globale SonarQube Cloud.

Les rapports locaux sont des artefacts ignorés (`apps/*/coverage/`,
`scripts/coverage/` et `maintenance/python/coverage.xml`). Ils décrivent la
couverture observée par la candidate exécutée, pas le nouveau score SonarQube
Cloud : seul un scan réel peut confirmer l'import et le score final. Les
fichiers exécutables non chargés par les tests restent présents dans le
rapport Node avec une couverture nulle lorsque `c8 --all` les découvre ; les
scripts opérationnels nécessitant des services externes, et les modules
Python hors des deux racines instrumentées, restent des limites de preuve
explicites.
