# Complexité, dead-code et mutation

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — ratchets de qualité.

## Intégrité des mesures et ratchets d'audit

Pendant les corrections d'audits qualité, sont interdits :

- les directives de désactivation, casts ou contournements introduits uniquement
  pour satisfaire un analyseur ;
- toute modification d'identités ou de fingerprints destinée à contourner un
  ratchet ;
- la transformation d'une preuve absente, périmée ou partielle en succès.

Toute correction exige une comparaison avant/après des métriques pertinentes sur
des périmètres et configurations compatibles, ainsi que la vérification des
nouveaux findings apparus dans les audits connexes. Le bilan distingue
explicitement : **dette résolue**, **dette déplacée**, **finding reclassé**,
**exception justifiée** (via les mécanismes canoniques) et **mesure devenue
indisponible**. Aucune amélioration de métrique ne peut être présentée comme un
progrès sans preuve correspondante, dans le respect de la suspension V8.

## Complexité, longueur et ratchet legacy

La politique déterministe est centralisée dans
`scripts/checks/complexity-policy.mjs`, avec son ratchet versionné dans
`scripts/checks/complexity-baseline.json`. La preuve exhaustive se lance avec :

```bash
npm run quality:complexity
```

Le contrôle bloque les nouveaux dépassements de complexité et de longueur de
fonction définis par catégorie. `quality:complexity` ne mesure ni ne ratifie la
taille des fichiers : les seuils runtime/test/data-config, les entrées REVIEW et
les plafonds de taille sont exclusivement gouvernés par
`scripts/checks/check-top-heavy-files.mjs`, `scripts/checks/top-heavy-policy.mjs`
et `scripts/checks/heavy-files-baseline.json`. Les dépassements historiques de
complexité ou de longueur utilisent un plafond individuel : une croissance
échoue, une baisse est signalée comme amélioration à ratifier explicitement, et
une baseline absente, malformée ou obsolète échoue.

L'identité fonctionnelle ratchetée suit exactement la version `v2` de
`FUNCTION_IDENTITY_SCHEME` (`scripts/checks/complexity-policy.mjs`) : chemin
canonique sous `apps/web/` ou `apps/mobile/`, rôle sémantique (`named`,
`constructor`, variable ou propriété, callback avec callee/index/titre), puis
occurrence déterministe du même rôle dans le fichier. Les fragments syntaxiques
sont représentés par des tokens AST canoniques, sans trivia ni fin de ligne,
tandis que les littéraux restent discriminants. Le numéro de ligne reste une
information de diagnostic uniquement ; déplacer une fonction sans modifier son
contenu ne change donc pas son identité ni son plafond.

`checks:development` reste ciblé pour les changements Web et mobile sans déclencher
automatiquement les ratchets structurels. `checks:full` et la CI FULL exécutent
la mesure exhaustive des périmètres applicatifs. `quality:top-heavy` mesure
`apps/web/src`, `apps/mobile` (hors `vendor/`), `scripts/` (`.mjs`, `.js`,
`.ps1`) et `e2e/` (`.ts`) avec la même politique KIND. Sa baseline bloque les
nouveaux dépassements et toute croissance au-delà des plafonds ratifiés. Les
artefacts, caches, dépendances tierces vendored et `documentation/` n’entrent
pas dans ce contrôle.

Le radar `audit:repository -- modularity` et le rapport informatif `audit:repository -- heavy-files`
réutilisent exactement ce périmètre, la classification KIND et les seuils de
`quality:top-heavy`. Ils séparent leurs vues runtime/data-config, tests et
generated ; une taille élevée reste un signal de revue et ne produit jamais
automatiquement une décision de monolithe ou de split.

Pour un lot de modularisation de routes API ou de services backend, valider
pendant DEVELOPMENT les contrats et tests directement concernés. En FULL,
répéter les ratchets structurels sur le candidat final :

```bash
npm run quality:complexity
npm run quality:dead-code
npm run quality:duplication
npm run quality:top-heavy -- --enforce
```

