# Gouvernance locale — `scripts`

Héritage : gouvernance racine → ce périmètre scripts. Ce fichier concerne les
contrôles, audits, helpers CI, nettoyage, données, design, développement,
médias et rapports présents sous `scripts/`.

## Intention des outils

- ne jamais affaiblir un check uniquement pour obtenir un résultat vert ;
- avant toute lecture de logs CI bruts, captures ou traces Playwright, consulter
  d'abord le rapport de l'exécution sous
  `artifacts/ci/playwright-diagnostics/<candidate-sha>/<execution-id>.json`
  (l'ancien `artifacts/ci/playwright-diagnostic.json` reste lisible) ; utiliser
  ensuite les preuves locales brutes uniquement pour les signatures qu'il ne
  permet pas de trancher ;
- `scripts/ci/playwright-compact-diagnostics.mjs` garde les rapports détaillés
  sous leurs owners existants et écrit cette projection agent à 4 Ko maximum
  par défaut, isolée par SHA candidat et identité d'exécution ;
  `CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES` l'étend explicitement et
  `CMM_PLAYWRIGHT_DIAGNOSTIC_PATH` choisit une sortie locale distincte. Les
  mesures I3 jointes doivent avoir le même SHA et la même identité ;
- lorsqu'un garde-fou est modifié, conserver son intention et tester au moins
  un cas positif et un cas négatif lorsque cela est pertinent ;
- distinguer les scripts d'audit ou read-only des scripts pouvant muter une
  donnée, un artefact ou un environnement ;
- privilégier une validation ciblée avant une suite lourde.

Pour un lot local de scripts, appliquer la sobriété définie par la
gouvernance racine : prompts courts et bornés, lecture limitée aux callers,
consommateurs et tests pertinents, et arrêt dès que la `STOP CONDITION` est
atteinte. Ne pas recopier les contrats déjà canoniques ni relancer une suite
identique déjà réussie sur le même SHA sans justification liée au candidat ;
réserver les audits globaux aux changements transversaux. La relecture de
`main`, des règles scoped, du code et des tests concernés reste obligatoire.

Après un échec CI/Playwright/SQL, utiliser d'abord le diagnostic structuré et
rejouer le plus petit scénario sélectionné par les owners E2E/SQL existants,
avec son setup et ses dépendances requis. Les échecs de démarrage, de DB,
d'authentification ou de découverte de tests sont traités avant les assertions
métier. Les reporters Playwright et SQL ajoutent les tentatives locales à
`artifacts/validation/investigation-state.json` ; les échecs CI peuvent être
consignés par `validation-investigation-state.mjs record-failure`. Avant une
nouvelle tentative, `retry-check` compare signature, entrées pertinentes et
nombre d'échecs. À partir de deux échecs identiques, fournir une hypothèse
causale distincte et son indice avant toute relance. Le registre est local,
ignoré par Git, et ne remplace aucune preuve ni aucun contrôle du hook ou de la
CI. Étendre la campagne après réussite ciblée, puis valider les obligations
finales sur le candidat exact. Maintenir la politique V8 canonique sans
modifier assertions, seuils, AuthN/AuthZ ni codes de sortie.

Avant toute relance PostgreSQL, examiner ensemble l'assertion et sa fixture,
les callers, contraintes, triggers, grants/RLS et l'état attendu/interdit. Le
diagnostic doit distinguer erreur de fixture, assertion métier erronée, refus
AuthZ attendu ou inattendu et régression SQL. Après deux échecs identiques,
aucune relance sans correction ou nouvel indice discriminant enregistré. Les
artefacts `DIAGNOSTIC` peuvent localiser une migration ou une phase fautive,
mais seul un replay `PROOF` complet sur candidat publié exact peut attester la
convergence.

### Modularité préventive des scripts

Avant d'ajouter un traitement substantiel à un script, décider
`EXTEND_EXISTING`, `CREATE_MODULE` ou `RESTRUCTURE_FIRST` en distinguant
l'orchestration CLI, le parsing, le traitement métier, les accès filesystem,
les processus externes et les diagnostics. Vérifier la taille et la croissance
du fichier, son owner, ses consommateurs, ses effets et ses tests. Une
responsabilité autonome rejoint directement son module définitif ; elle ne doit
pas grossir un runner historique ni être déplacée intacte dans un helper.

Après l'implémentation, relire les tailles avant/après, les fonctions et
processus touchés, les imports et consommateurs, puis vérifier qu'aucune
frontière autonome n'a été oubliée. Les scripts qui produisent une couverture
suivent leur politique existante sans créer de rapport parallèle ni de
baseline ; les fichiers Web runtime concernés sont contrôlés individuellement
par le gate ciblé canonique de `AGENTS.md`.

## Modalités techniques du workflow canonique

Les règles universelles d'exécution, d'attribution, de livraison et de clôture sont exclusivement définies dans `AGENTS.md` (R01–R12). Ce fichier ne les redéfinit pas. Il précise les portées et mécanismes vérifiables des scripts et hooks.

Les scopes restent distincts : `WORKTREE_LIVE` est le checkout mutable, `STAGED` l'index exact, `COMMITTED_SNAPSHOT` un arbre immuable par SHA, `PUSH_CANDIDATE` les refs du protocole pre-push, et `DYNAMIC_CANDIDATE` un arbre matérialisé temporairement pour une validation. Une preuve d'un scope ne prouve pas un autre.

Les nouveaux candidats durables utilisent un unique `CANDIDATE.manifest.json` de
`schemaVersion: 2` (validé par `check-agent-governance.mjs`). Le manifeste porte
`candidateId`, `baseSha` (SHA Git complet), `dependencies` (IDs), et `artifacts`.
Chaque artefact déclare `file`, `kind`, `sha256`, `targetPaths` et
`sourceFingerprints` (objet chemin source → SHA-256, ou `null` si absent à la
base). Un patch doit énumérer
exactement les chemins de ses en-têtes `diff --git`; `targetFingerprints`
(chemin cible → SHA-256 résultant, ou `null` si supprimé) est facultatif et
permet d'identifier un candidat potentiellement consommé uniquement si chaque
cible a son empreinte vérifiée. Le contrôle vérifie les sources au commit de
base, compare séparément le snapshot courant et signale les recouvrements comme
informatifs. `MANIFEST.json` et les autres
formats historiques restent en lecture seule et ne sont pas convertis par le
contrôle. Les changements de base, de source et les recouvrements ne bloquent
pas seuls. Aucun contrôle n'applique, ne supprime ou ne réécrit de candidat.
Ce contrôle porte sur le `repository-view` fourni (snapshot Git ou worktree),
sans substituer l'état mutable au contenu immuable du patch. Il reste distinct
de `check:candidate-lifecycle`, qui vérifie les marqueurs temporaires sans
supprimer de résidu.

Les contrôles de commit portent sur le lot attribué ; les changements étrangers restent hors de ce commit. Matérialiser chaque lot dans un index isolé et exécuter dessus les contrôles rapides et toutes les validations longues obligatoires avant commit. Après réussite, commiter exactement l'arbre validé, puis lancer immédiatement le publisher canonique et vérifier le SHA distant. Un chantier global incomplet n'arrête pas les lots indépendants conformes. Seuls les changements affectés par un défaut obligatoire démontré et non résolu restent dirty, hors staging/candidat ; avant toute clôture partielle, inventorier les chemins restants, démontrer leurs dépendances bloquantes et publier tout sous-ensemble indépendant conforme. L'absence V8, la divergence globale, le worktree dirty ou l'attribution historique inconnue ne bloque pas à elle seule. `publish-main.mjs` peut publier le préfixe historique validé avant le premier commit défaillant ; les descendants restent locaux uniquement si leur dépendance au commit bloqué est établie. Il inventorie les auteurs, parents, trees et chemins Git, y compris les chemins ensuite annulés, puis enregistre les faits manquants de façon idempotente. Auteur Git, responsable du lot (éventuellement inconnu) et publisher sont distincts ; aucune donnée d'owner n'est inférée. Les changements étrangers staged, unstaged et untracked sont préservés. La clôture d'un push vérifie son SHA distant exact, sans exiger worktree propre ni convergence globale. Les scripts qui matérialisent des candidats gardent leur mapping source/cible, empreinte et preuve sur le SHA concerné. Les candidats durables décrits par R04 restent sous `documentation/specs/<chantier>/`; les sorties éphémères restent sous `artifacts/validation/prepush-candidate/<sha>/`.

Le contrôle de publication refuse les chemins hors allowlist ; les faits Git invérifiables, une violation d'intégrité ou un contrôle obligatoire en échec restent bloquants.

Les exécutions lourdes lancées dans `DYNAMIC_CANDIDATE` passent une seule fois par `run-dynamic-candidate-check.mjs`, qui résout récursivement les alias `npm run` définis dans le `package.json` racine avant d'appliquer `validation-campaign-lock.mjs`. Les suites Playwright (`test:e2e`, compatibilité, pilote visuel, navigation et lane persistante) ainsi que `checks:full` et ses alias sont sérialisés. `test:e2e:list` reste une découverte légère et parallèle. Les alias ne réacquièrent pas le verrou : la décision et l'acquisition appartiennent au runner externe, tandis que le script cible exécute seulement son point d'entrée. Le verrou de campagne est distinct du verrou d'évidence FULL et reste tenu pendant l'action lourde ; les validations légères ne le prennent pas.

Les hooks `.githooks/pre-commit`, `.githooks/post-commit` et `.githooks/pre-push` restent obligatoires et lisent leurs scopes exacts. Le pre-commit bloque sur les contrôles rapides obligatoires de `STAGED` (intégrité, attribution, sécurité, syntaxe, gouvernance et historique des migrations), le hook exécute seulement ses contrôles rapides ; les validations longues pré-commit sont exécutées sur le candidat immuable issu de l’index isolé. Le staging attribué utilise un index temporaire via `GIT_INDEX_FILE`, sans consommer le staging partagé d'un autre writer ; après commit, il ne synchronise les chemins attribués dans l'index appelant que si celui-ci ne contient aucune modification staged concurrente sur ces chemins. Les validations longues sont faites avant le commit sur l’arbre isolé ; si elles passent, le lot est commité puis poussé immédiatement. Seules les modifications touchées par un défaut obligatoire démontré et non résolu restent dirty. Après publication, les preuves réutilisées sont rattachées au SHA publié ; toute validation obligatoire en échec est diagnostiquée et, si corrigeable, corrigée dans un commit attribué avant revalidation. V8 reste informatif et le commit n'atteste pas sa conformité ni n'autorise à lui seul sa publication. Le post-commit enregistre automatiquement la provenance Git du nouveau commit et récupère les intentions de lot présentes ; le publisher reconstitue idempotemment les faits manquants après interruption. Au pre-push, les faits Git, la sécurité et l'intégrité sont vérifiés séparément pour chaque SHA ; une attribution de lot ou de hunk historique inconnue n'est pas bloquante. Le runner Web écrit une preuve comportementale liée au SHA/base, au tree et aux empreintes des fichiers de test exécutés ; le publisher et le hook la vérifient avec le gate V8 applicable avant de réutiliser les tests. Si elle manque ou échoue, les tests comportementaux exacts sont relancés. Cette preuve reste obligatoire indépendamment de `COVERAGE_ENFORCEMENT_SUSPENDED`; V8 seul reste informatif pendant suspension. Le lock `publication-finalization` est pris après les validations immuables, uniquement pour revalider les refs, terminer le commit/push et confirmer le résultat. Une avancée compatible de HEAD ou origin/main force le recalcul et la revalidation du candidat ; `read-tree -m -u` matérialise les changements des chemins propres dans l'index et le checkout sous ce verrou, tandis que les changements étrangers staged, unstaged et untracked sont préservés. Une collision réelle bloque la réconciliation. La mise à jour de `refs/heads/main` compare sa valeur attendue (CAS) ; en cas d'échec, le publisher relit la ref et tente une récupération index/checkout sous verrou, sinon rapporte l'échec sans reset destructif. `publish-main.mjs` vérifie la provenance Git de chaque commit publié depuis ses changements réels, y compris ceux qu'un commit suivant annule. Les faits vérifiables sont conservés dans le git-common-dir ; les attributions explicites par SHA/chemin restent intactes, mais une attribution manquante ou partielle ne bloque pas. Le scope calculé depuis Production Vercel sert aux validations et rapports, jamais à autoriser les chemins du push. Appliquer la synchronisation obligatoire de R07/R09 et des modalités MAIN-ONLY d'`AGENTS.md` au début et à la fin du lot, même sans nouveau commit : utiliser `npm run publish:main` si les refs diffèrent, y compris lorsque le checkout est seulement en retard. Une fois le retard résorbé, si aucun commit n'est en avance, constater la convergence sans push. Ne toucher à aucun fichier dirty étranger ni à son staging. Avant tout push effectif, le publisher exige exactement une destination via `git remote get-url --push --all origin`, vérifie l'identité liée au credential de cette URL, puis contrôle toutes les règles effectives et tous leurs rulesets sources. Seul le bypass `update` explicitement autorisé à l'identité courante est accepté ; toute destination multiple ou incertaine bloque le push. Les protections `deletion`/`non_fast_forward`, hooks et contrôles restent intacts. Aucun helper ne modifie les rulesets.

Lorsque `COVERAGE_ENFORCEMENT_SUSPENDED=false`, le runner Web ciblé mesure tout le périmètre au premier passage puis ne remesure que les fichiers déficitaires ; il assemble les lignes complètes et dénominateurs des fichiers conformes/tolérés et déficitaires dans la preuve du candidat. Les lots sous 100 lignes ajoutées + supprimées peuvent être `EXEMPT_SMALL_DIFF` uniquement hors chemins critiques, binaires et fichiers générés/lockfiles ; ce statut n'est pas PASS V8. À 100 lignes ou plus, la preuve est obligatoire. La suspension publiée reste active par défaut et aucune règle de ce paragraphe ne lève cette suspension. `DEVELOPMENT` conserve sa politique incrémentale. `FULL` exige ses rapports globaux exacts ; `RELEASE` utilise soit la preuve FULL globale, soit DEPLOY et ses contrôles essentiels au déploiement Web. Une mesure de zone volontaire reste une observation séparée de la publication.

`DEVELOPMENT`, `FULL`, `DEPLOY` et `RELEASE` sont des profils de validation, pas des états de livraison et ne modifient pas les règles R01–R12. DEPLOY atteste indépendamment les contrôles essentiels du candidat Web publié et n'exige pas FULL. Si la production active n'a pas de SHA Git vérifiable, seul `--bootstrap-unverified-production` autorise une nouvelle référence : l'inspection Vercel confirme le projet, l'alias actif et l'absence de SHA, sans fabriquer de provenance historique. Le plan utilise alors l'inventaire Web du candidat. Si le SHA de production est vérifié mais que le diff publié ne contient aucun changement Web, `--validate-web-inventory` conserve ce SHA réel et valide explicitement tout l'inventaire Web du candidat ; la preuve garde séparément le diff Git réel et son scope `WEB_INVENTORY`. Les contrôles supplémentaires restent proportionnés au risque conformément à R09. Un préflight Supabase et une publication Git sont des opérations indépendantes ; l'application DB suit le runbook et ses preuves PostgreSQL.

Le préflight Supabase classe les effets SQL exécutables : `ORDINARY` pour une
évolution compatible sans risque critique, `SENSITIVE` pour un changement
effectif de confidentialité, AuthZ, RLS, intégrité, concurrence ou mutation
historique, et `REVIEW_REQUIRED` lorsque l'ordre ou l'effet reste indécidable.
Le sélecteur SQL CI réutilise cette classification et le catalogue des preuves :
les migrations ordinaires ne déclenchent pas de replay PostgreSQL, les sensibles
sélectionnent leurs contrats pertinents, et les inconnues gardent le plan
conservateur. Les mots-clés dans les commentaires ne déterminent pas le risque.
La lane complète reste disponible pour un dispatch `FULL` explicite.

Le runner Node `scripts/ci/run-script-tests.mjs` garde le reporter `dot` pour
la progression et le statut de chaque batch, et recueille en parallèle un
rapport JUnit interne pour agréger les durées de cas par fichier de test.
`test_case_seconds` est une somme de durées observées des cas (pas une durée
murale par suite) ; `wall_seconds` mesure le temps du batch, et `total_wall_seconds`
inclut découverte et lots parallèle/exclusif. Les métriques de
`run-node-coverage.mjs` distinguent préflight, pipeline c8 et publication de
preuve ; le pipeline c8 réunit encore l'exécution et la génération de rapports.
Ne pas présenter son résidu comme la durée isolée de génération V8. En
`DEVELOPMENT`, la sélection Node compare les SHA exacts fournis et suit les
imports locaux statiques transitifs, les ressources littérales lues et les
scripts explicitement consommés jusqu'aux tests ; un graphe incomplet, une base
absente ou un type de changement non démontré rétablit la suite complète.
`FULL` conserve toujours l'inventaire intégral. La sélection partielle
reste désactivée si le gate V8 Node est réactivé. Les suites Git exclusives
restent séparées des suites parallèles et s'exécutent séquentiellement ; leur
batch autonome retire les variables `CMM_DYNAMIC_CANDIDATE_*` qui contaminent
les dépôts Git temporaires. Il inclut `run_validation_mode.test.mjs`, qui échoue
lorsque ces variables transforment ses scénarios `WORKTREE` en candidats
dynamiques. Le nombre de suites exclusives suit `EXCLUSIVE_SCRIPT_TEST_FILES`
et ne constitue pas un invariant. Le cache npm de `actions/setup-node` est une
réutilisation du cache, pas une installation supprimée ; comparer les étapes
`npm ci`, restauration cache, lots et job complet séparément sur des campagnes
de même SHA/protocole avant d'annoncer un gain.

Le runner affiche `discovery_seconds` pour l'inventaire des tests,
`selection_seconds` pour le choix du profil, le graphe d'import et la partition,
puis `runner_overhead_seconds` pour l'écart entre la durée totale et les lots
parallèle/exclusif. Ce dernier inclut les démarrages de processus et la
finalisation des rapports ; il ne s'ajoute pas aux temps muraux des lots. Les
scripts dépendants sont analysés une fois chacun par calcul de sélection. Le
préflight du candidat, l'installation npm, la restauration du cache et la
matérialisation/nettoyage du candidat restent mesurés séparément par leurs
étapes canoniques.
Le sélecteur transitive des tests Node suit les imports locaux et les chemins
de ressources littéraux lus par `readFile`, `readFileSync` ou
`createReadStream`, y compris Markdown/MDX, données JSON, SQL et fichiers de
contrat. Une modification documentaire sélectionne donc uniquement les suites
dont le graphe lit explicitement cette ressource. Un graphe incomplet conserve
le fallback complet ; les manifests et configurations Node restent également
des changements de suite complète.

Référence historique avant correction : le run CI 46407394560 sur
`5b6c4b6052d7821827f4c933b71cde6e618a7fac` a restauré le cache npm, installé
1 432 paquets en 30 s, puis passé 254,7 s dans Node : 52,5 s pour les 204
fichiers parallèles et 202,1 s pour les cinq exclusifs. Le run a échoué et son
ancien parseur JUnit sous-comptait les cas ; ces chiffres sont un repère de
durée, pas une preuve verte ni un décompte valide. Le cycle de réception du
1er décembre confirme, à partir des workflows publiés, un gain SQL de 241 s à
69 s (−71,4 %) et un gain Node de 313 s à 61 s pour les jobs comparés. Le
périmètre Node diffère : ce chiffre ne constitue pas un avant/après strict du
coût total Node. Les jobs Web `web-tests` historiques observés ont duré 46–63 s
et `web-static` 209–243 s ; une validation Mobile a pris 58 s sur un run
réussi. Aucune base appariée n'établit un gain Web ou Mobile. Les coûts de
publication concurrente ne sont pas instrumentés de façon comparable. Ne pas
déduire un gain global depuis ces durées isolées, et ne pas relancer les
références déjà acquises uniquement pour remplir la matrice.

L'analyse du coût complet suit les objectifs de durée et la boucle de diagnostic
de R09 dans `AGENTS.md`. Utiliser les phases et compteurs déjà produits par les
runners, publishers et rapports CI : durée murale par job/étape, durées des cas,
attentes et commandes parallèles restent des mesures distinctes. Ne pas sommer
des durées parallèles comme si elles étaient murales ni inférer une génération
V8 isolée du pipeline c8 combiné. Un test local rapide vérifie une hypothèse ;
le coût et le résultat de la campagne finale restent rattachés au SHA exact.
`reuse-supabase-sql-evidence.mjs` peut éviter une relance identique en
`DEVELOPMENT` seulement si le run GitHub, le candidat SHA, tous les stages,
l'arbre complet des migrations et chaque cible demandée ont une preuve PASS
exacte. `FULL`, `RELEASE`, les campagnes planifiées, `SKIPPED` et toute
incertitude retombent sur le chemin canonique complet.

Les scripts de validation et de publication préservent les changements étrangers et ne les incluent jamais par simple présence au démarrage. Les décisions d'attribution du commit courant sont injectées explicitement par l'appelant ; les scripts ne déduisent pas l'owner depuis l'état dirty. La provenance Git des commits déjà créés (auteur, parents, tree, chemins) est enregistrée automatiquement et ne constitue pas une attribution de lot.
Les empreintes structurelles par fichier et par itération restent liées au candidat, à la base, aux sources, aux tests exécutés, à la configuration et à la politique exacts ; les dénominateurs V8 sont conservés dans la preuve composite. Le booléen canonique `COVERAGE_ENFORCEMENT_SUSPENDED` gouverne tous les producteurs, vérificateurs et exigences d'artefacts : `true` suspend uniquement les obligations V8, `false` les rétablit sans changer seuils ni ratchets. Les tests comportementaux, l'identité exacte du candidat, les contrôles de sécurité/intégrité et les preuves indépendantes de V8 restent obligatoires dans les deux états.

### LEGACY / COMPATIBILITY

Les anciens noms `workspace:*`, `codex/*`, `publish/*`, les claims, locks,
worktrees liés et métadonnées de runs ne décrivent que la migration historique.
Ils ne gouvernent aucun nouveau lot et ne doivent pas être consommés par les
guards CURRENT.

## Portée Git des contrôles

### Audits quality dans le checkout canonique

`npm run audit:quality -- <mode>` peut démarrer dans un checkout dirty ou
concurrent, avec des fichiers untracked, des commits locaux non publiés ou
`HEAD != origin/main`. Le runner capture le SHA immédiatement, ne prend pas
ces états comme une autorisation d'attribuer le worktree au SHA, et conserve
dans chaque manifeste l'état initial, les changements observés, le statut de
l'engine et sa provenance de lecture. Les engines qui lisent un arbre Git
immuable portent `COMMITTED_SNAPSHOT`; ceux qui lisent le checkout courant
portent `WORKTREE_LIVE`. Une évolution du dépôt pendant l'exécution produit
une sortie informative ou en échec, jamais une suppression silencieuse des
résultats.

Les exécutions utilisent un `runId` dans des noms de fichiers plats sous
`artifacts/quality-audits/<SHA>/` :
`<audit>--<runId>--{report,manifest}.json` et
`<audit>--<runId>--summary.md`. Le mode `all` ajoute le même triplet avec
`audit=all`. Le `runId` et l'écriture atomique empêchent deux audits parallèles
de s'écraser. L'enregistrement et la lecture d'un marqueur d'exécution passent
par le même verrou borné que l'inventaire, la migration et la rétention, ce qui
empêche un démarrage de se glisser entre l'inventaire et une suppression. Un
owner du même hôte dont le PID est démontré absent peut être récupéré ; les
marqueurs anciens, ambigus ou invérifiables restent préservés avec diagnostic.
Après chaque audit terminé, le runner conserve les trois SHA les plus récemment
exécutés et, en complément, le SHA du dernier run `all` complet et valide
identifiable par ses manifestes, son rapport agrégé et son résumé. Ce dernier
run peut avoir un verdict `FAIL` et sa provenance reste informative ; les
auxiliaires présents sont pris en compte sans imposer une liste liée à une
version donnée du runner. Le plafond normal est donc de trois ou quatre SHA,
hors SHA encore actifs ou ambigus. Le runner migre les variantes legacy
reconnues sans supprimer un fichier inconnu, un lien symbolique ou une archive.
Les informations de provenance et les résultats auxiliaires restent descriptifs
et non bloquants pour ce runner : ils ne constituent pas une preuve de candidat
publié et aucun audit ne modifie automatiquement une baseline, une
justification ou un seuil.

`ui-density` est un auxiliaire du même runner. Il lit uniquement le snapshot Git
du SHA audité, dans les scopes `apps/web/src` ou `apps/mobile`, et écrit son
rapport non bloquant au triplet standard. Ses proxies TypeScript/JSX ne
constituent pas une mesure du rendu ; toute évolution de ses exclusions,
heuristiques, champs ou artefacts doit conserver les gates historiques,
`all`, le Quality Index et la rétention des rapports.

Pour `all`, les projections `quality-index--<runId>--{index.json,summary.md,bundle.zip}`
restent dans le dossier SHA et sont des artefacts système reconnus par le même
inventaire uniquement lorsqu'un manifeste `all` valide du même SHA et du même
`runId` les rattache au run. Une projection orpheline, comme un rapport ou
résumé classique sans manifeste correspondant, rend le SHA ambigu : aucune
preuve du dossier ne doit alors être migrée ou supprimée, et le diagnostic doit
identifier l'artefact concerné. Les projections valides sont supprimées avec
le dossier lorsqu'il sort des trois versions conservées et n'est pas le SHA du
dernier `all` complet protégé. Aucun ZIP système n'est stocké hors de ce
périmètre ; les fichiers externes, noms inconnus, preuves ambiguës et
suppressions incertaines restent préservés avec un diagnostic explicite. Une
rétention différée par verrou ou protection active ne modifie pas la limite de
référence et expose son état (`LOCK_ACTIVE`, owner ambigu ou `DELETE_FAILED`)
au caller.

Le mode `all` ajoute aussi, dans le rapport agrégé et la projection consolidée,
une dimension documentaire non bloquante calculée sur les fichiers Markdown et
MDX suivis par Git du SHA audité. Elle mesure lignes, octets, titres, sections,
liens internes et cycle de vie explicitement attesté ; elle n'applique pas les
seuils du code TypeScript et ne modifie aucun document inspecté. Un ancien run
dont le rapport agrégé ne contient pas cette dimension reste `NOT_MEASURED` en
projection offline.

- les contrôles manuels de changements peuvent utiliser la portée `WORKTREE` :
  c’est l’état partagé et évolutif du checkout, qui peut inclure le dirty state
  et les untracked étrangers ; ce scope n’autorise pas à modifier un chemin
  étranger et ne constitue pas une preuve de commit ou de publication ;
- le contrôle de pré-commit doit utiliser exclusivement la portée `STAGED`,
  c’est-à-dire le contenu exact issu de `git diff --cached`, en ignorant le
  dirty state et les untracked étrangers ;
- le contrôle de pré-push réel doit utiliser exclusivement la portée
  `PUSH_CANDIDATE`, c’est-à-dire les références et commits effectivement
  transmis par le protocole pre-push Git ; il doit scanner les ranges réellement
  envoyés plutôt que `HEAD`, `origin/main` ou le checkout courant ;
- chaque check statique du pre-push doit recevoir `--ref=<local-sha>` et lire
  l'arbre Git exact correspondant, sans staged, unstaged, untracked ni commit
  local étranger. Les SHA identiques sont dédupliqués ; une ref supprimée n'a
  pas d'arbre candidat ;
- les cinq contrôles statiques critiques de la voie rapide sont invoqués par un
  seul `run-static-candidate-check.mjs` avec plusieurs `--script`. Le runner
  matérialise l'arbre du SHA exact une seule fois, exécute les checks dans
  l'ordre déclaré, vérifie qu'aucun check ne modifie cette source et nettoie la
  candidate dans son `finally`. L'invocation historique avec un seul
  `--script` reste compatible. Les métriques `STATIC_CANDIDATE_*` et
  `PREPUSH_*_SECONDS` rendent la durée et le nombre de matérialisations
  observables sans changer le périmètre de validation ;
- le pre-push rapide conserve protocole Git, fast-forward, diff check, audit
  secrets, contrôles statiques critiques et preuves SQL de syntaxe applicables
  sur le PUSH_CANDIDATE exact. Il vérifie une preuve comportementale exacte et
  exécute les tests Vitest related seulement si cette preuve n'est pas valide.
  Le gate V8 est vérifié séparément et ne remplace pas cette preuve. Jusqu'à nouvel ordre, la mesure V8
  est informative et l'absence ou l'insuffisance de sa preuve ne bloque pas
  la publication. Il ne lance pas automatiquement la
  suite Web globale, test:scripts, lint global, typecheck global, build ou
  Vercel et n'installe aucune dépendance. Les reprises de déficits suivent la
  procédure de TESTING.md ; le candidat final est vérifié par ref poussée,
  tandis que l'attribution et les chemins de couverture portent sur toute la
  plage. Ne pas créer une obligation de couverture comportementale par commit
  intermédiaire qui rendrait inopérant un correctif ultérieur ;
- les gates dynamiques lourdes du pre-push complet (`test:scripts`, lint,
  typecheck, Vitest et build) utilisent `DYNAMIC_CANDIDATE` et un arbre
  éphémère construit exclusivement depuis le SHA candidat sous
  `artifacts/validation/prepush-candidate/<sha>/`. Elles ne doivent jamais
  lire le WORKTREE ni ses fichiers étrangers ; les gates compatibles invoquent
  le matérialiseur avec `--dependency-mode=reuse`, tandis que les builds
  npm/Vercel utilisent explicitement `--dependency-mode=isolated`. Cette voie
  complète est opt-in avec `npm run prepush:guard -- -Full`; les validations
  larges restent disponibles via les commandes de release canoniques ;
- la sélection de tests suit la même frontière : le pré-push rapide produit dans
  `DYNAMIC_CANDIDATE` les tests comportementaux `vitest related` sur les chemins
  dérivés de tous les commits envoyés. Jusqu'à nouvel ordre, V8 peut être mesuré
  à titre informatif, mais sa preuve et ses seuils ne sont pas bloquants. `-Full`
  conserve ses suites de tests et les contrôles globaux ; les autres rapports restent
  dans un `DYNAMIC_CANDIDATE` avant vérification du SHA exact ;
- `work/` est interdit à la racine du dépôt, y compris pour les fichiers
  temporaires ; aucun générateur ne doit y écrire. `artifacts/` est la
  destination par défaut de tous les rapports, audits, preuves, exports, ZIP
  et temporaires, avec SHA et `runId` lorsque disponibles. Une exception
  n'existe que si un contrat précis impose une sortie native d'outil, un cache
  technique, un fichier de production ou une documentation durable ; toute
  nouvelle exception est documentée et vérifiable. Aucun dossier racine ad hoc
  n'est autorisé ; une preuve durable destinée au dépôt relève de
  `documentation/` ;
- les lifecycle temporaires réutilisent
  `scripts/ci/candidate-lifecycle.mjs` : candidates dynamiques sous
  `artifacts/validation/prepush-candidate/<sha>/`, sorties Next sous
  `artifacts/validation/playwright-next/<runId>/.run-<id>/`, et SQL
  read-only éphémère sous
  `artifacts/validation/supabase-inspection/<runId>/.run-<id>/`. Chaque cible
  porte son owner local et ses PIDs enfants ; le runner arrête et attend ses
  enfants avant suppression, détache ses liens puis vérifie l'absence. Une
  interruption abrupte laisse un résidu marqué pour inventaire ; elle ne le
  rend pas automatiquement supprimable ;
- aucun `publication-candidate`, clone, worktree ou copie persistante n'est
  autorisé ; le check read-only `check:candidate-lifecycle` signale les
  résidus sans les supprimer ;
- `npm run check:candidate-lifecycle -- --strict` applique le ratchet contre
  `scripts/checks/candidate-lifecycle-baseline.json` : toute nouvelle
  candidate générée, entrée canonique inconnue ou entrée ad hoc est bloquante.
  La baseline ne contient plus de résidu historique ; aucune entrée inconnue
  n'est supprimée automatiquement ;
- un rapport de script qui crée une candidate doit indiquer
  `CANDIDATE_CREATED`, `CANDIDATE_PATH` et `CANDIDATE_CLEANUP`. Un cleanup en
  échec est bloquant pour un verdict final `terminé` ;
- un outil ou une dépendance absente est un blocage `HOST_ENVIRONMENT` explicite,
  jamais un `SKIPPED_PARALLEL_CHANTIER`. Le fallback manuel matérialise `HEAD`
  comme candidat dynamique ;
- l'invocation manuelle du guard sans protocole peut utiliser le fallback
  `origin/main...HEAD`, affiché explicitement comme `manual-fallback`, mais
  ses checks statiques doivent utiliser `--ref=HEAD` ;
- le hook `.githooks/pre-commit` reste automatique et bloquant sur `STAGED` en
  sélectionnant les contrôles selon les fichiers stagés (tout en conservant
  systématiquement sentinelles canoniques, audit des secrets et `git diff
  --cached --check`) ; le hook `.githooks/pre-push` doit exécuter le garde
  rapide sur le `PUSH_CANDIDATE` exact transmis par Git ; les contrôles
  statiques du candidat doivent rester sans installation de dépendances et
  sans démarrages de processus redondants. Ne jamais relancer manuellement un
  contrôle déjà couvert de façon équivalente par ces hooks, sauf nécessité de
  diagnostic. Pour la couverture, ne réutiliser qu'une preuve exacte validée
  par le moteur canonique ; une preuve absente ou invalide déclenche la mesure
  requise. Les optimisations de coût doivent conserver tous les contrôles et
  les périmètres de sélection, et être accompagnées de tests de non-régression
  et de mesures comparables. Si une ressource temporaire
  est indisponible, attendre puis réessayer avec un backoff borné (30 s, 60 s,
  120 s ; maximum environ 5 minutes) ; ne pas abandonner au premier échec
  transitoire ; si le blocage est structurel (outil absent,
  authentification/permission manquante ou contrat impossible à satisfaire),
  arrêter avec le diagnostic exact ; ne jamais contourner le garde ni pousser
  un candidat non validé. Les validations larges relèvent de la CI ou d'une
  préparation explicite de release ;
- `npm run checks:changed` reste l'alias `WORKTREE` du mode `DEVELOPMENT` de
  développement et ne constitue pas une preuve de publication. Un échec
  attribuable à un chantier parallèle peut être classé
  `SKIPPED_PARALLEL_CHANTIER` si `STAGED` et `PUSH_CANDIDATE` restent verts ;
  une violation du candidat demeure bloquante et aucun fichier étranger ne doit
  être modifié pour faire disparaître l’échec ;
- `STAGED` et `PUSH_CANDIDATE` sont distincts : le premier décrit le contenu
  exact candidat du commit, le second les refs et commits effectivement
  publiés par le push ;
- toute modification d'un hook ou d'un script de scope doit préserver ces
  frontières, ne jamais utiliser `git add -A` et tester au moins un fichier du
  candidat et un fichier étranger hors candidat lorsque pertinent.

## Trois modes canoniques de validation

Le workflow CURRENT destiné à Codex possède trois modes clairement séparés :

- `DEVELOPMENT` via `npm run checks:fast`, budget dur de 360 secondes, ciblé et
  préventif par défaut ;
- `FULL` via la voie de validation globale sur candidat immuable, sans budget
  global, uniquement sur demande explicite ; il couvre
  tous les domaines sans dépendre du diff ;
- `RELEASE` via `npm run release:check -- --sha=<sha>`, qui autorise soit un
  SHA disposant d'une preuve FULL verte, soit une attestation DEPLOY autonome
  au profil `deploy`, avec provenance publiée et contrôles Web essentiels verts.

Lorsqu'un `FULL` est explicitement lancé, rapporter fidèlement ses résultats et
corriger uniquement les erreurs attribuables au lot gelé. Signaler séparément
les défauts préexistants ou étrangers, sans modifier leurs fichiers. Aucun
échec hors périmètre ne justifie l'extension du lot ou une nouvelle campagne.
Une dérive de candidat est un échec de stabilité, jamais un `PASS`.

Le planificateur ne déclenche jamais `FULL` implicitement. Les suites Web
complètes, duplication, cycles, Knip, mutation, E2E et audits distants restent
donc disponibles pour FULL sans être ajoutées aux hooks. La CI exécute toutefois
les tests liés et une observation Web ciblée lorsque le diff concerne des fichiers
runtime instrumentables, ainsi que Node ou Python selon leurs producteurs ;
`FULL` conserve les mesures globales et le job mobile reste séparé. Un changement
documentaire ne déclenche pas de mesure. Un contrôle différé en DEVELOPMENT est
`SKIPPED_BY_POLICY`, jamais `PASS`. Le gate `quality:cycles` est actuellement
suspendu par cette politique : son invocation produit cette preuve explicite
sans lancer GitNexus jusqu'à réactivation documentée.
Le rapport doit indiquer `VALIDATION_MODE`, `CANDIDATE_SCOPE`,
`ELAPSED_SECONDS`, `TIME_BUDGET_SECONDS`, les contrôles `PASSED`, `FAILED` et
`NOT_RUN`, ainsi que `VERDICT`. Un dépassement est explicitement
`TIME_BUDGET_EXCEEDED` ; un contrôle non lancé faute de budget est
`NOT_RUN_TIME_BUDGET`, jamais un succès.

Les commandes spécialisées (`typecheck`, lint, Vitest, build, sécurité,
gouvernance documentaire, migrations, `test:scripts`, etc.) sont des briques
sélectionnées par ces modes, pas des modes supplémentaires. Un même contrôle
ne doit pas être relancé sans raison ; lorsqu'une suite plus large le couvre,
le rapport porte `ALREADY_PROVEN`. `WORKTREE`, `STAGED`, `PUSH_CANDIDATE` et
`DYNAMIC_CANDIDATE` restent des scopes de contenu et d'exécution, pas des
modes de validation. Les anciens alias (`checks:changed`, `checks`,
`checks:global`) restent des compatibilités bornées vers les deux modes.

En `DEVELOPMENT`, FAST ne répète pas l'audit des secrets ni la gouvernance
documentaire : le pre-commit audite les fichiers staged et le pre-push vérifie
les secrets et la gouvernance sur le candidat exact. FULL et DEPLOY gardent
leurs contrôles canoniques.

Les quality checks applicatifs partagent aussi le sélecteur produit
`--scope=web|mobile|all`, défini par `scripts/checks/quality-scope.mjs`.
`web` et `mobile` restent attribuables à leur workspace ; `all` conserve le
ratchet monorepo. Les scripts, E2E, documentation, vendor, workflows et
contrats de dépendance restent transversaux et doivent être signalés comme
tels, jamais ajoutés aux compteurs d'une application. Une commande historique
sans `--scope` conserve `all` pour la compatibilité.

La politique des fichiers volumineux est portée par
`scripts/checks/top-heavy-policy.mjs` et réutilise `classifyFileKind()` :
runtime REVIEW `>500` lignes ou `>40 KiB`, HARD `>1000` lignes ou `>50 KiB` ;
test REVIEW `>1000` lignes ou `>50 KiB`, HARD `>1500` lignes ou `>80 KiB` ;
data/config REVIEW `>800` lignes ou `>50 KiB`, HARD `>1500` lignes ou `>80 KiB`.
`generated` n'est exclu que si une provenance régénérable est prouvée ; sinon
il reste soumis à un contrôle conservateur. `--enforce` bloque tout nouveau
REVIEW ou HARD et toute croissance au-delà du plafond ratifié du KIND. Le
checker lit la baseline canonique `scripts/checks/heavy-files-baseline.json`.

La baseline versionnée v3 sépare les responsabilités : `allowed[]` reste un
inventaire d'exceptions HARD explicitement ratifiées, avec `path`, `decision`,
`reason`, `kind`, `reviewedRef`, `maxLines` et `maxBytes`; seuls
`COHESIVE_SINGLE_FILE` et `DEFERRED_SPLIT` sont autorisés. `review[]` contient
uniquement des plafonds numériques REVIEW (`path`, `kind`, `status`,
`reviewedRef`, `maxLines`, `maxBytes`) et ne constitue aucune décision
architecturale. Un
`status: IMPROVED` conserve le plafond abaissé après le retour sous REVIEW et
bloque tout retour au-dessus de ce plafond. Les entrées disparues des fichiers
mesurés ou des roots restent stale ; un fichier seulement repassé sous REVIEW
reste dans la baseline pour conserver le ratchet. Ne pas ajouter d'exception
pour contourner un garde-fou.

### Qualification et priorité des familles jscpd

Lire les deux occurrences CURRENT et regrouper les fingerprints par
responsabilité avant toute mutation. Une famille reçoit une qualification :

- `MIGRATE_TO_CANONICAL` : migrer les consommateurs vers un owner déjà établi ;
- `CENTRALIZE_OWNER` : créer un owner commun seulement si une règle métier
  durable est réellement partagée et que la divergence évitée est démontrée ;
- `DELETE_PROVEN` : suppression justifiée après vérification des consommateurs ;
- `KEEP_INTENTIONAL` : duplication nécessaire à une frontière, une sémantique
  distincte, une lisibilité ou une preuve indépendante ;
- `TEST_SHARED_HARNESS` : mutualiser seulement l'infrastructure de tests, sans
  absorber les assertions métier ni de sécurité ;
- `NO_ACTION_NOISE` : similarité de texte sans gain architectural réel.

Prioriser les familles selon le risque et la source canonique :

```text
P0 sécurité, AuthN/AuthZ, RLS, ownership, scope, invariant sensible
P1 sources de vérité métier concurrentes
P2 duplication runtime de domaine, persistance ou API
P3 infrastructure runtime réutilisable
P4 infrastructure commune de tests
P5 duplication intentionnelle
P6 bruit textuel
```

Traiter P0 à P3 avant P4, sauf test nécessaire à la protection immédiate du
runtime ; pour une famille mixte, traiter d'abord son owner runtime. P5 et P6
ne sont pas des objectifs de réduction. Les preuves et le schéma persistant
des justifications sont définis dans
`documentation/development/TESTING.md` ; les familles conservées restent
réexaminables si leur contrat change.

### Condition d’arrêt des lots de duplication en FULL

Un lot de duplication ne peut être clôturé qu’après, dans cet ordre :

```text
rapport jscpd courant lu
→ familles touchées qualifiées
→ priorité P0–P6 justifiée
→ mutations cohérentes
→ validations de contrats ciblées
→ FULL : quality:duplication sur le candidat final exact
→ aucun nouveau fingerprint
→ métriques finales observées
```

Le cadre universel est dans `AGENTS.md` ; la qualification et la priorité
P0–P6 sont définies ici. La mesure jscpd et ses ratchets restent dans
`documentation/development/TESTING.md`. Pendant `DEVELOPMENT`, jscpd n'est pas
déclenché automatiquement par une extraction, un import ou un refactor et ne
constitue pas une condition de staging, commit, push ou clôture. Une
vérification ciblée reste possible si un risque concret est démontré. En
`FULL`, `SKIPPED` ou `NOT_RUN` pour jscpd ne constitue pas une validation : le
rapport doit mesurer le même candidat final que celui qui sera committé, et
toute modification ultérieure impose de l'actualiser.

Ne jamais relever seuil, grâce, baseline ou exclusion pour fermer le lot. Une
mise à jour de baseline n’est recevable que pour ratifier une amélioration
mesurée sous la politique existante. Si une validation de sécurité directement
concernée échoue, la condition d’arrêt reste non satisfaite.

## Nettoyage et mutations

- un cleanup destructif exige une provenance démontrée, une cible explicite et
  un périmètre vérifié ;
- conserver les artefacts utiles et les chantiers parallèles ; ne jamais
  nettoyer ou réinitialiser une zone étrangère ;
- ne pas transformer un diagnostic, un rapport ou un dry-run en preuve de
  mutation appliquée ;
- respecter les options et garde-fous propres à chaque script avant toute
  opération distante.

Les artefacts générés doivent rester dans les emplacements prévus par le
script ou dans les dossiers techniques existants, jamais à la racine par
commodité.

`npm run artifacts:inventory` parcourt uniquement les métadonnées sous
`artifacts/`, ignore les liens sans les suivre, déduplique les identités de
fichier disponibles et signale les volumes logiques et uniques, provenance,
SHA/runId détectables, propriétaires et diagnostics. `npm run artifacts:clean`
est en dry-run ; `npm run artifacts:clean -- --apply` supprime les candidates
éphémères seulement si leur marqueur complet concorde avec famille, clé, dépôt
et chemin, si le propriétaire local et tous ses enfants sont absents, si les
chemins sont sûrs et non suivis, et si l'empreinte n'a pas changé. Les builds
Next reconnus par un `tsconfig` généré ou un layout `.next/dev` strictement
allowlisté sont supprimés après confirmation sous verrou qu'aucun serveur
Playwright/Next n'est actif ; une erreur ou un état processus inconnu préserve
les cibles. Le verrou `artifacts/.lifecycle.lock` protège aussi l'identité
réobservée d'un verrou périmé avant sa récupération. Les liens, jonctions,
preuves référencées, owners inconnus, backups et exports restent préservés.
Les hooks n'exécutent pas ce scan récursif.

Rétention opérationnelle : les candidates et builds isolés sont nettoyés en fin
d'exécution ; un résidu n'est récupéré qu'après preuve de sortie de ses PID ou
de l'absence de processus Next associé. Les rapports bruts Playwright et logs
ordinaires ciblés expirent après 7 jours ; les diagnostics compacts après 30
jours. Le reporter Playwright, la fermeture du serveur de validation, le
producteur de logs bornés et `artifacts:clean -- --apply` déclenchent le même
nettoyage. Les logs ordinaires limités aux fichiers `.log` racine, `logs/` et
`qa/` expirent ; les sorties `validation/`, CI, backups et exports restent
hors de cette règle générale. Avant mutation, il vérifie les références des manifests de preuve,
les chemins suivis, les liens, l'activité et l'empreinte. La politique
quality-audits reste gérée par son owner canonique ; preuves de publication,
déploiement et chantier ouvert, backups, exports, références ambiguës et
provenance inconnue restent protégés. Le volume visé est ≤2 Go hors preuves
protégées et sorties actives ; 5 Go déclenche une alerte sans sacrifier une
preuve pour atteindre le quota.

Validation locale des scripts lorsque les tests associés existent : commencer
par lancer directement le fichier de test associé s'il est autonome (`node
--test <fichier.test.mjs>`, avec les options Node propres au fichier) ou la
commande ciblée canonique du script. Utiliser `npm run test:scripts` pour une
itération locale complète uniquement lorsque le runner, sa découverte,
l'ordonnancement ou un harness partagé est modifié, qu'une validation complète
est explicitement demandée, ou qu'un risque transversal démontré exige la suite.
Avant cette suite, vérifier son
coût, l'état mutable du worktree et ses dépendances exclusives. Un résultat
obtenu sur un worktree mouvant n'est pas une preuve du candidat immuable ;
après une modification, relancer d'abord les tests exacts affectés. Ne pas
annoncer le runner complet comme PASS si un échec reste présent. Cette boucle
locale ne remplace ni ne saute un contrôle complet rendu obligatoire par un
hook, le publisher canonique ou la CI.

```bash
node --test scripts/ci/select-e2e-sql-plan.test.mjs
```
