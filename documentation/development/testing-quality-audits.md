# Audits et preuves CI

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — provenance et preuves d'audit.

### Audits qualité et artefacts locaux

Le runner borné `scripts/audits/run-quality-audit.mjs` orchestre les engines
existants sans recopier leurs algorithmes :

```bash
npm run audit:quality -- dead-code
npm run audit:quality -- duplication
npm run audit:quality -- top-heavy
npm run audit:quality -- complexity
npm run audit:quality -- cycles
npm run audit:quality -- maintainability
npm run audit:quality -- type-safety
npm run audit:quality -- hotspots
npm run audit:quality -- testability
npm run quality:structure -- --dry-run
npm run audit:quality -- structure
npm run audit:quality -- coverage
npm run audit:quality -- ui-density --scope=web
npm run audit:quality -- ui-density --scope=mobile
npm run audit:quality -- ui-density --scope=all
npm run audit:quality -- all
npm run audit:quality -- all --scope=web
npm run audit:quality -- all --scope=mobile
```

Le mode `coverage-duplication` est également disponible : il rapproche les
mesures de couverture et les occurrences jscpd sans déclencher de tests par
défaut. Les options de mesure, de fichiers et de référence Git sont portées
par ce mode. À la révision examinée le 17 décembre 2026 (`80507611`),
`all` sélectionne les cinq gates historiques et les sept auxiliaires,
puis agrège l'architecture et la documentation ; il n'inclut pas encore
`coverage-duplication`. Le catalogue de modes du runner reste la référence
pour les commandes effectivement disponibles.

### Convergence des audits et intégrité des périmètres (PLAN)

Cette section définit la cible en cours de réalisation ; elle ne décrit pas
des commandes déjà disponibles ni une réception acquise.

L'orchestrateur existant doit devenir le point d'entrée de tous les
diagnostics généraux de qualité logicielle. Maintenir un seul catalogue
de producteurs, avec identifiant, dépendances, applicabilité, périmètres,
coût, politique et preuves ; les profils sont des sélections de ce catalogue.
Les commandes unitaires et les ratchets spécialisés restent compatibles.

| Profil cible | Diagnostics principaux |
|---|---|
| `all` | Union de tous les diagnostics généraux applicables et projections conjointes, y compris les auxiliaires. |
| `architecture` | Intégrité du périmètre, nommage, intégrité des chemins, graphe d'import, frontières, cycles, structure, modularité, top-heavy. |
| `code` | Nommage, dead code, duplication, complexité, maintenabilité, type safety, cycles, top-heavy. |
| `testing` | Couverture, duplication des tests, tests identiques, testability, métriques des modules et mutation. |
| `coverage-duplication` | Rapport conjoint ciblé, sans second scan des producteurs déjà exécutés. |
| `debt` | Priorisation des findings, hotspots, modularité et signaux de qualité/maintenabilité/tests. |
| `integrity` | Scope integrity, intégrité des chemins, nommage, cohérence des preuves et configurations, gouvernance et dérive des références. |
| `documentation` | Maintenabilité documentaire, gouvernance, dérive des références et routes. |
| `ui` | UI density et signaux de complexité et maintenabilité des interfaces. |
| `changed` | Contrôles applicables au diff attribué, y compris ses dépendances et impacts transversaux. |

Inclure notamment les producteurs actuels de graphe d'import, frontières,
intégrité des chemins, nommage, modularité, métriques de modules, mutation,
gouvernance documentaire et dérive des routes. Ne pas traiter les audits de
quotas, les opérations distantes ou les mutations de données comme des
diagnostics généraux. La réception de lot garde son entrée spécialisée
`check:reception` et consomme les preuves de l'audit lorsque le contexte
d'attribution est disponible ; elle ne devient pas un verdict global de dette.

Cible des sélecteurs communs : `--scope=all|web|mobile|node|python|sql`,
`--files=...`, `--base-ref=<SHA>`, `--changed`, `--measure`,
`--strict`, `--json`. Un sélecteur non applicable doit être refusé ou
explicitement qualifié, jamais ignoré en silence. Un périmètre vide ne
déclenche pas un scan global. Le filtrage d'un rapport ne réduit pas
artificiellement le périmètre du producteur ni sa baseline.

**Intégrité du périmètre.** Le diagnostic cible
`npm run audit:quality -- scope-integrity` réconcilie l'inventaire Git,
la classification canonique (voir [conventions de modularisation](./conventions-modularisation.md)),
les sélections attendues et les sorties réellement analysées par chaque
producteur. Une exclusion est motivée par l'applicabilité réelle du contrôle,
non par une heuristique de chemin seule. Distinguer fichier mesuré,
`EXCLUDED_JUSTIFIED`, `NOT_MEASURED`, `UNCLASSIFIED` et
`INCONSISTENT`. Un rapport qui ne liste que les findings ne prouve pas
l'exhaustivité des fichiers sans finding. Tester la suppression volontaire
d'une extension, d'une racine ou d'une catégorie ainsi que les collisions,
les supports de test et les fichiers exécutables sous des répertoires data.

**Exécution et coût.** Résoudre les dépendances avant l'exécution ; réutiliser
l'inventaire, les graphes, les résultats et les preuves compatibles pour un
même SHA, une même politique et un même périmètre. Chaque producteur est
exécuté au plus une fois par identité de mesure dans un run. La couverture,
la duplication et leur projection conjointe partagent les mêmes mesures.
Complexité, maintenabilité, hotspots et projections d'architecture réutilisent
les résultats amont. Par défaut : diagnostics statiques et preuves compatibles,
sans campagne lourde implicite. `--measure` actualise les mesures manquantes
ou périmées selon les budgets applicables ; les campagnes de mutation lourdes
requièrent un choix d'exécution explicite, et les suspensions V8/E2E restent
inchangées. Aucun FULL, déploiement ou changement de baseline n'est induit.