Le diagnostic de duplication complet garde ses seuils, métriques, fingerprints et
ratchets inchangés. Pour prioriser la revue des clones bruts, utiliser le mode
lecture seule :

```bash
node scripts/checks/check-duplication.mjs --scope=runtime --triage
node scripts/checks/check-duplication.mjs --scope=runtime --triage --json
```

Le triage classe chaque paire une seule fois, selon cette priorité : frontière
`auth`/`security`/`supabase`/migration (`HIGH_RISK_CONTRACT`), SQL ou généré
(`SQL_OR_GENERATED`), tests, fixtures, E2E et répétitions dans un même fichier
(`TEST_FIXTURE_LOW_VALUE`), contenu déclaratif ou schéma
(`DECLARATIVE_OR_SCHEMA`), puis logique runtime exécutable entre deux fichiers
(`ACTIONABLE_RUNTIME`). Le top actionnable est ordonné par tokens, lignes,
chemins et lignes de départ. Le rapport sert à choisir des familles à examiner ;
il ne qualifie pas une exception et ne modifie aucun ratchet.

Ajouter les tests ciblés de la route ou du service après chaque extraction ;
ajouter `npm run test:security` lorsqu'une route, un scope ou une frontière
AuthN/AuthZ est touché. La baseline de complexité ne peut être ratifiée que
pour une baisse mesurée sur le candidat exact : on abaisse le plafond amélioré,
on n'augmente pas un ceiling et on n'ajoute pas d'exception pour faire passer
le contrôle.

### Complexité cognitive et maintenabilité locale

Le Quality Audit conserve les cinq moteurs de gate existants et ajoute le moteur
auxiliaire non bloquant `maintainability`, exécuté par `audit:quality -- all` ou
isolément par `quality:maintainability`. Il utilise `eslint-plugin-sonarjs`
`4.2.2` avec une sélection explicite de règles :

- `sonarjs/cognitive-complexity`, mesurée par fonction avec un seuil de règle
  technique `0` afin d'inventorier les valeurs positives ; la cible de
  référence `15` est informative tant qu'aucune dette actuelle n'a été
  mesurée et qualifiée ;
- `sonarjs/no-redundant-boolean` pour les littéraux booléens redondants ;
- `sonarjs/no-duplicated-branches` pour les branches identiques ;
- `sonarjs/no-collapsible-if` pour les `if` imbriqués fusionnables ;
- `sonarjs/nested-control-flow` avec une profondeur de référence `3`.

La configuration `recommended` SonarJS n'est pas activée. Les findings restent
informatifs et ne modifient pas les verdicts des cinq moteurs. Le rapport par
fichier sépare explicitement la complexité cyclomatique de `quality:complexity`,
la complexité cognitive, la longueur de fonction et les défauts locaux de
maintenabilité. Chaque mesure conserve fichier, fonction, position, règle,
valeur ou motif, cible éventuelle, gravité et relation avec les métriques
cyclomatiques/longueur lorsqu'elles sont disponibles. Un ratchet cognitif ou
local ne peut être défini qu'après mesure de la dette actuelle ; aucun seuil
bloquant universel ni ratification automatique des violations historiques
n'est créé par ce moteur.

Lorsqu'un ratchet de longueur de fonction ou de poids de fichier bloque un
contrôle `FULL` ou une vérification ciblée explicitement justifiée, la réparation validée
doit inclure une extraction substantielle vers un nouveau fichier portant une
responsabilité cohésive, avec migration des consommateurs et tests associés.
Une condensation, un reformatage ou une réduction artificielle destinée à
passer juste sous la limite ne constitue pas une correction acceptable. Si
aucune frontière sûre n'existe, le résultat est `BLOCKED` jusqu'à une décision
de modularisation ; il ne faut ni relever/abaisser la baseline, ni modifier le
seuil ou l'exclusion pour obtenir un succès.

### Sûreté typée et asynchrone

