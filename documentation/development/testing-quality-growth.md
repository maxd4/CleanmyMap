# Croissance du dépôt

> Module associé à [testing-quality.md](./testing-quality.md). Statut : `CURRENT` — mesures descriptives.

## Suivi historique de croissance du dépôt

Le suivi de croissance est une mesure descriptive et reproductible ; il ne
crée ni seuil bloquant, ni baseline, ni commit automatique. La commande
canonique est :

```bash
npm run metrics:repository-growth -- --ref=HEAD --compare=<sha> --branch=main --months=12
```

Elle lit les arbres Git des refs par SHA, sans checkout, clone, worktree,
service externe ou mutation Git, et écrit uniquement les sorties régénérables
dans `artifacts/reports/repository-growth/current/` : `repository-growth.json`
et `repository-growth.md`. `--compare` est optionnel et utilise sinon le parent
de la ref courante ; `--as-of=YYYY-MM-DD` permet de fixer explicitement
l'ancre historique. Une série mensuelle conserve la SHA exacte du dernier
commit first-parent de `main` atteint à la fin UTC de chaque mois complet. Un
mois sans commit accessible ou une histoire trop courte reste explicitement
`MISSING_HISTORY` ou `INSUFFICIENT_HISTORY` ; aucune estimation n'est ajoutée.

Les catégories sont exclusives et leur somme couvre toutes les entrées de
l'arbre Git : web runtime, mobile runtime, tests Web, tests Mobile, E2E,
tests de scripts, scripts/CI, infrastructure commune, documentation,
SQL/migrations, données/configuration, médias/binaires,
vendored/generated/lockfiles, autre texte et sous-modules. Une entrée n'est
jamais répétée dans plusieurs catégories.
Le rapport ajoute des profils détaillés qui se chevauchent : captures/traces,
PDF, données générées, patches/diffs candidats, dépendances vendored, chemins
`artifacts` et gros binaires. Ces profils ne sont pas additionnels au total et
ne doivent pas être sommés avec les catégories exclusives. Le seuil binaire
par défaut est 1 MiB.
Les bytes sont les bytes bruts des blobs Git. Les lignes physiques comptent
chaque CRLF, LF ou CR isolé comme un séparateur, avec une dernière ligne pour
un blob non terminé ; un fichier vide compte zéro. Ce compteur n'est pas un
LOC exécutable.

Le rapport expose séparément les fichiers, lignes physiques et ratios
tests/runtime pour Web et Mobile. Il expose aussi un total **monorepo** dont le
runtime est explicitement Web + Mobile ; les lignes E2E et de tests de scripts
sont affichées à part et ne sont pas présentées comme du runtime applicatif.
Le total de l'inventaire monorepo couvre, lui, toutes les catégories Git. Ces
ratios décrivent le volume des sources et ne mesurent pas la couverture.
Le nombre de fichiers au-dessus de REVIEW, HARD et dans la zone préventive
réutilise la politique `quality:top-heavy` existante.
Les objets Git historiques sont mesurés comme objets uniques (commit, tree,
blob) atteignables depuis `--branch`, avec les blobs absents de l'arbre courant
comptés séparément. Cela exclut les objets inatteignables et le surcoût
physique des packfiles ; ce n'est pas une mesure de la taille de `.git` sur
disque.

La comparaison par défaut (ou `--compare=<sha>`) mesure les nouveaux chemins
ajoutés et la croissance nette des bytes. Les budgets descriptifs, strictement
dépassés pour déclencher une alerte, sont configurables par :

```bash
npm run metrics:repository-growth -- --max-new-file-bytes=10485760 --max-net-growth-bytes=52428800 --large-binary-bytes=1048576
```

Les valeurs par défaut sont 10 MiB par nouveau fichier, 50 MiB de croissance
nette et 1 MiB pour le profil gros binaire. Les alertes sont informatives et
n'entraînent aucune mutation Git.

Le rapport consulte aussi le vérificateur canonique des manifestes de
candidats pour relever les empreintes exactes qui correspondent déjà aux
résultats cibles. Les chemins versionnés dans des zones générées/artifacts
sans référence textuelle exacte sont présentés comme candidats de revue
uniquement. Une référence dynamique peut ne pas contenir le chemin littéral ;
aucun résultat n'autorise une suppression automatique.

`npm run audit:repository-tree` reste la mesure read-only du worktree local,
incluant les fichiers non suivis et agrégats exclus. Sa limite configurable
`-MaxFileBytes` (10 MiB par défaut) produit `oversized-files.csv` et un signal
informatif pour les fichiers détaillés au-dessus du budget. Elle ne modifie
aucune entrée. Son self-test couvre un nouveau fichier synthétique sur budget.
Les historiques complexity, cycles, duplication et dead-code restent
`NOT_MEASURED` lorsqu'une preuve exacte par SHA n'est pas disponible ; une
baseline ou un résultat courant ne devient jamais une amélioration historique.

La commande est volontairement manuelle pour éviter un coût récurrent et ne
publie aucun commit de statistiques. Pour une comparaison entre deux refs,
vérifier les SHAs et conserver le JSON produit avec l'artefact de validation
du lot concerné si une preuve éphémère est nécessaire.

Les vérifications ciblées sont `node --test scripts/reports/repository-growth.test.mjs`,
`npm run audit:repository-tree:self-test` et `npm run check:doc-governance`.
