# Runbook déploiement

## Contrat d’exploitation Vercel

Ce document décrit uniquement l’exploitation du déploiement web Vercel. Les
règles Git, de publication et de validation des candidates sont définies par
la gouvernance racine du dépôt ; ce runbook ne les duplique pas.

Le projet Vercel utilise `apps/web` comme `rootDirectory`.

Le chemin canonique lorsque l'intégration Git est active est la publication sur
`main`. Lorsque `git.deploymentEnabled: false` (ou `link: null`) est actif pour
empêcher les déploiements automatiques non validés, la procédure CLI reproductible
sur ce monorepo Windows (après `RELEASE_READY: YES`) consiste à exécuter depuis
**la racine du dépôt** (protégée par `.vercelignore`, avec `.vercel/project.json`
lié à `maxdperso/web`) :

```powershell
npm run vercel:deploy:preflight -w apps/web -- --mode=source
vercel deploy --prod --skip-domain --yes --scope maxdperso
```

La première mise en production avec provenance CLI, ou le remplacement d'une
référence historique non vérifiable, suit ce même chemin staged : `--skip-domain`
crée un deployment Production sans déplacer l'alias actif. Vérifier son état
`READY`, le projet/root, les métadonnées de provenance, les endpoints de santé
et les parcours critiques sur son URL avant `vercel promote <deployment-id>`.
Promouvoir seulement après ces vérifications. L'ancien alias reste attaché à
l'ancien deployment jusque-là et celui-ci demeure disponible pour rollback.
Ne jamais attribuer rétroactivement un SHA au deployment sans provenance.

Un `vercel deploy` sans `.vercelignore` depuis la racine peut dépasser la limite
d'upload ; un lancement avec `--cwd apps/web` réapplique le `rootDirectory`
distant et peut résoudre `apps/web/apps/web`. Ne pas utiliser `--prebuilt` sur
Windows (liens symboliques `ENOENT` et limite de fonctions Hobby). En cas
d'échec `fetch failed` côté CLI, appliquer d'abord le diagnostic réseau/CLI de
`documentation/development/host-environment.md` ; si `api.vercel.com` reste
injoignable, le repli autorisé après `RELEASE_READY: YES` est le déploiement
manuel depuis le dashboard Vercel ou un poste connecté sur le SHA exact validé.

## Publication Git et deployment Vercel

La publication Git et le déploiement Vercel sont deux opérations distinctes.
Un commit présent sur `origin/main` ne constitue pas nécessairement un
deployment si l'intégration Git Vercel est désactivée. Vercel reste propriétaire
du lifecycle de deployment ; ce runbook ne transforme pas une publication Git
en déploiement.

Pendant un moratoire Vercel, la publication Git n'est autorisée qu'après preuve
que l'intégration Git et les autres déclencheurs automatiques sont désactivés
et vérifiés. Aucun déploiement manuel, promotion, Deploy Hook ou appel d'API de
déploiement n'est autorisé pendant cette période.

Vérification distante ponctuelle du 2026-11-28, en lecture seule : le projet
`maxdperso/web` (racine `apps/web`) retourne
`gitProviderOptions.createDeployments = disabled` et
`gitProviderOptions.requireVerifiedCommits = true`. Cette observation confirme
la désactivation à cet instant ; elle n'est pas une garantie permanente. Avant
chaque release ou déploiement, relire l'état du projet distant et ses autres
déclencheurs, car `apps/web/vercel.json` seul ne prouve pas la configuration
effective du compte Vercel.

Avant une demande de déploiement Web, la voie rapide autorisée est :

```powershell
npm run checks:deploy -- --deployment-ref=<sha-production-verifie> --deployment-proof=<preuve-vercel.json>
npm run release:check -- --sha=<sha-candidat> --target=production --profile=deploy
```

Si le deployment actif de `cleanmymap.fr` ne possède pas de SHA Git vérifiable,
utiliser explicitement `npm run checks:deploy -- --bootstrap-unverified-production`.
Le bootstrap atteste l'alias actif et l'absence de provenance via l'API Vercel,
sans attribuer de SHA historique. Il valide l'inventaire Web du candidat publié
sur `origin/main` et reste indépendant de FULL.

Si la provenance du deployment actif est vérifiable mais que le diff entre ce
SHA et le candidat publié ne contient aucun changement Web (par exemple une
correction du pipeline de release), conserver la référence Vercel vérifiée et
demander explicitement la validation complète de l'inventaire Web :

```powershell
npm run checks:deploy -- --deployment-ref=<sha-production-verifie> --deployment-proof=<preuve-vercel.json> --validate-web-inventory
```

Cette preuve conserve les chemins réellement modifiés dans `changedFiles`, et
enregistre séparément `validationScope: WEB_INVENTORY` et les fichiers Web
effectivement validés. Elle n'invente aucune provenance et reste autonome de
FULL.