**Preuves et résultats.** Distinguer la complétude, le succès technique de
l'exécution et le verdict des politiques. Une mesure non applicable, absente,
périmée ou échouée n'est jamais un zéro finding ni un PASS implicite. Conserver
les manifestes, rapports et projections de l'index existants, liés au SHA et
au run, sans second inventaire persistant. Les findings issus de plusieurs
producteurs sont consolidés par cause, owner et fichier, sans perdre les
sources ni confondre dette préexistante et régression. Le profil `all`
dérive de l'ensemble des diagnostics généraux enregistrés, pas d'une liste
manuelle concurrente ; tester cette exhaustivité et l'absence de double
exécution, y compris lorsque le catalogue évolue.

**Photographie de référence.** Une fois les corrections reçues, exécuter
`npm run audit:quality -- all --measure` sur un candidat propre et identifié
de main. Vérifier la réutilisation, les omissions et la provenance, puis
actualiser l'index qualité. Fournir les numérateurs/dénominateurs de couverture
et les métriques de duplication par fichier, catégorie et runtime ; identifier
les causes communes, la criticité et les groupes de correction. Séparer
élargissement de périmètre, reclassification, dette historique et régression
réelle. Une mesure incompatible reste non comparable. Ne pas corriger les
findings ni réinitialiser les baselines pendant cette photographie. La
réduction de dette suit ensuite le protocole de campagne ci-dessous.

La cible devient CURRENT uniquement lorsque les producteurs, profils,
attestations et tests correspondants sont vérifiés. Les performances sont
mesurées de bout en bout, y compris le stockage et la préparation.

### Exécution et artefacts actuels (CURRENT)

Pour diagnostiquer la mémoire d'une exécution complète, définir
`CMM_QUALITY_AUDIT_MEMORY=1`. Le runner échantillonne le RSS, le heap et la
mémoire externe pendant chaque moteur, sérialisation de rapport, agrégat et
projection d'index, puis journalise les pics observés et les deltas.
Si Node s'arrête pendant une phase, son dernier marqueur
`QUALITY_AUDIT_PHASE_START` localise l'étape active. Ces compteurs ne changent
pas la limite mémoire configurée.

Le sélecteur `--scope=web|mobile|all` est commun aux audits applicatifs.
Web et Mobile restent des rapports attribuables séparément ; `all` conserve le
verdict monorepo historique. Les engines qui lisent une baseline monorepo ou
un graphe transversal conservent cette portée dans `transverse`/`roots` et ne
fabriquent pas de baseline applicative par simple filtrage. Les catégories
scripts, E2E, documentation, vendored et infrastructure commune sont donc
signalées comme transversales dans les projections, sans être comptées deux
fois dans Web ou Mobile.

Les audits capturent immédiatement `auditedHead` et peuvent démarrer dans un
checkout dirty, avec des fichiers untracked, des commits locaux non publiés,
`HEAD != origin/main` ou un autre writer actif. Aucun de ces états ne bloque
le runner ni la lecture offline d’un finding historique. `manifest.json`
conserve le couple `auditedHead`/`runId`, le statut de chaque engine, la
provenance de lecture et la classe du résultat : `COMMITTED_SNAPSHOT` pour un
arbre Git immuable explicitement ciblé, `WORKTREE_LIVE` pour le checkout
courant, `FAILURE` pour un échec et `SKIPPED_BY_POLICY` pour un contrôle non
exécuté. La classe `MEASURED` décrit un résultat produit par le moteur ; elle
ne constitue pas une preuve de publication ni une attestation de propreté du
checkout.

Les artefacts locaux régénérables sont écrits sous
`artifacts/quality-audits/<auditedHead>/` avec les noms plats
`<audit>--<runId>--manifest.json`, `<audit>--<runId>--report.json` et
`<audit>--<runId>--summary.md` : `manifest.json`
contient la provenance, le statut et l’identité du run, `report.json`
conserve le résultat brut de la gate et `summary.md` en est la projection
lisible. Le mode `all` ajoute le même triplet avec `audit=all`. Aucun
sous-dossier d’exécution ou de moteur n’est créé. Le `runId`, l’écriture
atomique et le même verrou de rétention coordonne l’enregistrement des
marqueurs avec l’inventaire, la migration et la suppression ; un démarrage ne
peut donc pas se glisser entre le dernier contrôle d’inactivité et une
suppression. Un marqueur dont l’owner du même hôte est démontré absent peut
être récupéré ; l’ancienneté seule ne suffit jamais et les owners ambigus ou
invérifiables sont préservés avec diagnostic. Après chaque audit, le runner
classe les SHA par `generatedAt`, migre les variantes legacy reconnues et
conserve les trois SHA les plus récents, ainsi que, en complément, le SHA du
dernier run `all` complet et valide identifiable par ses manifestes, son rapport
agrégé et son résumé. Un run `all` terminé avec un verdict `FAIL` reste
éligible ; aucune provenance particulière ni liste fixe d'auxiliaires n'est
exigée. Le plafond normal est donc de trois ou quatre SHA hors exécutions
actives ou ambiguës. Le résultat de rétention expose additivement l'identité
protégée (`auditedHead`, `runId`, `generatedAt`) du dernier `all`, lorsqu'il
existe. Les fichiers inconnus, liens symboliques, collisions et archives sont
préservés avec un diagnostic explicite. Le radar
exige les cinq manifestes et rapports du même `runId` et du même `auditedHead`,
en privilégiant le run complet et le plus récent ; en l’absence de rapport
cohérent, il conserve `NOT_MEASURED`. Ces artefacts ne sont pas versionnés et
ne sont pas une source de
vérité ; les baselines, justifications et seuils des engines restent les
seules sources normatives. Un audit local ne remplace pas
une preuve `PUSH_CANDIDATE` ou FULL, et aucune baseline ou justification n’est
mise à jour automatiquement. `attentionRequired: false` signifie qu’aucun
delta top-heavy ni REVIEW non qualifié nécessitant une nouvelle analyse n’a
été observé, pas que la dette historique de fichiers volumineux est absente.

