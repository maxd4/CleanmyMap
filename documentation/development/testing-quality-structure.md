# Duplication, cycles et GitNexus

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — audits structurels.

## Duplication et cycles

La cible documentaire de suivi est `DUPLICATION_TARGET = 3 %` pour chacun des
scopes mesurés (`runtime`, `tests`, `fixtures/data`), en lignes comme en
tokens. Cette cible est informative : elle ne remplace ni ne relève les
ratchets bloquants existants. Un scope à `<= 3 %` est `TARGET_MET`, mais peut
encore contenir des clones actionnables ; un scope au-dessus de 3 % expose un
écart de suivi, pas un nouveau gate automatique. La photographie de référence
la plus récente est
[`duplication-reference-2026-10-26.md`](../operations/audits/duplication-reference-2026-10-26.md).

## Structure des dossiers et cohésion

Le contrôle `quality:structure` est une projection descriptive, non bloquante,
qui réutilise l'inventaire et le graphe de
[`architecture-audit.mjs`](../../scripts/reports/architecture-audit.mjs). Il
ne crée pas de scanner concurrent et ne modifie aucun des cinq quality gates,
leurs seuils, leurs baselines ou leurs justifications.

Les décisions humaines par dossier sont conservées dans le registre canonique
[`quality-structure-decisions.md`](./quality-structure-decisions.md). Ce
registre qualifie uniquement les dossiers effectivement revus, avec leur
justification observable, leur SHA et leur condition de réexamen ; son absence
d'une fiche ne supprime jamais un signal ni ne vaut exclusion automatique. Il
est distinct du registre des décisions de modularisation par fichier
([`modularity-decisions.md`](../architecture/modularity-decisions.md)).

```bash
npm run quality:structure -- --dry-run
npm run audit:quality -- structure
```

Les mesures conservées par dossier sont les fichiers directs et récursifs
éligibles, la profondeur relative au root, la part directe dans l'ensemble
récursif, les préfixes fonctionnels de fichiers et les relations d'import
internes, entrantes, sortantes et croisées. Les relations récursives sont
calculées sur tout l'ensemble récursif du dossier ; les relations propres aux
fichiers directs restent exposées séparément. Les signaux initiaux sont :

- `15` fichiers directs : surveillance ; `25` : revue descriptive ;
- concentration directe strictement supérieure à `75 %` sur au moins `8`
  fichiers récursifs, uniquement si le dossier contient aussi des fichiers dans
  des sous-dossiers (`direct < recursive`). Une part de `100 %` dans un dossier
  feuille ne constitue pas un signal de concentration ;
- au moins deux préfixes fonctionnels parmi au moins `8` fichiers directs,
  comme indice lexical descriptif seulement ;
- relations d'import croisées et faible part d'import interne lorsqu'elles
  complètent la diversité fonctionnelle et fournissent une preuve indépendante.

La concentration et le volume appartiennent à une même famille de forme. Un
dossier n'est retenu dans `foldersRequiringReview` que si au moins deux familles
indépendantes concordent (`shape` et une preuve de graphe). La diversité
lexicale reste un indice descriptif : les préfixes de fichiers ne définissent
pas des responsabilités métier. Les relations sortantes sont regroupées en
clusters de dépendances à partir des fichiers reliés entre eux et de zones de
chemins de cibles ; plusieurs cibles partagées par les mêmes consommateurs
restent un seul cluster. `CROSS_FOLDER_IMPORTS` décrit les zones de chemins
mesurées, mais ne suffit pas à établir une dispersion. La famille `graph` ne
contribue à une revue que lorsque plusieurs clusters indépendants sont mesurés ;
`LOW_INTERNAL_COHESION` s'appuie sur cette distinction et les relations
internes/sortantes. Ces mesures ne prouvent pas à elles seules des owners métier
différents : elles motivent une vérification humaine. Les imports entrants de consommateurs,
y compris les helpers de tests réutilisés, sont mesurés séparément et ne
abaissent pas artificiellement la cohésion ; une cible externe partagée ne
constitue pas à elle seule une dispersion. Les familles `coupling` et
`cohesion` issues du même graphe sont ramenées à une seule famille de décision.
Le rapport expose les chemins directs, métriques, raison de revue et éléments
qui restent non prouvés ; `REVIEW_STRUCTURE` signifie « réunir une preuve
humaine », pas « réorganiser ». Les graphes absents ou partiels utilisent
`NOT_MEASURED` et des valeurs nulles, jamais des zéros déduits. Les décisions du
registre humain sont jointes avec leur SHA, scope, justification et condition
de réexamen comme annotations uniquement : elles ne filtrent pas les signaux,
ne réduisent pas le compteur de revue et ne créent pas d'exception automatique.