En présence de fichiers non suivis étrangers dans le checkout multi-writer,
exécuter la validation `DEPLOY` et le déploiement CLI exclusivement sur l'arbre
Git publié (`DYNAMIC_CANDIDATE` sous `artifacts/validation/prepush-candidate/<sha>/`) :

```powershell
$env:SUPABASE_PROJECT_REF='<project-ref-supabase-verifie>'
node scripts/ci/run-dynamic-candidate-check.mjs --ref=HEAD --command=npm --dependency-mode=isolated -- run checks:deploy -- --deployment-ref=<sha-production-verifie> --deployment-proof=<preuve-vercel.json> --validate-web-inventory
npm run release:check -- --sha=<sha-candidat> --target=production --profile=deploy
node scripts/ci/run-dynamic-candidate-check.mjs --ref=<sha-candidat> --command=vercel --dependency-mode=reuse -- deploy --prod --skip-domain --yes --scope maxdperso
```

Pour une production CLI, ce runner exige la preuve DEPLOY persistée du même SHA
et arbre Git, vérifie l'attestation de matérialisation, puis réexécute
`release:check` immédiatement avant l'envoi. Il ajoute aux métadonnées Vercel
`cleanmymapProvenanceVersion`, `cleanmymapGitSha`, `cleanmymapTreeSha` et
`cleanmymapValidationFingerprint`. Le deployment doit ensuite être inspecté par
son `deploymentId` et son alias actif : les quatre métadonnées doivent
correspondre à la preuve locale validée. L'API Vercel retourne ces valeurs dans
`meta`; leur absence bloque la provenance. Une ancienne deployment sans
`gitSource` ni ces métadonnées reste non attestée et ne peut pas être réparée
rétroactivement. Le bootstrap n'utilise aucune référence historique : il prend
`origin/main` comme base de publication puis valide l'inventaire Web complet du
candidat publié. Les contrôles essentiels sont build, sécurité, intégrité,
configuration Vercel, compatibilité Supabase et tests critiques concernés ;
Mobile, Python, couverture globale, matrice Playwright exhaustive et audit
architectural restent hors du profil sans lien démontré. Ne lancer aucune
commande CLI `vercel deploy` directe pour contourner ce contrôle.

Les inspections API utilisent `VERCEL_TOKEN` lorsqu'il est défini ; sinon elles
passent par `vercel api` et la session CLI déjà authentifiée. Aucun jeton n'est
copié dans les preuves ou affiché par le runner. Une session CLI non authentifiée
ou incapable de lire le projet bloque DEPLOY.

Pour une campagne DEPLOY autorisée à publier automatiquement, fournir en plus
la liste complète des fichiers attribués au chantier courant :

```powershell
npm run checks:deploy -- --auto-publish `
  --candidate-file=<chemin-1> --candidate-file=<chemin-2> `
  --publish-attribution=<sha-commit-local>=<chemin-attribue> `
  --deployment-ref=<sha-production-verifie> `
  --deployment-proof=<preuve-vercel.json>
```

Le runner capture les seuls fichiers attribués dans un index temporaire.
Staged, unstaged, untracked ou ignorés hors de cette attribution restent
préservés et exclus du commit. Un chemin attribué manquant ou généré, une
preuve manquante, un contrôle non vert, une divergence distante incompatible ou
un échec du push bloque la publication. Après les guards et la release gate,
le runner valide l'arbre exact, commit le lot et pousse les commits validés en
avance selon les règles universelles de gouvernance. Il vérifie enfin
`HEAD = origin/main` et la divergence `0/0`.

`--candidate-file` attribue uniquement le commit créé par cette exécution.
Tout commit local antérieur également publié doit avoir une attribution
explicite par SHA via une option répétée `--publish-attribution=<sha>=<path>`.
Le publisher examine les chemins de chaque commit de la plage, même si un
commit suivant annule un changement. Le diff depuis Production Vercel détermine
les contrôles DEPLOY, jamais l'attribution des commits du push.

Cette preuve DEPLOY est distincte de FULL et couvre le diff Web depuis la
Production vérifiée lorsque son SHA est attesté. Avec `--validate-web-inventory`,
elle couvre l'inventaire Web complet tout en conservant la provenance attestée
et le diff réel. En bootstrap sans provenance, elle couvre l'inventaire Web
complet du candidat publié sans attribuer de SHA à l'ancien deployment. Dans
tous les cas, elle confirme le projet `web`, la
racine `apps/web`, la cible `production` et le commit candidat. DEPLOY produit
`RELEASE_READY: YES` sans FULL lorsque tous ses contrôles planifiés passent.
Cette validation ne déclenche aucun deployment.
Pour une candidate mixte Web/Mobile/E2E, le plan DEPLOY ajoute les contrôles
correspondant aux chemins affectés ; un changement Web reste nécessaire pour
qu'une publication DEPLOY soit exploitable. Les périmètres Python, workflows
GitHub ou autres surfaces non couvertes restent bloquants et doivent suivre la
procédure appropriée. Cette validation ne déclenche aucun deployment et ne
modifie pas Supabase.