L'audit auxiliaire `type-safety` est lançable isolément par
`quality:type-safety` et est projeté dans `audit:quality -- all` après mesure
de son coût. Il réutilise `typescript-eslint` 8.71.2 et les `tsconfig` réels
des workspaces. Les familles sont séparées :

- `TYPE_SAFETY` : `no-unsafe-assignment`, `no-unsafe-member-access`,
  `no-unsafe-call`, `no-unsafe-return` et `no-explicit-any` seulement sur
  Mobile, où la configuration ESLint locale le désactive déjà ; Web conserve
  sa couverture ESLint existante pour `no-explicit-any` afin d'éviter un
  diagnostic équivalent ;
- `ASYNC_SAFETY` : `no-floating-promises` et `no-misused-promises` ; un
  `void Promise...` n'est accepté comme fire-and-forget que s'il porte une
  justification locale explicite et que l'opérateur `void` correspond à la
  plage exacte du diagnostic ; une expression voisine sur la même ligne ne
  peut pas le neutraliser.

Les rapports conservent le chemin canonique, la règle, la position, le
message, la sévérité, la fonction lorsque résolue, la provenance, la couverture
effective et le statut `HISTORICAL` ou `NEW_CANDIDATE_UNVERIFIED`. Les
directives TypeScript ou ESLint non justifiées sont inventoriées séparément ;
les exceptions documentées restent visibles. La mesure initiale ne crée pas de
baseline permissive ni de ratchet bloquant. Une version TypeScript hors de la
peer range déclarée par `typescript-eslint` est marquée
`UNSUPPORTED_CONFIGURATION`/`NOT_MEASURED`, jamais considérée comme couverte.

Chaque entrée `coverage` conserve aussi les chemins `scopedFilePaths`,
`measuredFilePaths`, `failedFilePaths` et `ignoredFilePaths`, ainsi que les
raisons de non-mesure par fichier (`PARSER_FAILED`, `ESLINT_IGNORED`,
`ESLINT_NOT_ANALYZED` ou `UNSUPPORTED_CONFIGURATION`). L'index par fichier peut ainsi distinguer un
fichier Mobile analysé sans finding (`NONE`) d'un fichier Web resté
`UNSUPPORTED_CONFIGURATION` (`NOT_MEASURED`) ou d'un fichier Mobile dont le
parser a échoué (`PARSER_FAILED`, jamais `NONE`), même lorsque le rapport
global reste en `MEASUREMENT_FAILED`. Un rapport historique qui ne contient
pas cet inventaire ne permet aucune déduction négative et reste
`NOT_MEASURED` par fichier. Les compteurs globaux sont conservés séparément.

Le contrôle est non bloquant pour les cinq moteurs de gate historiques. Son
rapport reste cependant en attention lorsqu'une dette ou un diagnostic de
mesure est observé. Il ne modifie ni les contrats runtime, ni les types
publics, ni les contrôles Clerk/Supabase. Les corrections de sûreté typée ou
asynchrone interdisent les conversions de types non démontrées, assertions
non-null injustifiées, `catch` silencieux et parallélisations d'opérations
dépendantes, et préservent les distinctions `null`/`undefined`/zéro/absent/erreur
ainsi que les annulations et états intermédiaires.

## Dead code et ratchet Knip

La commande informative historique reste disponible :

```bash
npm run audit:repository -- dead-code
```

Le garde bloquant est :

```bash
npm run quality:dead-code
```

Il réutilise la configuration explicite de `scripts/knip.json` : entrées
Next.js et App Router détectées par le plugin, scripts lancés par les contrats
du dépôt, points d'entrée E2E et fichiers de sécurité mobile. Le vendor mobile
est explicitement exclu ; aucun wildcard global ne transforme les exports,
fixtures ou fichiers générés en dette invisible. Les exports publics et les
modules non référencés restent donc signalés tant qu'ils ne sont pas couverts
par une entrée ou une qualification vérifiable.