Les audits auxiliaires restent non bloquants et ne modifient pas les verdicts
des cinq gates historiques. `maintainability` distingue la complexité
cognitive, les défauts locaux et leurs relations avec la complexité
cyclomatique et la longueur de fonction. `type-safety` sépare strictement les
findings `TYPE_SAFETY` et `ASYNC_SAFETY`, sans double comptage dans l'index.
La couverture maintenabilité inclut les fichiers `.ts`/`.tsx` des racines Web et
mobile ainsi que les `.mjs` sous `scripts/`. Les scripts sont mesurés à titre
informatif par le même moteur ESLint/SonarJS, sans extension du ratchet
historique `quality:complexity` ni modification d'une baseline. Le rapport
conserve `sourceRoots`, l'engine et sa version, les identités de fonctions, les
lignes et les diagnostics. `maintainabilityStatuses` distingue explicitement
`PRESENT` de `NOT_MEASURED` pour un type hors périmètre ou un parseur invalide ;
un fichier non couvert n'est donc jamais interprété comme un PASS.
Le rapport `maintainability` contient aussi `controlFlowProfiles`, une mesure
descriptive AST par fonction. Elle réutilise exactement l'identité v2, les
lignes de début/fin et le fichier des métriques de complexité ; son champ
`relation` rapproche donc, lorsque la preuve existe, la complexité cyclomatique
et la longueur de fonction sans les recalculer. Le profil compte précisément :

- un `if` par `IfStatement` (un `else if` est donc un second `if` ; `else` seul
  ne compte pas) ;
- un `switch` par `SwitchStatement`, puis un point par `CaseClause` ou
  `DefaultClause` ;
- un point pour chaque boucle `ForStatement`, `ForInStatement`,
  `ForOfStatement`, `WhileStatement` ou `DoStatement` ;
- un point par `ConditionalExpression` (ternaire) et par `CatchClause` ;
- un point pour chacun des opérateurs courts `&&`, `||` et `??` représentés par
  un `BinaryExpression`.

