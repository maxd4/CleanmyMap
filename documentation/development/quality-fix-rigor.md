# Rigueur des corrections qualité

Statut : `CURRENT`

Toute correction d’audit traite la cause racine et conserve le diagnostic réel. Elle ne maquille pas un compteur, un finding ou un verdict.

## Conception avant implémentation

Dès la première écriture, concevoir des fonctions cohésives, strictement typées et sous les cibles applicables de [`complexity-policy.mjs`](../../scripts/checks/complexity-policy.mjs), avec une marge durable plutôt qu’au ras du seuil. Préférer les gardes précoces, tables déclaratives et fonctions pures aux chaînes de `if/else` et composants ou handlers monolithiques; ne pas créer de micro-wrapper trivial. Les helpers extraits gardent des paramètres strictement typés sans élargir un type discriminé; ne pas ajouter d’assertion non-null ni de `catch` silencieux.

Avant `npm run publish:main`, lancer `npm run check:lot-quality -- --base-ref=<base> --files=<chemins-exacts>` sur les seuls fichiers du lot et corriger toute nouvelle violation de complexité/longueur, top-heavy ou tout signal gaming, ou démontrer et justifier le faux positif selon le mécanisme canonique. Le gate compare le lot aux politiques existantes; il ne remplace pas leur définition ni les audits plus larges décrits dans [les audits qualité](testing-quality-audits.md).

## Marge et structure

Pour les seuils généraux, viser si le code s’y prête une marge durable d’environ 20–30 %, plutôt que le ras-le-seuil (`20/20`, `119/120`, `15/15`). Un plafond historique bas déjà sain (`6/7`, `53/75`) ne justifie pas de sur-découpage.

Le gate émet `QUALITY_ADVICE` pour aider à lire la distance totale aux cibles
et proposer une marge durable. Utiliser `current`, `threshold`, `delta` et
`recommendedTarget` du tableau `advice` dans `LOT_QUALITY_EVIDENCE_JSON` pour
prioriser une correction cohérente; ne pas découper automatiquement chaque
finding et ne pas traiter le conseil comme une violation. `null`/`unknown`
signifie que la mesure manque, jamais zéro. Les mesures de couverture exigent
`--with-coverage`; les clones ajoutés détectés par l’analyse gaming ne
remplacent pas une mesure jscpd complète du candidat.

Quand un fichier était déjà au-dessus de son seuil `top-heavy REVIEW` avant le lot et que le lot en réduit la taille mesurée, le gate exige après changement au plus 80 % des plafonds REVIEW en lignes et en octets (par exemple 480/600 lignes runtime ou 960/1 200 lignes de test). Une réduction qui reste au-dessus de cette marge échoue le gate. Une exception doit porter une raison explicite via `qualityDeltaExemptionReason` au publisher; cette raison est conservée dans la preuve d’attribution du lot.

`qualityDeltaExemptionReason` ne concerne que cette marge de refactor
top-heavy REVIEW. Les exemptions de findings quality-gaming utilisent
`qualityExemptions`, chacune avec un `code`, un chemin exact et une raison non
vide ; elles ne s'appliquent qu'au finding correspondant. Les codes
`gate-owner-modified` et `active-doc-exclusion` ne sont jamais exemptibles.
Aucune de ces exemptions ne neutralise les autres gates ni leurs seuils.

Les nouvelles lignes de code de plus de 220 caractères sont bloquées par le signal anti-compression du gate. Le calcul ignore les commentaires et le contenu des chaînes littérales, notamment les URL, textes UI et données; le code compact restant, dont les JSX multi-attributs, doit être déplié.

Extraire uniquement une responsabilité métier cohérente qui réduit la charge cognitive. Un micro-helper de deux lignes créé seulement pour gagner un point ou deux lignes est artificiel.

Après deux tentatives échouées de découpage local sur un même fichier, arrêter les ajustements marginaux. Choisir soit un découpage complet par sous-domaine cohérent, soit une décision canonique `KEEP_JUSTIFIED` documentée avec les contraintes observées et la raison de conserver le fichier.

## Portée de la règle

Cette règle s’applique à `complexity`, `functionLength`, `maintainability`, `top-heavy`, `duplication`, `dead-code`, `type-safety` / `ASYNC_SAFETY`, `cycles`, `structure` et `architecture-boundary`.

Corriger à la source : ne pas dupliquer de constantes, formules, versions ou contrats; ne pas créer de consommateurs ou tests artificiels; ne pas renommer, découper ou envelopper artificiellement pour contourner un contrôle. Pour le code mort, vérifier les consommateurs avant suppression et utiliser la justification canonique si nécessaire. Pour le typage et l’asynchrone, ne pas introduire de casts injustifiés, d’assertions non-null indues ou de `catch` silencieux. Pour les graphes, corriger la dépendance ou établir un contrat partagé plutôt que contourner l’analyse.

### Complexity et top-heavy conjointement

Traiter `complexity`/`functionLength` et `top-heavy` ensemble, fichier par fichier, sur chaque périmètre. Chaque extraction doit réduire la complexité ou la longueur de fonction tout en réduisant la taille du fichier source; vérifier aussi que le fichier voisin qui reçoit le code ne franchit pas les seuils top-heavy. Appliquer cette méthode par défaut aux prochains prompts du chantier qualité, même si les deux contrôles sont demandés dans des lots séparés. Traiter les fichiers volumineux purement de test ou de données sans violation de complexity dans une passe finale.

Mesurer le périmètre commun avec `npm run quality:scope -- complexity-top-heavy --dir=<dossier>` (ou `--files`, `--scope`, `--base-ref` et `--changed`) afin que les deux moteurs observent la même sélection.

Pour une clôture d’audit, ajouter explicitement `--strict` afin que toute
complétude `PARTIAL` ou mesure `NOT_MEASURED` sorte en code non nul. Un
`policy=PASS` d’un producteur `informational` ne prouve pas l’absence de dette
active ; consulter ses findings, dont la politique est `NOT_APPLICABLE`.
Vérifier et clôturer top-heavy uniquement avec `npm run quality:top-heavy` ou
`node scripts/checks/check-top-heavy-files.mjs --enforce` ; sans
`--enforce`, la commande n’émet qu’un diagnostic informatif.

Ne jamais affaiblir assertions, protections, seuils, exclusions ou tests pour obtenir un résultat favorable. Un faux positif démontré se traite à la source du détecteur ou par le mécanisme canonique de justification.

## Vérification

Après extraction ou déplacement, vérifier les fichiers modifiés, extraits et voisins : aucune dette ni nouvelle violation ne doit avoir été déplacée ou introduite dans un autre fichier ou une autre catégorie d’audit. Vérifier les findings résolus et les contrôles concernés sur le candidat final.

## Signal outillé de revue

Avant la revue manuelle d’un lot qualité, exécuter `npm run quality:gaming -- --base-ref=<sha-base>` pour signaler les maquillages probables du diff. Sur un candidat historique précis, ajouter `--candidate-ref=<sha-candidat>` ; sur le worktree ciblé, utiliser `--files=<chemins-séparés-par-virgules>`. `--json` fournit le rapport structuré et son résumé lisible. `--strict` retourne un code d’échec lorsqu’un signal existe, mais l’outil reste consultatif et n’est branché à aucun hook. Qualifier chaque signal contre le code et les audits propriétaires; l’absence de signal ne constitue pas une preuve d’absence de dette.