La dette constatée par l'audit de référence est versionnée dans
`scripts/checks/dead-code-baseline.json` avec son commit source, la version
Knip et l'identité stable de chaque finding. Les positions de ligne ne font
pas partie de l'identité. Un finding nouveau ou une aggravation échoue ; un
finding historique résolu est rapporté comme amélioration et devient un
nouveau plafond uniquement après ratification explicite de la baseline. La
commande est intégrée au FULL et à la CI Web, sans dupliquer la logique Knip.

Les findings historiques conservés par décision explicite sont recensés dans
`scripts/checks/dead-code-justifications.json`. Une entrée
`KEEP_JUSTIFIED` doit référencer exactement un ID de la baseline et fournir une
raison, une preuve vérifiable et un SHA complet de revue. Le rapport distingue
les findings historiques actionnables, les `KEEP_JUSTIFIED`, les historiques
résolus, les nouveaux findings et les `STALE_KEEP_JUSTIFIED`. Un KEEP disparu
ou dont l'identité change bloque jusqu'à revue ; un finding nouveau reste
`NEW_DEAD_CODE` bloquant même si une tentative d'entrée au registre existe.
Le registre ne modifie ni Knip ni `dead-code-baseline.json` et ne remplace
jamais une correction de configuration ou d'entrypoint Knip lorsqu'un finding
est un faux positif technique.

Les futurs lots dead-code visent indicativement la correction de 60 à 100
findings actionnables par lot, lorsque le périmètre et le risque le permettent.
Les `KEEP_JUSTIFIED` n'entrent pas dans cette cible. Ce volume reste un repère
de lot et ne remplace jamais la qualification individuelle, la vérification des
consommateurs ni la requalification explicite d'un finding devenu stale.

## Mutation ciblée des tests

La qualité des tests de fonctions métier Web critiques est mesurée avec
Stryker et `@stryker-mutator/vitest-runner` `10.1.1`. Le périmètre est borné
dans `apps/web/stryker.config.mjs` aux qualifications de formalités
(`qualification.ts:353-455`), permissions (`permissions.ts:22-128`), calculs
d'impact (`impact-calculators.ts:114-243`) et transitions de statut des actions
(`action-update-status.ts:15-28`). Les constantes et règles statiques de
qualification sont hors mutation. Les quatre domaines utilisent leurs suites
Vitest dédiées ; la suite existante
`impact-calculators.mass-provenance.test.ts` complète les calculs d'impact.

`vitest.related: true` restreint les tests de chaque mutant aux tests reliés au
fichier muté, parmi les chemins déclarés dans `testFiles`. Il ne découvre pas
une suite absente de cette liste : le rapport JSON doit donc conserver les
quatre domaines et la suite complémentaire de provenance dans `testFiles`.
`NoCoverage` désigne des mutants pour lesquels aucune suite sélectionnée ne
rapporte de test couvrant le site muté ; ce compte reste visible et ne devient
pas un score de couverture de lignes.

Le champ `score` du résumé est le score Stryker global du périmètre, calculé sur
les mutants exécutables : `Killed / (Killed + Survived + Timeout + error)`.
`NoCoverage` en est exclu conformément à cette formule, mais reste soumis à son
propre ratchet. `allMutantsKillRate` complète cette lecture en divisant les
mutants tués par le nombre total de mutants, y compris `NoCoverage`. Les mêmes
deux valeurs sont rapportées pour chaque fichier afin de séparer le résultat
global de celui du code couvert dans chaque module.

`formalities-workflow.ts` et `route-operational-budget.ts` restent
`NOT_MEASURED_YET` dans ce lot, car le runner Babel de Stryker ne produit pas
de code instrumenté fiable pour leur syntaxe générique TypeScript 7. Cette
limite n'est pas convertie en couverture nulle et ne justifie aucune
modification métier.

La commande spécialisée est :

```bash
npm run quality:mutation
```

Son rapport distingue `Killed`, `Survived`, `NoCoverage`, `Timeout` et
`error`. Deux états doivent rester distingués :