La profondeur augmente lorsqu'un de ces nœuds est rencontré dans le sous-arbre
d'un autre point de décision. `nestedDecisionCount` compte les décisions de
profondeur supérieure à un. La distribution est calculée pour chaque instruction
directe du bloc de fonction (ou pour le corps expression d'une arrow function) ;
les fonctions imbriquées sont profilées séparément et ne gonflent pas le profil
du parent. `busiestSubtree` est le sous-arbre qui contient le plus de décisions,
départagé par sa position source. Les lignes, les locations, les catégories et
les ordres sont déterministes. Un type de fichier non supporté ou une erreur de
parse reste `NOT_MEASURED`. Cette mesure ne reproduit pas CodeScene, n'ajoute
aucun seuil, score, coût futur ou gate, et ne crée pas de candidat décisionnel
sans un finding existant.
Une exception `fire-and-forget` exige à la fois une justification locale et
une expression AST commençant par `void`; le commentaire seul ne neutralise
pas une promesse flottante. Les suppressions ESLint justifiées sont reconnues
uniquement après extraction de leur justification explicite. `hotspots` mesure
l'activité Git du SHA audité
sur une fenêtre de 180 jours, les changements substantiels à partir de 20
lignes et l'activité élevée à partir de 5 commits ; ces seuils sont
descriptifs, sans ratchet ni score global opaque. Il corrèle activité, dette
structurelle, métriques de taille/complexité et couplage architectural quand la
preuve existe, tandis que la récurrence multi-run reste `NOT_MEASURED` sans
série attribuable. Le rapport sépare `trackedFilesExamined` (fichiers suivis
examinés), `filesReported` (lignes détaillées effectivement publiées),
`highActivityFiles`, `hotspotCandidates` et `structuralDebtFiles`. Une métrique
`functionLength` ne devient un signal de dette que si elle dépasse la cible
applicable de la politique de complexité ou si un finding `functionLength`
existe déjà. Sans rapports structurels exploitables, l'activité reste mesurée
mais la dette est `NOT_MEASURED`; `NONE` est réservé à une absence prouvée par
un ensemble complet de rapports exploitables. `testability` réutilise uniquement les métriques de modules,
couvertures et rapports de mutation attribuables au SHA exact ; l'absence,
l'obsolescence ou la non-attribution d'une preuve reste `NOT_MEASURED` et aucun
runner de test n'est relancé par l'audit.

`structure` réutilise `folderMeasures`, les chemins sources directs/récursifs
et les arêtes locales de `architecture-audit.mjs` pour décrire profondeur,
concentration, préfixes fonctionnels et relations d'import. Les signaux `15`/
`25` fichiers directs, `>75 %` de concentration sur au moins `8` fichiers
récursifs et la diversité fonctionnelle restent descriptifs ; la revue exige
plusieurs familles concordantes et n'est jamais une recommandation de
réorganisation fondée sur le seul nombre de fichiers. Les conventions Next.js
et Expo, assets, migrations, vendor et fichiers générés sont hors décision.
Le rapport reste `PASS` non bloquant et expose ses chemins et métriques.

Le même `collectImportGraph` extrait les imports via l'AST TypeScript et
détaille chaque import local non résolu avec
son fichier, sa ligne, son spécificateur et son scope (`web`, `mobile` ou
`scripts`). Chaque cas est classé `BROKEN_REFERENCE`,
`EXPECTED_EXTERNAL_OR_ASSET`, `RESOLVER_LIMITATION` ou `NOT_MEASURED`, avec une
raison et un chemin candidat lorsque ces éléments sont établis. L'alias `@/`
est résolu selon le `tsconfig` Web, et les fixtures utilisent leur `tsconfig`
imbriqué. Mobile réutilise le `tsconfig` Expo ; un alias absent ou un candidat
de suffixe `.ios`, `.android` ou `.native` reste une limite de résolution tant
que le contexte Metro ne tranche pas. Les scripts suivent le `tsconfig` le plus
proche lorsqu'il existe ; sans config, un import ESM Node doit nommer son
extension. Les imports de ressources existantes hors graphe de code sont
`EXPECTED_EXTERNAL_OR_ASSET`. Les sorties générées ou de build ne sont pas
déclarées cassées sans preuve. Les sources sous `fixtures/` et les fichiers dont
l'AST porte des diagnostics restent `NOT_MEASURED` pour la résolution runtime.
Le résumé CLI expose les compteurs et des exemples ; le
détail reste dans `imports.unresolvedImportAudit`. Cette dimension est
descriptive : elle ne corrige aucun import, n'ajoute aucune exclusion ni gate et
ne change pas les champs existants du graphe ou leurs projections Quality Index.

`coverage` est une projection auxiliaire rapide et non bloquante : elle
réutilise les rapports existants Web, mobile, Node et Python après validation
en lecture seule, sans relancer Vitest, c8, pytest, Stryker ou les cinq
scanners. Elle conserve séparément `statements`, `branches`, `functions` et
`lines`, distingue `MEASURED`, `NOT_MEASURED`, `STALE_EVIDENCE`,
`EVIDENCE_UNVERIFIED` et `MEASUREMENT_FAILED`, et classe les branches LCOV
`BRDA` non couvertes par scope, fichier, ligne, bloc et branche. Cobertura est
agrégé à partir des conditions de branche réellement présentes ; aucune nature
de condition n'est inférée. Une alerte informative est émise strictement sous
80 % pour une métrique vérifiée et strictement au-dessus de 3 % pour la
duplication. Les valeurs exactes 80 % et 3 % restent propres ; aucun de ces
seuils ne modifie les verdicts, baselines, ratchets ou règles de publication
des cinq gates. Les rapports absents ou non attribuables produisent un
diagnostic de disponibilité, jamais une couverture à 0 %. Le rapport de
duplication est réutilisé quand il existe déjà dans le même run ; `jscpd` n'est
pas relancé.

`ui-density` est un auxiliaire descriptif fondé sur l'AST TypeScript des JSX/TSX
du SHA audité. Il produit le triplet habituel JSON/manifest/Markdown et peut
être lancé sur `web`, `mobile` ou `all`. Le rapport détaille les textes statiques
par composant et zone, les paragraphes et aides de champs longs, les répétitions,
les termes internes, les blocs de texte avant un candidat d'action principale et
la densité secondaire relative aux titres, données et actions. Les signaux sont
classés `P1_REVIEW`, `P2_REVIEW` ou `P3_REVIEW` selon les heuristiques suivantes :

| Signal de revue | Heuristique indicative |
| --- | --- |
| Paragraphe long | Dès 240 caractères ; priorité P1 à partir de 460 |
| Aide de champ longue | `helperText`/`hint` dès 140 caractères ; priorité P1 à partir de 220 |
| Plusieurs blocs avant une action | Au moins deux blocs statiques de 40 caractères avant le premier bouton ou composant explicitement marqué `primary`/`important` ; c'est un candidat heuristique |
| Description répétée | Description, sous-titre ou aide identique d'au moins 48 caractères, répétée dans le composant |
| Réserve générique répétée | Phrase générique reconnue présente plusieurs fois dans le composant |
| Terme interne visible | Au moins une occurrence statique ; priorité P1 à partir de trois occurrences |
| Densité secondaire relative | Au moins 300 caractères secondaires et ratio d'au moins 3:1 sur titres, données et actions statiques |
| Volume statique | Au moins 1 200 caractères statiques non protégés dans un composant |

Ces seuils heuristiques n'ajoutent ni baseline ni ratchet ni verdict qualité.
Les surfaces sont classées séparément en transactionnelles, pédagogiques,
méthodologiques, légales ou générales. Les signaux de longueur et de densité ne
sont pas émis automatiquement pour les surfaces légales, pédagogiques et
méthodologiques. Les paragraphes et aides avec des termes de sécurité,
d'accessibilité, d'erreur ou d'obligation restent dans les métriques, mais sont
exclus des signaux de longueur et de volume.

Les classes statiques `sr-only` excluent leur texte du total visible et des
signaux ; ce volume est rapporté séparément comme texte réservé aux lecteurs
d'écran. Les classes responsive telles que `sr-only sm:not-sr-only` restent
comptées, car leur contenu est visible à certains seuils. Les routes françaises
de confidentialité sont classées comme surfaces légales. Un échec du scan
global est compté comme un échec de mesure, distinct du nombre de fichiers
présents ou non mesurés ; il conserve son statut non bloquant et appelle une
revue explicite dans le Quality Index.

Les extraits JSX décodent les références de caractères usuelles et chaque signal
porte une ligne de navigation dans son fichier, avec la ligne du composant en
repli lorsqu'une heuristique ne pointe pas un bloc précis.

Le parseur compte le texte JSX statique et certaines propriétés textuelles
explicites. Les libellés réservés aux technologies d'assistance ne sont pas
comptés comme du texte visible. Les traductions, expressions, valeurs dynamiques et branches
conditionnelles sont signalées comme non mesurées ; elles ne sont jamais
converties en une valeur de rendu supposée. La route n'est renseignée que pour
un fichier Next `page.tsx`/`page.jsx` traçable ; autrement elle vaut `null`.
Les fichiers de test, fixtures, stories et sources générées sont exclus. Les
erreurs de parse restent `NOT_MEASURED` dans un rapport non bloquant. Les métriques
sont des proxys du source, pas une preuve de densité visuelle, et ne modifient
aucun des cinq verdicts historiques. Le mode `all` inclut le rapport dans
l'agrégat et le Quality Index avec son état descriptif, sans convertir ses
signaux en findings de gate.

`audit:quality -- all` produit en plus, après les triplets des cinq gates et
des auxiliaires présents, puis le triplet agrégé, une projection non normative
dans le même SHA :
`quality-index--<runId>--index.json` et
`quality-index--<runId>--summary.md`, ainsi qu'un ZIP complet du run :
`quality-index--<runId>--bundle.zip`. Cette projection est une vue par fichier,
domaine et relation prouvée ; elle réutilise les résultats déjà calculés et la
fonction de corrélation du radar. Elle distingue `PRESENT`, `NONE`,
`NOT_MEASURED`, `NOT_APPLICABLE` et `OUT_OF_INSTRUMENTATION`, conserve les deux vues top-heavy (verdict
initial et réévaluation dérivée), et ne transforme pas une erreur de gate en
mesure nulle. Une projection ne peut pas modifier les rapports, manifestes,
baselines, justifications ou seuils. Si un run de développement est incomplet,
le runner conserve les gates et expose l'erreur de projection ; la projection
offline, elle, refuse tout run incomplet ou incohérent et exige l'identité
exacte du couple demandé, sans exiger artificiellement une reproductibilité
ou un `origin/main` égal au SHA audité.

Le résumé Markdown de cette projection commence par une synthèse de triage
bornée à dix candidats par catégorie : `Code` (runtime et data/config),
`Tests` (taille et findings structurels), `Documentation` (documents longs
séparés entre `CURRENT/PLAN` et `HISTORY/AUDIT`) et `Fonctions` (findings
`functionLength` et `complexity` effectivement mesurés). Elle n'ajoute aucun
score numérique, seuil, baseline, scanner ou gate. Chaque ligne distingue le dépassement
quantitatif, la décision architecturale humaine lorsqu'elle est déjà présente
dans l'index, et la preuve disponible ; `NOT_MEASURED`, `STALE_EVIDENCE` et
`NOT_STATED` ne sont jamais convertis en défaut ou en décision de monolithe.
Les détails restent dans l'index complet et les sections détaillées du résumé.

La projection ajoute également `triage.decision`, une aide à la décision
informative et additive, attribuée au même couple `auditedHead`/`runId`. Elle
conserve le jeu JSON complet des candidats ; le résumé Markdown peut limiter
chaque vue aux dix premiers candidats sans supprimer les données de l'index.
Deux axes restent indépendants :

- `benefitPotential` décrit uniquement le potentiel observé : impact démontré,
  réduction de dette potentielle, fichiers et findings reliés, activité hotspot,
  et mesures exactes disponibles. Pour la duplication, le groupe est la paire
  native `(scope, fingerprint)` ; `occurrencePairs`, `uniqueFiles` et
  `distinctLinesAcrossFiles` sont séparés. Les intervalles de lignes recouvrants
  sont fusionnés par fichier. Cela ne prouve ni une cause racine commune, ni des
  lignes supprimables, ni une économie future ;
- `effort`, `validationEffort` et `confidence` sont séparés du bénéfice. L’effort ne contient pas de
  durée inventée : il vaut `APPARENTLY_LIMITED`, `SIGNIFICANT`,
  `NOT_APPLICABLE` ou `NOT_ESTIMABLE`; `validationEffort` vaut `TARGETED`,
  `REINFORCED` ou `NOT_ESTIMABLE`. Une preuve périmée, absente ou non
  attribuable conserve `NOT_ESTIMABLE` et `REVIEW_REQUIRED` ;
- `prudence.level` vaut `R1`, `R2`, `R3`, `R4` ou `REVIEW_REQUIRED`. Il est
  déduit des responsabilités observées dans le fichier, sa projection
  architecturale et le finding, pas du seul nom de dossier. Un groupe traversant
  plusieurs responsabilités conserve le niveau le plus élevé justifié ; une
  partie indispensable indéterminée reste `REVIEW_REQUIRED` ;
- `proposedPriority` vaut `P0` à `P3` ou `REVIEW_REQUIRED`. `P0` exige une
  preuve structurée, attribuable et explicitement confirmée conjointement pour
  le défaut et sa criticité. Le périmètre actuel ne fournit pas ce contrat de
  preuve : aucun P0 n'est donc inféré à partir d'un champ libre, d'un nom de
  propriété, d'un `FAIL`, d'une complexité, d'un seuil, d'un fingerprint ou d'un
  niveau R4. Ces priorités ne remplacent pas les statuts originaux des moteurs.

Les vues Markdown sont `Gains rapides et maîtrisés` et `Corrections importantes
sous revue renforcée`. La première applique la règle déterministe
`P1 + R1/R2 + APPARENTLY_LIMITED + confiance HIGH + CORRECT`. La seconde
conserve les `P0/P2`, les niveaux `R3/R4`, les responsabilités indéterminées,
les décisions `REVIEW_FIRST`/`INVESTIGATE` et les preuves manquantes. Une
justification humaine `KEEP_INTENTIONAL` ou `NO_ACTION_NOISE` reste la décision
existante ; elle ne peut pas être inventée par le classement. Les décisions
`COHESIVE_SINGLE_FILE` et `DEFERRED_SPLIT` du registre de modularisation ne
déclenchent jamais une recommandation automatique de scission.

Le classement est non bloquant et reproductible offline. Il ne crée aucune
nouvelle baseline, exclusion, justification, règle de moteur ou source de
vérité. Un contrôle `cycles` `SKIPPED_BY_POLICY` produit seulement un candidat
de manque de mesure avec la recommandation `INVESTIGATE` ; il ne produit ni
cycle fictif ni preuve d’absence.

Une comparaison historique optionnelle peut être demandée lors de la projection
offline avec deux couples exacts :

```bash
npm run report:quality-index -- --offline --sha=<CURRENT_SHA> --run-id=<CURRENT_RUN_ID> \
  --previous-sha=<PREVIOUS_SHA> --previous-run-id=<PREVIOUS_RUN_ID>
```

Elle lit les artefacts existants des deux runs, sans scanner supplémentaire ni
base historique. Elle n'est exploitable que lorsque les deux rapports de
maintenabilité et de complexité ont des identités `path/functionIdentity`
exactement communes, des versions d'engine, règles, policy et racines de
couverture comparables, et une provenance `COMMITTED_SNAPSHOT` attestée par
les manifestes. Un run `WORKTREE_LIVE`, un SHA identique, une preuve périmée,
un schéma différent, une mesure partielle ou une fonction renommée sans
identité commune restent `NOT_MEASURED` ou `NOT_COMPARABLE` avec une raison
explicite ; aucune valeur, amélioration ou correspondance approximative n'est
inventée. Les profils de contrôle de flux ne sont comparés que lorsqu'ils sont
présents dans les deux runs. La vue `comparison` de l'index et
`triage.decision.historicalComparison` sont informatives : elles ne modifient
ni le verdict initial, ni les gates, ni les hotspots, ni les décisions
architecturales humaines, et une dégradation ne produit jamais à elle seule
une priorité critique.

Le mode `all` conserve aussi dans le rapport agrégé une dimension documentaire
non bloquante, calculée sur les fichiers Markdown et MDX suivis par Git du SHA
audité. Elle mesure les lignes, octets, titres, profondeur, sections, liens
internes et références invalides vérifiables, puis classe les documents selon
les marqueurs de cycle de vie explicitement présents (`CURRENT`, `PLAN`,
`AUDIT`, `HISTORY`, `SNAPSHOT`, `ADR`, `GENERATED`). Un statut absent reste
`NOT_STATED` ; aucune scission ou modification du document audité n'est
automatique. Les seuils documentaires expérimentaux sont `SURVEILLANCE` à
partir de 601 lignes, `REVIEW_REQUIRED` à partir de 1 001 et
`ARCHITECTURE_REVIEW` à partir de 1 501. Un run historique sans cette
dimension est projeté en `NOT_MEASURED`.

La même analyse examine, sans gate supplémentaire, les contrats critiques dont
un owner est identifiable dans le code : RPC privilégiées, consommateurs RPC,
privilèges RPC non établis, autorisations, services partagés et calculs
scientifiques. Un appel `.rpc()` classe le code appelant comme
`RPC_CONSUMER` et ne prouve jamais le privilège de la fonction appelée. Pour
une définition SQL, `SECURITY DEFINER`/`INVOKER` décrit le mode d'exécution et
les `GRANT EXECUTE` de la migration documentent les rôles explicitement visés ;
ni l'un ni l'autre ne suffit à établir l'ACL effective après l'application de
toutes les migrations. Le rapport conserve ces preuves avec leurs chemins et
lignes, mais classe le privilège effectif `RPC_PRIVILEGE_UNESTABLISHED` tant
qu'il n'est pas établi à l'échelle de la base. Les GRANT mixtes ne deviennent
donc jamais un accès exclusivement privilégié du seul fait qu'ils incluent
`service_role`.

Les définitions `CREATE [OR REPLACE] FUNCTION` des migrations sont conservées
comme historique versionné par fichier, ligne, schéma et signature d'entrée.
Le replay des seules migrations canoniques retient la dernière définition
source par identité, respecte les surcharges, les remplacements et les
`DROP FUNCTION`, et ne compte pas chaque version comme RPC `CURRENT`. Une
dernière définition source reste un candidat de migration, pas une preuve de
présence effective en PostgreSQL : sans preuve de catalogue correspondant au
SHA audité, `databasePresence` et le statut restent `NOT_MEASURED`. Les preuves
pgTAP/CI d'un autre SHA ne démontrent pas l'état de cette base. L'historique
détaillé est conservé dans `contractInventory.sqlMigrations.occurrences`.

Les fichiers TS/TSX sous
`documentation/specs/empreinte-ia/CANDIDATS_LOT_*` et
`CANDIDATS_LOTS_*` restent archivés comme provenance de candidats non intégrés,
mais ne participent pas à la découverte runtime. La preuve d'une référence vers
un fichier de test dans le code est rapportée séparément de la preuve de tests
dans un document CURRENT. Une référence au code de test ne prouve ni son
exécution ni sa couverture ; aucune suite de tests métier n'est créée par cet
audit.

Les cycles de vie sont extraits des déclarations de statut explicites dans
l'en-tête du document (par exemple `Statut documentaire : CURRENT`,
`Statut documentaire — AUDIT historique` ou un champ frontmatter
`status: CURRENT`). La déclaration est reconnue par son libellé et son
séparateur ; une occurrence d'un statut dans une phrase, une liste ou un bloc de
code ne suffit pas. Les listes de vocabulaire de
`documentation/README.md` et des skills ne sont pas des déclarations; l'absence
de marqueur reste `NOT_STATED`, et plusieurs statuts explicites contradictoires
ne sont pas réduits à `CURRENT`.