Les conventions de routage Next.js et Expo, les assets, migrations, vendor,
third-party et fichiers générés sont hors décision structurelle. Les petits
dossiers et les ensembles répartis dans des sous-dossiers restent ainsi
descriptifs sans faux positif automatique. Le rapport est intégré à
`audit:quality -- all` et à la projection `architecture.structure` du Quality
Index, sans changer le verdict global des cinq gates. `--scope=web` ne lit que
`apps/web/src`, `--scope=mobile` que `apps/mobile` et `all` conserve les trois
racines (`apps/web/src`, `apps/mobile`, `scripts`) sans attribuer une
application à l'autre. Un graphe absent ou partiel reste `NOT_MEASURED` et ne
permet pas de conclure à une faible cohésion.

Chaque rapport produit par `audit:quality` porte `auditedHead`, `runId` et le
scope. La projection offline reprend le rapport `structure` validé du même
couple SHA/runId et du même scope que le run agrégé, sans rescanner ni
recalculer ; un scope divergent est refusé. Le graphe architectural reste
`NOT_MEASURED` lorsqu'il n'est pas fourni séparément.

## Structure anti-duplication des tests

Cette méthode s'applique aux petits correctifs comme aux campagnes massives. Elle
complète les contrats de preuve et de couverture de [`TESTING.md`](./TESTING.md)
et réutilise le contrôle jscpd existant ; elle ne crée ni second contrôle, ni
seuil, ni baseline, ni exclusion.

Avant d'ajouter un test, rechercher dans le domaine concerné les scénarios déjà
couverts, fixtures, mocks, builders, factories et helpers disponibles. Pour
chaque cas proposé, identifier l'invariant et comparer ses entrées, son oracle,
sa transition et sa frontière d'exécution avec les tests existants :

1. si seules les données varient et que le même oracle reste valable, utiliser
   un test paramétré ou une table de cas ;
2. si une préparation répétitive est réellement commune, réutiliser une fixture
   ou un builder existant ; créer un helper seulement si la répétition est
   significative et que ses paramètres, ses effets et ses assertions restent
   lisibles dans le test appelant ;
3. si la route, la permission, l'ownership, le scope, le transport ou la
   frontière d'exécution diffère, conserver un test indépendant, même si le
   code de préparation se ressemble ;
4. refuser tout test qui répète les mêmes entrées, assertions et invariant sans
   ajouter une frontière, une transition, une erreur ou une preuve distincte.

Un helper ne doit jamais absorber l'assertion métier ou de sécurité, transformer
une différence de contrat en option opaque, ni rendre les tests dépendants entre
eux. Une duplication conservée pour démontrer deux frontières indépendantes doit
être justifiée par cette preuve, pas par la seule commodité de la fixture.

Toute campagne qui ajoute ou étend des tests exécute ensuite le contrôle existant
`npm run quality:duplication` et examine explicitement son scope `tests`. Le
rapport jscpd est lu sur le candidat de travail concerné ; un nouveau fingerprint
ou une hausse injustifiée des lignes/tokens du scope `tests` impose de
paramétrer, factoriser lisiblement ou restructurer les tests avant clôture. Une
qualification `KEEP_INTENTIONAL` ou `NO_ACTION_NOISE` suit exclusivement le
registre et les preuves déjà définis par la politique jscpd ; elle ne modifie
jamais le détecteur.

La comparaison doit séparer la duplication préexistante, portée par les
baselines/fingerprints antérieurs, de la duplication introduite par le lot,
observée sur le même candidat. Une dette préexistante reste signalée mais n'est
pas attribuée artificiellement au lot ; un clone nouvellement introduit reste
non qualifié et bloquant tant qu'il n'est pas supprimé ou documenté selon la
politique existante. Ce contrôle ciblé ne déclenche pas `FULL` par lui-même et
ne transforme pas un résultat `NOT_RUN` ou `SKIPPED` en `PASS`.