* le résultat historique documenté sur l'état introduit par le commit
  `6a0a420bf7313535788f3e0dcb297f0aaa13dd2c` comptait 329 mutants, 270
  `Killed`, 52 `Survived`, 7 `NoCoverage`, 0 `Timeout/error`, soit `83.85 %`
  sur les mutants exécutables de ce périmètre ;
* la référence historique `10.0.0`/`scopeFingerprint`
  `908a0aea1677debbc490026df3afc063ea0b4baf39578ba28c38cf15eb67fc60`
  compte 328 mutants : 316 `Killed`, 11 `Survived`, 1 `NoCoverage`,
  0 `Timeout/error`. Son score Stryker est `96.64 %` (`316 / (316 + 11)`),
  et son taux sur tous les mutants `96.34 %` (`316 / 328`). Cette valeur reste
  une référence historique distincte : elle n'est pas comparable au nouveau
  périmètre/version ;
* le baseline courant est celui de la version `10.1.1`, du fingerprint courant
  `8dffe057b9bcb1cd77246dffce46093c2783f80fff041956947d50a24f3abb3c`.
  La mesure de référence de ce périmètre compte 411 mutants : 399 `Killed`,
  11 `Survived`, 1 `NoCoverage`, 0 `Timeout/error`. Le score Stryker est
  `97.32 %`; le taux sur tous les mutants est `97.08 %`. La baseline détaillée
  est conservée dans `scripts/checks/mutation-baseline.json`.

| Fichier | Effectifs `Killed / Survived / NoCoverage` | Score Stryker | Tués / total |
| --- | ---: | ---: | ---: |
| `impact-calculators.ts` | 136 / 6 / 1 | 95.77 % | 95.10 % |
| `permissions.ts` | 98 / 3 / 0 | 97.03 % | 97.03 % |
| `qualification.ts` | 152 / 2 / 0 | 98.70 % | 98.70 % |
| `action-update-status.ts` | 13 / 0 / 0 | 100.00 % | 100.00 % |

Les mutants équivalents ou non pertinents restants sont qualifiés explicitement
par leur comportement observable :

| Source | Qualification |
| --- | --- |
| `impact-calculators.ts:118` | Le mutant retire le contrôle `undefined`; `Number(undefined)` produit `NaN`, déjà rejeté par `Number.isFinite`. |
| `impact-calculators.ts:132,135` | `estimateActionWasteKg` ne retourne que `null` ou une valeur finie non négative. La branche `>= 0` est donc toujours vraie pour une valeur connue et le retour final `"none"` est inatteignable. Le `NoCoverage` ligne 135 est ce chemin redondant, pas une mesure de couverture globale. |
| `impact-calculators.ts:143,157` | Les optional chains sont protégés par le retour anticipé `if (!measurements) return null`; leur retrait ne change aucun appel valide. |
| `impact-calculators.ts:181,209` | Les contrôles `undefined` sont redondants avec `Number.isFinite(Number(value))`, qui échoue déjà sur `undefined`. |
| `permissions.ts:24` | Les variantes `null` et chaîne vide sont toutes deux refusées par les gardes de truthiness avant comparaison ou autorisation relationnelle. |
| `permissions.ts:30` | Le garde `role != null` est redondant avec `includes`, qui refuse `null` et `undefined` dans la liste de rôles. |
| `qualification.ts:441` | Le test `publicSpace === "unknown"` est dans la branche qui exige déjà une formalité déterminative, laquelle ne peut être créée sans `public_domain`; ce cas ne peut donc pas atteindre ce test. |

### Mesure ciblée des scénarios critiques — 2026-12-23

Le périmètre et son fingerprint 8dffe057b9bcb1cd77246dffce46093c2783f80fff041956947d50a24f3abb3c
sont restés identiques pendant la comparaison. Les seules entrées modifiées
entre les deux mesures sont les tests de permissions et de qualification ; le
code runtime et la configuration Stryker sont inchangés.