Le parseur des liens Markdown respecte les parenthèses équilibrées d'une
destination, notamment les groupes de routes Next.js. Le rapport distingue les
fichiers présents ou absents, les destinations vers un dossier, les routes
applicatives reconnues et les références non vérifiables. Les constats restent
attribués au document et à sa ligne ; la provenance `CURRENT`, historique ou
vendor est conservée dans le triage sans neutraliser les preuves du JSON.

`DOCUMENTED` exige une attribution exacte au chemin du fichier source ou à un
symbole non ambigu, une preuve runtime `CURRENT` lorsque le contrat dépend de
l'état PostgreSQL, un document explicitement `CURRENT`, puis des preuves
localisables pour chaque dimension requise dans la section qui porte cette
attribution. Les correspondances de basename et les mots-clés d'autres
documents ne sont pas agrégés. `REVIEW_REQUIRED` conserve les références et
raisons en cas de contradiction, cycle non courant, lien invalide ou dimension
manquante; `NOT_MEASURED` conserve la raison lorsque l'attribution, le cycle ou
le privilège n'est pas établi. La synthèse ordonne les revues `REVIEW_REQUIRED`
par AuthZ/RLS et RPC, contrats scientifiques, puis autres owners ; cet ordre
n'altère ni les statuts ni les compteurs. Le Quality Index projette ces états et leurs
références de façon additive, sans ajouter de gate ni modifier les cinq verdicts
historiques.