La preuve de publication jscpd est produite par le même moteur via
`scripts/ci/duplication-publication.mjs` lorsqu'un candidat complet est
préparé. Elle lie le SHA et l'arbre Git du candidat, l'empreinte de politique,
la version jscpd, les quatre couples de rapports JSON/SARIF hashés, les baselines et l'état
des justifications. Le pré-push rapide ne lance ni jscpd ni la validation de sa
preuve : une dette historique de duplication reste visible et `FAIL`, mais ne
devient pas un audit global implicite du chemin rapide. La production et la
validation de la preuve relèvent exclusivement de la préparation
`DYNAMIC_CANDIDATE` (`prepush:guard -- -Full`) et s'exécutent sur le
`PUSH_CANDIDATE` exact ; une preuve absente, stale, falsifiée, partielle ou
`FAIL` bloque alors le candidat. Une preuve `TARGET_MET` à 3 % ne devient pas
pour autant une protection `ENFORCE` ; chaque scope doit rester
`NOT_READY_FOR_3_PERCENT_ENFORCEMENT` tant que le ratio brut lignes et tokens,
le ratchet historique et les justifications ne sont pas simultanément
ratifiables.

La duplication est mesurée par `jscpd` 5.4.3 avec des baselines natives
séparées pour `runtime`, `tests`, `fixtures/data` et `sql-tests` (tests pgTAP sous `apps/web/supabase/tests` et preuves SQL sous `e2e`), ainsi qu'une baseline
métrique dans `scripts/checks/duplication-metrics-baseline.json` (qui conserve `historicalReference` pour distinguer l'élargissement de périmètre des régressions réelles). Les scopes couvrent les extensions `.ts/.tsx/.js/.jsx/.mjs/.cjs/.mts/.cts/.py` (et `.sql` pour `sql-tests`) sur `apps/web/src`, `apps/web/data`, les points d'entrée Web `instrumentation.ts` et `instrumentation-client.ts`, `apps/mobile`, `scripts`, `apps/web/scripts`, `maintenance/python`, `apps/web/src/__tests__/support`, `apps/mobile/tests/support`, `e2e` et `apps/web/supabase/tests`, avec `--absolute` et attribution non ambiguë par runtime (`web`, `mobile`, `node`, `python`, `sql`, `ambiguous`, `transversal`). Le corpus `fixtures/data` contient notamment les banques Web et les sources de données de `apps/web/src/data`; le code métier `apps/web/src/lib/data` et les outils Node `scripts/data` restent dans le corpus `runtime`. Les migrations SQL append-only (`apps/web/supabase/migrations/`), `schema-catalog.READ_ONLY.sql`, les dépendances (`.venv`, `node_modules`, `vendor`), artefacts, fichiers générés et candidats documentaires (`CANDIDATS_LOT_*`, `candidates`) sont exclus. Cette dernière
contient le fingerprint SHA-256 de la politique courante. Toute modification de
l'outil, de sa version, des seuils, des scopes, des patterns ou des exclusions
rend la baseline métrique stale ; son évolution doit être ratifiée explicitement.
La politique v4 inclut les supports de test et les scripts E2E dans ses
catégories pertinentes sans déclencher les campagnes E2E. Les objectifs
d'amélioration spécifiques à runtime, tests et fixtures/data sont définis
dans [la politique de réception](./testing-quality-coverage.md#objectifs-damélioration-de-la-duplication-distincts-des-seuils-bloquants) ;
le seuil de suivi historique à 3 % reste distinct de ces objectifs et du
ratchet.

### Convergence des catégories et portabilité des preuves (PLAN)

Une catégorie de duplication ne constitue pas une preuve de la nature d'un
fichier. Le code exécutable placé sous data doit être distingué des données
statiques ; les helpers, fixtures, mocks et tests exécutables ne sont pas
interchangeables. Réutiliser la classification commune décrite dans
[les conventions de modularisation](./conventions-modularisation.md) et
préserver les exclusions légitimes du détecteur.

Produire des occurrences relatives au dépôt, indépendantes du checkout et
du système. À la révision `80507611`, la normalisation des chemins absolus
dépend encore de la racine du checkout qui lit le rapport : la portabilité
inter-checkouts est à démontrer. Refuser les chemins hors dépôt, ambigus ou
non attestables. Tester la validation du même rapport depuis deux racines
distinctes, les collisions et les formats de chemins réellement produits
par jscpd. Les hashes et fingerprints des preuves gardent leur provenance.

Le diagnostic conjoint doit compter les unions d'intervalles sans doubler
les lignes en chevauchement. Si les tokens uniques ne sont pas démontrables,
qualifier la mesure d'estimation au lieu de déclarer une précision fictive.
Les clones entre runtimes sont conservés dans le même inventaire avec leur
attribution explicite. La réconciliation de périmètre préserve les baselines
historiques et n'absorbe aucune régression injustifiée.

Détecter aussi les nouveaux tests réellement identiques sous les seuils
jscpd. Comparer les tests nouveaux ou modifiés aux tests historiques
pertinents dans le candidat Git exact, en préservant les littéraux,
paramètres, assertions et contextes d'exécution. Une normalisation
syntaxique ne doit pas confondre deux chaînes différentes. Une répétition
préexistante reste une dette ou une qualification historique, et non un
nouveau clone attribué au lot. Réutiliser les parseurs existants et les
justifications canoniques ; respecter la méthode de tests indépendants
définie plus haut. Tester les cas de faux positifs et de faux négatifs.

### Exécution et ratchets actuels (CURRENT)

Avant chaque mesure, `quality:duplication` exécute `--version` sur le même
runner local que celui utilisé pour jscpd et compare la version observée à
`DUPLICATION_TOOL_VERSION`. Un exécutable absent, une sortie de version
invalide ou une divergence produit un échec explicite ; aucune métrique ni
comparaison de ratchet n'est alors présentée comme acquise.
Les snapshots, fichiers générés, vendors et duplications de fixtures
volontairement répétitives ne sont pas traités comme de la dette runtime. Les
baselines natives jscpd sont des ratchets versionnés : elles représentent
l'ensemble des fingerprints acceptés à un commit donné et ne sont jamais mises
à jour automatiquement par `quality:duplication`. La commande :

```bash
npm run quality:duplication
```

réutilise les fingerprints natifs jscpd et compare aussi les blocs, les lignes
et les tokens dupliqués à la baseline métrique. Tout nouveau fingerprint de
clone non qualifié (`NEW_CLONE_FINGERPRINTS > 0`) est bloquant pour le runtime et
les tests ; les fixtures/data restent strictes. Un fingerprint CURRENT nouveau
peut toutefois être qualifié dans `duplication-justifications.json` si ses deux
occurrences réelles sont relues et couvertes par la preuve ; cette qualification
ne modifie aucune baseline et le compteur `NEW_CLONE_FINGERPRINTS` est alors
calculé sur les fingerprints non qualifiés. Les clones déjà présents dans les
baselines natives restent historiques. Une réduction validée est acquise explicitement
sur le commit mesuré avec `--baseline <baseline-file> --update-baseline`, en
conservant exactement les mêmes scopes, patterns, seuils, ignores et version
jscpd. Un fingerprint supprimé qui réapparaît ensuite devient un nouveau
fingerprint bloquant. Le fingerprint de politique
(`DUPLICATION_POLICY_FINGERPRINT`) reste un invariant distinct et strict.
Un clone historique reste donc une dette et ne constitue pas une justification
implicite. Une duplication volontaire nécessitant une protection doit faire
l'objet d'une décision explicite et d'un garde-fou dédié, sans exclusion,
relèvement de seuil ou abstraction artificielle ajoutée uniquement pour
satisfaire jscpd. Les décisions `KEEP_INTENTIONAL` sont enregistrées dans
`scripts/checks/duplication-justifications.json` avec le fingerprint natif, une
raison, une preuve et un SHA complet de revue. Le contrôle vérifie que le
fingerprint existe dans la baseline native ou dans le rapport CURRENT SARIF,
et que la preuve couvre les deux occurrences CURRENT ; une justification
disparue produit `STALE_KEEP_INTENTIONAL` ou `STALE_NO_ACTION_NOISE` et bloque.
Un fingerprint nouveau et non qualifié reste bloquant ; une qualification
explicite ne relève ni seuil, ni baseline, ni exclusion.

Dans la CI FULL, le step `quality:duplication` du job `web-quality` doit produire
sa preuve sur tout candidat concerné dès que le checkout, Node et `npm ci` ont
réussi et que le job n'est pas annulé. Il reste exécutable même lorsqu'un
ratchet structurel précédent du même job a échoué ; son propre échec reste
`FAIL` et doit faire échouer `web-quality`. Un environnement non préparé ou une
annulation produit `SKIPPED`, jamais une validation implicite. Un jscpd non
exécuté ne doit donc jamais être présenté comme `PASS` ou comme une preuve
acquise.

La stabilisation court terme de la CI quotidienne distingue trois résultats :
`PASS`, `PASS_WITH_GRACE` et `FAIL`. `PASS_WITH_GRACE` accepte uniquement une
hausse des métriques absolues calculée contre la même baseline historique et
dans l'enveloppe versionnée : runtime `+0,05` point de pourcentage et `+80`
lignes / `+800` tokens ; tests `+0,15` point et `+150` lignes / `+1 500`
tokens. Cette grâce ne s'applique jamais aux nouveaux fingerprints ni aux
fixtures/data ; elle est non cumulative et ne modifie ni ne renouvelle la
baseline. Dépasser une seule limite redevient bloquant (`FAIL`). Aucune hausse
de baseline, de seuil ou d'exclusion ne peut servir à faire passer un lot.

La sortie expose par scope le statut, les nouveaux fingerprints et les deltas
réels de lignes, tokens et pourcentages. Les `KEEP_INTENTIONAL` restent
présents dans la baseline native et sont documentés séparément dans
`scripts/checks/duplication-justifications.json` ; ils ne peuvent jamais
autoriser un nouveau fingerprint. Aucun seuil, ignore ou grace ne peut être
relevé pour masquer une régression.

La projection `quality-index` réutilise ces occurrences sans relancer jscpd.
Elle forme un candidat par couple natif `(scope, fingerprint)`, conserve chaque
paire d’occurrences, compte séparément les paires et les fichiers uniques, puis
calcule les lignes distinctes par union d’intervalles dans chaque fichier. Un
fingerprint partagé est donc un regroupement de détection et non une preuve de
cause racine, de mutualisation métier ou de lignes supprimables. Une
classification humaine existante reste `KEEP_JUSTIFIED` ou `NO_ACTION_NOISE` ;
une absence de justification conserve `REVIEW_FIRST`/`INVESTIGATE` selon les
autres preuves. Le classement `P1`–`P3` et les niveaux de prudence `R1`–`R4`
restent informatifs et ne modifient ni le ratchet, ni la baseline, ni le verdict
du moteur.

Le contrôle de cycles est réactivé : `quality:cycles` (`scripts/checks/check-cycles.mjs`)
et `npm run audit:quality -- cycles` exécutent l'analyse complète sur le graphe
architectural d'imports TypeScript canonique (`buildArchitectureImportGraph`),
en distinguant les cycles `runtime` (bloquants, comparés à `cycles-baseline.json`),
`type-only` et de `tests`. Cette réutilisation du graphe canonique remplace la
dépendance opérationnelle à l'analyseur GitNexus pour le ratchet cycles, tout en
préservant les seuils, fingerprints, comparaisons historiques et preuves :

```bash
npm run quality:cycles
```

La politique est portée par `scripts/audits/quality-audit-policy.mjs` (aucune
suspension active sur `cycles`) et réutilisée par les runners, le résumé CI
(`write-quality-summary.mjs`), la validation des preuves (`quality-evidence.mjs`)
et la projection de fichiers. Un `SKIPPED_BY_POLICY` n'est accepté que si une
politique active l'autorise explicitement. Les seuils, baselines et critères du
gate restent inchangés.

### GitNexus ciblé pendant DEVELOPMENT

GitNexus est un accélérateur facultatif de découverte et d'analyse d'impact ;
il ne constitue ni une source de vérité, ni un remplacement de la lecture du
code, de TypeScript, des tests, des contrats métier ou de la documentation.
Pour une correction locale simple, ne pas l'imposer. Pour une modification
transversale, l'utiliser seulement lorsqu'il apporte une valeur concrète, avec
la séquence bornée suivante :

1. identifier la responsabilité, son owner canonique, les consommateurs et le
   SHA candidat ;
2. vérifier l'index utilisé : dépôt, `lastCommit`, version, configuration et
   fraîcheur par rapport au SHA candidat ;
3. si l'index est périmé, ne jamais interpréter une absence de résultat comme
   une absence de dépendance ; privilégier `rg`, les imports, les callers, les
   contrats et les tests actuels ;
4. interroger `query` pour retrouver les symboles ou les processus pertinents,
   puis `context` et `impact` uniquement sur les symboles retenus ; tenir
   compte des limites FTS et de l'absence éventuelle de recherche vectorielle ;
5. utiliser `trace` ou `detect_changes` seulement lorsque leur contrat et leur
   fonctionnement ont été vérifiés pour l'index courant ; leurs résultats
   restent des signaux à confronter au code réel ;
6. fixer le périmètre réel du changement après confrontation aux
   implémentations, consommateurs, tests et documentation.

La décision de fraîcheur est déterministe :

- `INDEX_CURRENT` : `lastCommit` est le SHA candidat, le runner et les
  métadonnées attendues sont compatibles, et aucun changement local ne rend
  l'arbre ambigu ; les requêtes contextuelles peuvent orienter l'analyse ;
- `INDEX_PARTIALLY_STALE` : le SHA indexé est celui du candidat mais des
  modifications locales existent ; le graphe ne sert qu'à orienter la recherche
  et toute relation pertinente doit être confirmée dans le code courant ;
- `INDEX_STALE` : le graphe vise un autre commit ou des métadonnées incompatibles
  ; une absence de consumer, d'impact ou de cycle ne peut jamais être conclue ;
- `INDEX_UNAVAILABLE` : index, runner ou MCP indisponible ; utiliser `rg`, Git,
  TypeScript et les tests ciblés sans bloquer `DEVELOPMENT` pour cette seule
  raison.

Un index `INDEX_STALE` ou `INDEX_PARTIALLY_STALE` ne déclenche pas `FULL` et ne
justifie pas une réindexation automatique. Une réindexation est une action
explicite, réservée à une analyse transversale importante ou au candidat final
stabilisé de `FULL`, après contrôle de la licence, des processus concurrents et
de la séparation staged/unstaged. Les états `INDEX_CURRENT` et les preuves
réutilisées doivent toujours appartenir au même candidat ; aucun `PASS` ne peut
provenir d'un autre SHA.

Une réindexation locale n'est jamais automatique avant un commit. Elle ne peut
être envisagée que pour une analyse importante, après séparation explicite des
changements staged/unstaged et vérification de l'absence de processus qui
pourrait rendre l'index ambigu ; la propreté n'est pas requise pour poursuivre
les autres validations. Elle ne doit jamais écraser, restaurer ou modifier les
fichiers staged ou unstaged préexistants.
Le gate global `quality:cycles` est actif et compare les cycles runtime au
baseline via le graphe architectural TypeScript canonique. Il n'appelle pas
GitNexus ; l'analyse GitNexus reste un outil distinct et facultatif d'impact.
Le gate cycles n'est pas ajouté aux hooks pré-commit ou pré-push par cette
documentation. `SKIPPED_BY_POLICY` ne s'applique que si une politique active le
déclare explicitement.

#### Qualification d'usage GitNexus

L'intégration observée utilise GitNexus `1.6.12`, soumis à la licence
[PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0).
Pour le périmètre déclaré par le porteur du projet — projet étudiant à but non
lucratif consacré à la protection de l'environnement — l'usage courant est
qualifié `LICENSE_AUTHORIZED_FOR_CURRENT_USE`. La licence autorise les usages
non commerciaux et prévoit explicitement un usage permis par les établissements
éducatifs et les organisations de protection de l'environnement, quelle que
soit la source du financement ou les obligations qui en découlent.

Cette qualification est limitée à l'usage local de développement et d'analyse
décrit ici. Elle ne vaut pas autorisation commerciale générale et doit être
réévaluée si le projet, son opérateur, son financement ou sa finalité change.
La licence `AGPL-3.0-only` de CleanMyMap reste inchangée : elle ne couvre pas
GitNexus, mais il n'est pas nécessaire de modifier la licence du projet pour
utiliser cet outil tiers dans le périmètre autorisé. Aucun second index, hook,
plugin ou service n'est ajouté.

#### Mesure de valeur GitNexus

Une mesure comparative a été conduite sur `main` au SHA
`b0807967e7cf8516c3099621ffb86ebdf1bb7a7a`, sans `FULL`, sans modification de
fonctionnalité et sans rejouer artificiellement l'état historique des commits.
Les cas retenus sont des changements réels de l'historique :

| Cas | Commit étudié | Responsabilité | Méthode ordinaire | Résultat GitNexus vérifié par le code |
| --- | --- | --- | --- | --- |
| A | `2be248e545b8f70e189f971b797ab792aa3760af` | contrat cartographique `/api/actions/map`, DTO, cache, UI et tests | `0,435 s`; 17 fichiers modifiés; 10 fichiers contenant `fetchMapActions`, 13 l'URL de route et 9 `ActionMapResponse` | `NOT_DETECTED` pour la route et `buildMapActionsRouteResult`; aucun consommateur pertinent; route mapping absent |
| B | `e853005e4f70d0f3eac606d7d1a40d307b423c80` | extraction Chat serveur/client | `0,469 s`; 16 fichiers modifiés; 4 modules `route.post-*`, 19 fichiers avec `useChatShell` | `NOT_DETECTED` pour `POST`; 3 processus `SignalementMedia` hors sujet observés en faux positifs |
| C | `915df2d7592d3d15c804df6f9fb0cf2e0b404727` | migration RLS Supabase de `action_geometry_contributions` | `0,410 s`; 5 fichiers modifiés; 17 références de table, 2 références RPC et 3 références de policy | `NOT_DETECTED` pour `recordActionGeometryContribution`; 5 processus `POST` hors sujet observés en faux positifs |

Les temps ordinaires mesurent les commandes Git et `rg` de découverte, pas le
temps de lecture humaine. Les nombres de fichiers sont des ancres retournées
par les recherches, pas une prétention de mesurer les tokens ou le coût interne
de Codex. Les relations importantes ont été confirmées dans le code :

- A : `map-http.ts:423` définit `fetchMapActions`,
  `use-map-feed-data.ts:113` l'appelle, et `app/api/actions/map/route.ts:47`
  appelle `buildMapActionsRouteResult` ;
- B : `app/api/chat/route.post.ts:10-24` importe les quatre modules extraits,
  tandis que `components/chat/chat-shell.tsx:7-107` importe et appelle les
  hooks de shell ;
- C : `action-geometry-contribution-workflow.ts:3,114` utilise le propriétaire
  RPC défini dans `record-action-geometry-contribution.ts:61-65`, et la
  migration `20261003000010_optimize_action_geometry_contributions_rls.sql:4`
  modifie explicitement la policy service-only.

La première passe GitNexus a utilisé l'index `13476c59a44df4839155714b9871931b5cf54d6e`,
classé `INDEX_STALE` avec deux commits de retard. Une réindexation locale
explicitement déclenchée pour mesurer son coût a pris `132,2 s` de temps mur
(`44,9 s` annoncées par l'analyseur), pour `66 020` nœuds, `198 091` arêtes,
`1 507` communautés et `1 068` flux. Elle a rendu l'index courant sur
`b0807967…`, mais la construction FTS/BM25 a échoué sur
`Property.property_fts`, avec `embeddings: 0`, et la recherche textuelle a été
désactivée. Après cette opération, le transport MCP s'est fermé ; les appels
suivants sont donc `BLOCKED_ACCESS`, et non des preuves d'absence de relations.

Statuts de preuve :

- `CONFIRMED` : les relations décrites ci-dessus sont vérifiées par imports,
  appels, contrats ou migration dans le checkout courant ;
- `NOT_DETECTED` : GitNexus n'a pas retrouvé la relation ciblée ; avec FTS
  désactivé, un index fraîchement écrit mais un MCP indisponible, ce statut ne
  signifie pas « aucun consumer » ;
- `FALSE_POSITIVE` : les processus hors domaine listés dans B et C n'étaient
  pas liés aux fichiers des commits étudiés ;
- `NOT_COMPARABLE` : un graphe au HEAD ne rejoue pas les consommateurs tels
  qu'ils existaient avant ou après chacun des commits historiques ;
- aucun consommateur important n'a été trouvé uniquement par GitNexus dans
  cette mesure.

Décision : `AUDIT_ONLY`. Les outils ordinaires sont actuellement plus rapides,
plus explicables et plus fiables pour les trois catégories mesurées. GitNexus
reste disponible pour `FULL` et pour une analyse ciblée exceptionnelle lorsque
son index est `INDEX_CURRENT`, que le MCP et les métadonnées sont sains, et que
chaque relation est ensuite confirmée par le code. Cette mesure ne justifie ni
un usage généralisé en `DEVELOPMENT`, ni une réindexation avant chaque lot.