| Fichier | Avant Killed / Survived / NoCoverage | Après | Score avant → après |
| --- | ---: | ---: | ---: |
| impact-calculators.ts | 132 / 7 / 1 | 132 / 7 / 1 | 94,96 % → 94,96 % |
| action-update-status.ts | 13 / 0 / 0 | 13 / 0 / 0 | 100,00 % → 100,00 % |
| qualification.ts | 24 / 35 / 1 | 60 / 0 / 0 | 40,68 % → 100,00 % |
| permissions.ts | 95 / 15 / 0 | 103 / 7 / 0 | 86,36 % → 93,64 % |
| **Total** | **264 / 57 / 2** | **308 / 14 / 1** | **82,24 % → 95,65 %** |

Le taux de mutants tués sur l'ensemble passe de 81,73 % à 95,36 % (+13,63
points). Aucun timeout ni erreur d'exécution n'a été observé. Les tests ajoutés
ont éliminé 43 survivants et un NoCoverage. La qualification d'un gestionnaire
SNCF sans nom n'était pas exercée; elle l'est maintenant avec son libellé de
repli et son canal à confirmer. Les contrats d'exception locale et de
nettoyage participatif vérifient maintenant leurs statuts, autorités, sources,
portées et canaux publics.

La commande conserve FAIL contre la baseline historique : le score courant
(95,65 %) reste sous 97,32 %, et les fichiers mutés ont évolué depuis
sourceCommit f31cf7f7aa3e67a0a89eae71b91403d416713ec8. L'échec était déjà
présent dans la mesure avant ajout des tests (82,24 %). La baseline n'a pas été
abaissée ni remplacée. Les rapports observés se trouvent sous
artifacts/quality-hardening/mutation/stryker-report.json; leur provenance est
WORKTREE_LIVE_NOT_ATTRIBUTABLE car des modifications étrangères restent dans
le checkout. Ces résultats permettent la comparaison locale du lot mais ne
constituent pas une attestation attribuée au SHA publié.

Les 14 mutants survivants après lot sont qualifiés comme suit : sept de
impact-calculators.ts sont équivalents selon les invariants ci-dessus. Six de
permissions.ts le sont aussi : les deux variantes de longueur restent falsy
pour un identifiant vide, includes refuse le rôle absent, l'absence du garde
sur userId ne peut faire correspondre null à une chaîne, et le short-circuit
sur userId garantit la présence d'identity. Le septième mutant remplace le
fallback vide de normalizeUserId par un marqueur synthétique. Il ne peut
changer un résultat que si un identifiant d'organisateur vaut exactement ce
marqueur. Les consommateurs alimentent ces fonctions avec l'identité Clerk et
les colonnes organizer_clerk_id (notamment attendance-registry/route.ts et
actions/persistence/create.ts); l'équivalence est donc liée à ce contrat
d'identité, et n'est pas affirmée pour les chaînes arbitraires du type pur.
Aucun test n'a été ajouté pour fabriquer un identifiant correspondant au
marqueur Stryker. Le mutant NoCoverage de impact-calculators.ts:140 reste le
retour « none » inatteignable après validation de la mesure. Aucun survivant
de qualification.ts ou action-update-status.ts ne reste dans les plages
mesurées.

La baseline versionnée est le seuil ratcheté issu d'une mesure identifiée ; le
rapport JSON de la commande reste la preuve de l'exécution courante. Une baisse
du score Stryker, une augmentation de `NoCoverage`, un timeout, une erreur
d'exécution ou une baseline stale sont bloquants. Le score n'est pas un
objectif arbitraire de 100 % ; chaque survivant reste un élément d'audit. Une
assertion n'est ajoutée que lorsqu'elle protège un comportement métier réel,
jamais pour tuer artificiellement un mutant statique.

La mutation reste hors `checks:development`, hors de la CI push quotidienne et hors du
FULL courant. Sa mesure réelle reste une validation manuelle/pré-release
explicite ; elle ne doit pas être rendue silencieusement non bloquante pour
entrer dans un mode quotidien.