La revue ponctuelle, strictement read-only, est disponible avec
`npm run audit:documentation -- --dry-run`; elle n'écrit aucun artefact et ne
modifie pas les cinq gates historiques.

En mode `all`, l'index enrichit également chaque fichier et domaine avec le
graphe TypeScript canonique de `generate-architecture-import-graph.mjs`, lu sur
le SHA Git exact du run, et l'évaluation des frontières de
`check-architecture-import-boundary.mjs` avec la baseline correspondante. Les
relations conservent les chemins, formes, lignes, spécifieurs, domaines et
couches ; les fan-in/fan-out distinguent runtime, type-only et tests. Les
imports inter-domaines, traversées de couches, accès aux façades et imports
internes non résolus restent attribués aux fichiers concernés. La centralité
est informative : seuls les nouveaux ou réintroduits findings des règles de
frontière explicitement interdites sont bloquants dans cette projection. Une
erreur de construction du graphe ne modifie pas les cinq verdicts ni le ZIP ;
elle produit un état architectural `NOT_MEASURED` avec son diagnostic.

L'index sépare `auditCategories` (familles de contrôles),
`functionalDomains` (classifications issues d'une source canonique compatible
avec le SHA audité) et `candidateGroups` (relations prouvées par duplication ou
cycles). Les anciens rapports sans classification fonctionnelle portent
`functionalDomains.state: NOT_MEASURED` ; aucune appartenance métier n'est
déduite d'une proximité de chemin. Les vues top-heavy `INITIAL` et `DERIVED`
restent distinctes, et chaque finding dérivé est attribué au fichier avec sa
provenance et ses plafonds.