## Flux normal

1. Exécuter le préflight local :

   ```powershell
   npm run vercel:deploy:preflight -w apps/web -- --mode=source
   ```

2. Effectuer la publication Git conformément à la gouvernance racine.
3. Lorsque l'intégration Git Vercel est active et qu'aucun moratoire ne
   l'interdit, laisser Vercel construire et déployer automatiquement le commit
   publié.
4. Inspecter le deployment, son état, son projet, son environnement et ses
   alias.
5. Vérifier `/api/health` et `/api/uptime` sur le domaine actif.
6. Exécuter un smoke ciblé des parcours concernés si le changement le justifie
   (authentification, action, administration ou API métier).

## Préflight du prebuilt

Le prebuilt n'est pas le chemin nominal sur le poste Windows. Après un
`vercel build --prod`, le CLI peut produire des liens symboliques dans
`.vercel/output`; l'upload distant peut alors échouer avec `ENOENT`. Le
préflight les détecte sans les matérialiser ni modifier les sources :

```powershell
npm run vercel:deploy:preflight -w apps/web -- --mode=prebuilt --plan=hobby
```

Un résultat rouge doit arrêter la publication. Utiliser l'intégration Git ou
un runner Linux pour un prebuilt ; ne pas committer `.vercel/output` et ne pas
transformer manuellement ses liens en fichiers comme procédure normale.

Le préflight compte aussi les fonctions produites. Le déploiement actuel
génère plus de 12 fonctions ; le plan Hobby ne peut donc pas accepter ce
prebuilt. Les limites officielles sont décrites par [Vercel](https://vercel.com/docs/limits)
et [les runtimes Vercel](https://vercel.com/docs/functions/runtimes). Les
choix humains sont soit de conserver le déploiement Git compatible avec le
plan actuel, soit de passer l'équipe en Pro, soit de réduire explicitement la
surface serveur dans un chantier séparé.

## Préflight applicatif et environnement

- Vérifier les validations applicatives pertinentes : typecheck, lint et tests
  ciblés.
- Vérifier la présence et la cohérence des variables critiques Clerk/Supabase
  sans afficher leurs valeurs.
- Si le changement touche le build ou les routes Vercel, exécuter d'abord
  `npm run build -w apps/web` et `npm run audit:vercel-quota` selon le périmètre.
- `vercel pull --environment=production` peut écrire `[SENSITIVE]` à la place
  des valeurs secrètes. Ce fichier est un modèle redacted, pas un
  environnement utilisable pour un prebuilt local. Ne jamais remplacer les
  secrets par des valeurs inventées ni committer ce fichier ; pour un build
  local ponctuel, injecter des valeurs de développement dans l'environnement
  du processus ou utiliser le build Vercel distant.
- Le préflight est disponible via `apps/web/scripts/vercel-deploy-preflight.mjs`
  et échoue volontairement lorsqu'un risque de packaging ou de quota est
  détecté.

## Incident et récupération

Privilégier le rollback ou la promotion d'un deployment Vercel existant et
déjà vérifié. Après l'opération, refaire l'inspection, les contrôles de santé et
le smoke ciblé.

Pour un SHA historique sans deployment réutilisable, ne matérialiser ni copie
ni environnement ad hoc. Utiliser uniquement le mécanisme canonique de
candidate Git `prepush-candidate/<sha>`, lorsque le workflow de validation le
supporte. Si aucun workflow supporté par le dépôt ne permet l'opération, faire
STOP et signaler le blocage.

Si Vercel répond `TEAM_ACCESS_REQUIRED` ou indique que l'auteur Git n'a pas
accès à l'équipe, arrêter les retries. Corriger l'accès ou l'identité de
publication conformément à la gouvernance racine ; aucun amend, réécriture
d'historique ou force-push n'est autorisé.

## Vérifications post-déploiement et preuves

Vérifier d'abord le deployment et ses alias :

```powershell
npx vercel inspect <deployment-url> --json --non-interactive
Invoke-WebRequest -Uri https://cleanmymap.fr/ -Method Head -UseBasicParsing
```

Pour un incident de persistance ou d'écriture fichier, lire uniquement une
fenêtre bornée des logs runtime, sans requête d'écriture :

```powershell
npx vercel logs --project <project-id> --environment production --since 15m --query '/api/contact' --limit 100 --json --non-interactive
npx vercel logs --project <project-id> --environment production --since 15m --query '/api/legal-content-reports' --limit 100 --json --non-interactive
npx vercel logs --project <project-id> --environment production --since 15m --query 'EROFS' --limit 100 --json --non-interactive
```

Une sortie vide signifie qu'aucune ligne correspondante n'a été observée dans
la fenêtre demandée ; elle ne prouve pas qu'une route a reçu du trafic. Le
compte rendu doit distinguer ces deux faits.
