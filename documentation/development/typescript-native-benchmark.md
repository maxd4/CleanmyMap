# Benchmark du compilateur TypeScript natif

**Statut CANDIDAT** — DX-04. Le typage de référence reste assuré par TypeScript 6.0.3. Une expérimentation CI indépendante mesure désormais le compilateur natif sans modifier les gates de typage.

## Verdict

`EXPÉRIMENTER_EN_CI`. Les deux compilateurs passent sur les deux projets dans les conditions mesurées. Le natif est plus rapide sur les deux passages. La parité observée sur les projets porte sur des diagnostics absents. Une fixture supplémentaire confirme la même erreur TS2322 et le même rejet TS5023 d’une option inconnue. Les codes de sortie en erreur diffèrent, avec 2 pour `tsc` et 1 pour `tsgo`. Conserver `tsc` comme source de vérité pendant toute expérimentation.

## Mesures locales

Windows x64, Node 24.14.0, TypeScript 6.0.3 et `@typescript/native-preview` 7.0.0-dev.20260707.2. Installation native isolée dans un répertoire temporaire, sans modification du lockfile. Les compilateurs sont exécutés séquentiellement sur les configurations des applications après génération des types Next.

| Commande de référence | Durée | Code |
| --- | ---: | ---: |
| `npm run typecheck -w apps/web` | 50,93 s | 0 |
| `npm exec --workspace apps/web -- next typegen` | 2,85 s | 0 |
| `npm exec --workspace apps/web -- tsc --noEmit --pretty false` | 23,78 s | 0 |
| `npm run typecheck -w apps/mobile` | 11,64 s | 0 |

Les mesures séparées ont été réalisées après la commande Web complète. Leurs durées ne constituent donc pas une décomposition additive de ses 50,93 s.

| Projet et passage | tsc | tsgo | Accélération | Diagnostics tsc / tsgo | Sorties |
| --- | ---: | ---: | ---: | ---: | --- |
| Web, 1 | 135,10 s | 17,94 s | 7,53× | 0 / 0 | 0 / 0 |
| Web, 2 | 149,89 s | 22,47 s | 6,67× | 0 / 0 | 0 / 0 |
| Mobile, 1 | 8,23 s | 1,04 s | 7,91× | 0 / 0 | 0 / 0 |
| Mobile, 2 | 10,14 s | 2,04 s | 4,97× | 0 / 0 | 0 / 0 |

Chaque passage utilise `--noEmit --pretty false`. Pour Web, chaque compilateur dispose d’un fichier `--tsBuildInfoFile` temporaire distinct et neuf. L’ordre est tsc puis tsgo au premier passage, puis tsgo et tsc au second. Mobile utilise sa configuration sans fichier de cache imposé. Les sorties ont été comparées par code, emplacement et message. Aucun diagnostic, y compris d’option non prise en charge, n’a été émis sur les projets. Les caches du système et la charge de la machine ne sont pas contrôlés. Les durées Web à cache de compilation neuf ne sont pas directement comparables au typecheck de référence avec cache existant.

## Reproduction

Depuis la racine, exécuter les commandes de référence ci-dessus. Installer ensuite le natif hors du dépôt, par exemple sous PowerShell avec un répertoire temporaire dédié.

```powershell
$tools = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $tools | Out-Null
npm install --prefix $tools --no-save --no-package-lock --ignore-scripts @typescript/native-preview@7.0.0-dev.20260707.2
$tsgo = Join-Path $tools 'node_modules/@typescript/native-preview-win32-x64/lib/tsgo.exe'
$tsc = (Resolve-Path 'node_modules/typescript/bin/tsc').Path
& $tsgo --version
node $tsc --version
```

Dans chaque répertoire d’application, chronométrer successivement `node $tsc --noEmit --pretty false` et `& $tsgo --noEmit --pretty false`. Pour Web, ajouter à chaque commande `--tsBuildInfoFile` avec un chemin temporaire propre au compilateur et au passage. Relever `$LASTEXITCODE` immédiatement après chaque commande. Répéter en inversant l’ordre. Le chemin du binaire doit être adapté à la plateforme. Supprimer ensuite le répertoire temporaire créé pour cette mesure.

Pour vérifier la capacité de diagnostic, une fixture temporaire contenant `const count: number = "wrong";` a produit TS2322 au même emplacement et avec le même message. Une option fictive `notARealCompilerOption` dans son tsconfig a également produit TS5023 avec les deux compilateurs.

## Limites

Deux passages sur une seule machine ne constituent pas une mesure de performance CI. Les projets sans erreur ne prouvent pas la parité sur tous les programmes erronés, les types de bibliothèques ou les plugins. Avant toute adoption, comparer les diagnostics sur des cas représentatifs et les codes d’échec dans un job expérimental sans effet sur le gate existant.

## Expérimentation CI

Le job `typescript-shadow` de `ci.yml` sélectionne Web et Mobile selon les
scopes de développement. Il dispose uniquement de `contents: read`, d’une limite
de 20 minutes et de `continue-on-error: true`. Le contrôle de comparaison est
également non bloquant et limité à 15 minutes. L’installation de
`@typescript/native-preview@7.0.0-dev.20260707.2` se fait dans un répertoire
temporaire avec `--ignore-scripts --no-package-lock`. Le binaire de la plateforme
est fourni par les dépendances optionnelles du paquet.

Après `next typegen` pour Web, le job exécute successivement `tsc` 6.0.3 et
`tsgo` avec `--noEmit --pretty false` dans chaque projet sélectionné. Web utilise
des fichiers de cache temporaires distincts et neufs. Le résumé GitHub contient
les durées, codes de sortie et une comparaison des sorties textuelles. Un échec
d’installation, de génération ou du compilateur natif ne change pas le résultat
des gates `tsc` existants. Les sorties textuelles différentes nécessitent une
revue des diagnostics, même lorsque les deux codes sont non nuls.

Une promotion future exige une parité démontrée sur une série de runs réels,
incluant des projets avec erreurs et des cas représentatifs, sans faux négatif.
Les mesures de coût et les écarts de diagnostics doivent être examinés avant
toute décision explicite de modifier les gates.