Pour projeter un run existant sans relancer de scanner :

```bash
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId>
npm run report:quality-index -- --offline --sha=<SHA> --run-id=<runId> --bundle
```

Pour consulter en lecture seule un Quality Index volumineux par streaming (sans charger le JSON intégral en mémoire ni transmettre l'index complet dans un contexte agent), `quality-index--<runId>--summary.md` débute par une **synthèse exécutive** (< 5 000 tokens estimés) suivie du CLI `--query` :

```bash
npm run report:quality-index -- --query --index=<quality-index.json> --audit=complexity --origin=new --page=1 --limit=25
npm run report:quality-index -- --query --index=<quality-index.json> --runtime=web --domain=route --function=plan --with-relations --json
npm run report:quality-index -- --query --index=<quality-index.json> --view=groups|coverage|testability|maintainability|evolution --page=1 --limit=25
```

Les filtres combinables couvrent `--audit`, `--category`, `--runtime`, `--domain`, `--file`, `--dir`, `--function`, `--severity`, `--status`, `--origin=new|historical`, `--group`, `--with-relations`, `--view`, `--page`, `--limit` et `--json`. Toute page tronquée indique explicitement `PAGINATED_TRUNCATED` et les compteurs globaux.

Le mode `--offline` lit exclusivement les cinq rapports de gate, les rapports
auxiliaires présents (`maintainability`, `type-safety`, `hotspots`,
`testability`, `structure`), leurs manifestes et le rapport agrégé du couple exact
`SHA/runId`. Il conserve la provenance `COMMITTED_SNAPSHOT`, `WORKTREE_LIVE`
ou `MIXED` du run ; il accepte une archive ancienne ou nouvelle tant que
l’identité exacte du couple `SHA/runId`, les rapports, les manifestes et les
résumés sont cohérents.
Il ne relit pas le HEAD courant, ne recalcule aucune métrique et ne ratifie
aucune baseline. Il refuse uniquement les mélanges d'identité, de SHA, de
runId, de verdicts ou les rapports incomplets. Le `--bundle` écrit un ZIP dans le même dossier avec
les trente-six fichiers originaux d'un run complet et les deux projections, chemins plats
préservés, sans écraser un fichier existant. Les contrôles de rétention
reconnaissent ces trois artefacts de projection sans les confondre avec les
triplets des engines uniquement lorsqu'un manifeste `all` valide du même SHA
et du même `runId` les rattache au run : ils sont alors stockés dans le dossier
SHA et suivent la suppression atomique de ce SHA lorsqu'il sort des trois
versions conservées et n'est pas le dernier `all` complet protégé. Une
projection orpheline, ou un rapport/résumé classique
sans manifeste correspondant, rend l'inventaire ambigu ; le SHA entier est
préservé, sans suppression partielle, avec le chemin de l'artefact dans le
diagnostic. Aucun ZIP système n'est stocké hors des dossiers SHA ; un éventuel
fichier extérieur ou artefact de nom inconnu reste préservé et diagnostiqué,
sans nettoyage implicite. Un verrou actif, un owner ambigu, une collision ou
une suppression incertaine conserve l'artefact et expose un diagnostic explicite
(`LOCK_ACTIVE`, `ACTIVE_MARKER_AMBIGUOUS_PRESERVED` ou `DELETE_FAILED`).

Le résultat du runner expose séparément `projectionStatus` et l'erreur exacte ;
la CLI affiche `QUALITY_AUDIT_PROJECTION_STATUS` et
`QUALITY_AUDIT_PROJECTION_ERROR` lorsque l'index ou le ZIP ne sont pas produits.

L’audit architectural ponctuel est distinct du radar top-heavy :

```bash
npm run audit:architecture
```

Il ne faut pas confondre cette vue avec `audit:modularity` ou
`analyze:heavy-files` : ces deux rapports réutilisent le périmètre typé de
`quality:top-heavy` (`apps/web/src` et `apps/mobile`) et conservent des
sections distinctes pour runtime/data-config, tests et generated. `audit:architecture`
garde son inventaire élargi des sources `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs` et
`.cjs`, notamment sous `scripts`.

Il lit l’arbre Git du SHA audité et écrit un artefact local régénérable sous
`artifacts/architecture/<SHA>/architecture.json`. Son inventaire first-party
mesure les sources `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs` et `.cjs` de `apps/web`,
`apps/mobile` et `scripts`, avec une classification séparée des tests et des
fichiers générés. Les chemins `vendor` et tiers sont exclus de l’inventaire ;
les imports locaux vers ces chemins sont comptés séparément. Le graphe reste
une analyse statique des imports relatifs et alias : il ne prouve ni les
imports dynamiques, ni les consommateurs externes, ni les dépendances
indirectes.

L’artefact contient aussi `folderMeasures`, une vue déterministe par dossier de
l’inventaire first-party : `files.direct` et `files.recursive`, les répartitions
`kinds.direct`/`kinds.recursive` (`runtime`, `tests`, `other`), la profondeur
relative au root scanné (`depth`) et des ratios descriptifs de concentration
(`concentration`). Aucun ratio ne constitue un seuil ou une gate. La liste
`folderMeasures.foldersRequiringReview` réutilise uniquement les signaux déjà
normatifs du contrôle : un fichier au-dessus de la politique REVIEW existante
ou une décision humaine `DEFERRED_SPLIT`. Les ancêtres concernés sont conservés
pour rendre la zone de revue navigable. Les chemins `assets`, `migrations`,
`vendor` et `third-party` sont écartés de cet inventaire structurel ; les
fichiers générés restent classifiés mais la politique existante exclut les
fichiers régénérables des alertes de modularisation. Le test exécutable du
contrat est `node --test scripts/reports/architecture-audit.test.mjs`.

L'analyse structurelle directement exploitable est disponible en lecture seule :

```bash
npm run quality:structure -- --dry-run
```

Sans `--dry-run`, elle écrit uniquement son rapport régénérable sous
`artifacts/quality-structure/<SHA>/structure.json` pour `all`, et sous
`artifacts/quality-structure/<SHA>/web/structure.json` ou
`artifacts/quality-structure/<SHA>/mobile/structure.json` pour les scopes
isolés. Ces chemins distincts empêchent l'écrasement d'un rapport Web/mobile.
`audit:quality -- all`
conserve aussi le résultat dans le triplet du run et ajoute sa projection au
champ `architecture.structure` du Quality Index ; aucune source, baseline,
justification ou matrice historique n'est modifiée. Le rapport structurel
conserve les fichiers directs et récursifs éligibles, les métriques de relations
directes séparées des métriques récursives complètes, les relations entrantes
séparées des dépendances sortantes, le scope et l'identité
`auditedHead`/`runId`. La diversité des préfixes de noms reste descriptive ;
une revue exige des indices indépendants et concordants, avec un graphe mesuré
pour retenir une dispersion sortante vers des cibles distinctes ou une faible
cohésion. Les imports entrants de réutilisation normale ne suffisent pas.

Lorsqu'un index est régénéré avec `--offline`, le rapport structurel archivé du
même SHA/runId et du même scope que le run agrégé est reprojeté dans
`architecture.structure` sans nouveau scan.
L'état du graphe architectural reste `NOT_MEASURED` si sa source n'est pas
disponible ; un rapport structurel d'un autre SHA, runId ou scope est refusé.

La couverture Web n’est déclarée disponible par cet audit que si
`apps/web/coverage/coverage-evidence.json` passe le validateur canonique, si
son `gitHead`, sa configuration, son empreinte de candidat et son résumé
convergent vers le SHA audité, et si le worktree permet cette vérification. Un
résumé présent sur disque ne constitue pas seul une preuve fraîche. Les
rapports mobile, Node et Python sont contrôlés séparément par leur preuve de
publication canonique, rattachée au même SHA et au même périmètre ; une preuve
absente, périmée ou produite depuis un worktree non propre reste
`EVIDENCE_UNVERIFIED` et ne signifie ni couverture nulle ni mesure exécutée.
Les références historiques non rejouées sont `UNVERIFIABLE_HISTORICAL_REFERENCE`.

### Évidence compacte des gates de qualité

Le job CI `web-quality` écrit une projection JSON compacte après chaque gate,
dans `artifacts/ci/quality-evidence/<gate>/`. Cette projection est produite à partir du
résultat déjà calculé par le processus `quality:dead-code`,
`quality:complexity`, `quality:duplication` ou `quality:cycles` ; elle ne relance
ni Knip, ni ESLint, ni jscpd, ni GitNexus. Chaque fichier porte le
`candidateSha`, l'identité de baseline disponible, le statut `PASS`,
`PASS_WITH_GRACE`, `FAIL` ou `SKIPPED_BY_POLICY`, les métriques et les compteurs
de findings. Une
preuve manquante, invalide ou rattachée à un autre SHA est `NOT_RUN` dans le
Job Summary et ne devient jamais implicitement `PASS`.

Le dernier step de `web-quality` publie un tableau lisible dans le Job Summary
et conserve uniquement ces JSON compacts pendant trois jours. Les rapports
bruts temporaires de jscpd restent supprimés par leur owner et ne sont pas
publiés systématiquement. Les gates restent indépendants : la production de
l'évidence et du résumé ne neutralise jamais leur code de sortie bloquant.

### Protocole des campagnes de correction d'audits

Ce protocole s'applique à tous les audits sans dupliquer les règles racine ni
imposer une validation exhaustive disproportionnée :

- **Avant chaque lot** : identifier le SHA courant et la provenance des
  rapports ; vérifier que les findings historiques sont toujours présents ;
  distinguer findings actifs, résolus, justifiés, informatifs, périmés et non
  mesurés ; croiser les audits pour regrouper les problèmes partageant une cause
  racine ; identifier invariants métier, propriétaires canoniques, dépendances
  et tests concernés.
- **Pendant le lot** : corriger par responsabilité cohérente plutôt que par
  ordre arbitraire des findings ; éviter les modifications concurrentes sur des
  contrats communs dans le workflow `MAIN-ONLY / MULTI-WRITER COORDONNÉ` ;
  valider progressivement de façon proportionnée et publier les lots
  indépendants conformes ; interdire les remplacements automatisés massifs sans
  vérification locale ; préserver les corrections acquises et éviter les
  campagnes redondantes.
- **Après chaque lot** : comparer les compteurs avant/après et contrôler les
  audits connexes concernés ; vérifier références résiduelles et régressions
  fonctionnelles ; ne pas confondre pagination exhaustive d'une projection et
  exhaustivité des données sources ; vérifier que les findings disparus
  correspondent à des corrections réelles ; conserver les preuves compatibles et
  signaler précisément les blocages restants.

Un `PASS` ou `attentionRequired=false` ne signifie pas automatiquement absence de
dette historique ; inversement, un signal informatif ne justifie pas
automatiquement une modification.
