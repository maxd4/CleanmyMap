# Environnement local et diagnostics host

## Objet

Ce document porte les contraintes de diagnostic propres au poste local.
Il complète la gouvernance racine sans modifier le workflow
`MAIN-ONLY / MULTI-WRITER COORDONNÉ`.

Les règles spécifiques aux hooks, candidats Git et validations restent dans le
périmètre de gouvernance des scripts et dans
`documentation/development/TESTING.md`.

## Copies et temporaires

La racine du dépôt est l’unique emplacement canonique du projet.

Ne pas créer ni conserver hors de cette racine :

- clone Git ou worktree ;
- copie persistante du dépôt ;
- backup ou staging durable du projet ;
- snapshot destiné à devenir une seconde source de travail.

Cette règle couvre aussi `%TEMP%`, `%TMP%`, `%LOCALAPPDATA%`, le dossier parent
`business` et les dossiers frères. `work/` est interdit à la racine du dépôt,
y compris pour les fichiers temporaires. `artifacts/` est la destination par
défaut des rapports, audits, preuves, exports, ZIP et candidates de validation.
Les seules exceptions sont les sorties natives d'outils, caches techniques,
fichiers de production ou documents durables lorsqu'un contrat existant impose
leur destination ; toute nouvelle exception doit être documentée et
vérifiable. Aucun dossier racine ad hoc n'est créé. Les preuves durables
relèvent de `documentation/`.

Une candidate de validation dynamique doit rester sous
`artifacts/validation/prepush-candidate/<sha>/`. Une contrainte technique
imposée par un outil ne vaut pas autorisation générale de dupliquer le projet.
Avant la clôture, vérifier qu'aucune copie externe n'a été créée par le lot.

## Inventaire et rétention des artefacts

`npm run artifacts:inventory` fait un inventaire récursif des métadonnées
seulement. Il ne suit pas les liens et ne lit pas les contenus. `npm run
artifacts:clean` affiche son plan sans mutation ; l'option explicite
`npm run artifacts:clean -- --apply` n'agit que sur les candidates temporaires
dont le marqueur complet (famille, clé, dépôt, chemin et owner local), l'absence
des PID parent/enfants, les références, l'état Git et l'empreinte (liens et
cibles compris) sont revérifiés sous le verrou commun. Les liens contenus dans
une racine temporaire marquée sont retirés comme entrées sans suivre ni supprimer
leurs cibles ; les runs sans marqueur restent inconnus. Les répertoires Next historiques sont éligibles uniquement avec
un `tsconfig` généré ou une structure `.next/dev` allowlistée et après
revalidation immédiate qu'aucun serveur Playwright/Next n'est actif. Les
backups, exports, preuves référencées, chemins suivis, liens/jonctions, runs
ouverts, marqueurs ambigus et catégories inconnues restent préservés. Un échec
de Git ou d'inspection processus bloque les suppressions.

La politique expire les rapports bruts navigateur et logs ordinaires après 7
jours et les diagnostics compacts après 30 jours. Le résolveur inspecte les
manifests JSON et les sources de preuve canoniques déclarées, normalise les
séparateurs Windows et protège les artefacts référencés. Les reporters
Playwright, la fermeture du serveur isolé, le producteur de logs bornés
(indépendamment de Next) et le cleaner déclenchent cette même rétention. Les
quality-audits restent gérés par leur owner existant. Les archives de couverture
et de duplication publiées gardent les trois SHA récents par famille, toute
preuve référencée et le SHA courant ; une archive plus ancienne n'est supprimable
qu'après 30 jours et avec son manifeste reconnu. Les sorties temporaires
candidates/build sont supprimées en fin d'exécution ; un résidu n'est récupéré
qu'après preuve d'une identité complète et de l'absence du propriétaire.
L'inventaire présente des catégories exclusives : preuves protégées, runs
actifs, résidus inconnus conservés, sorties régénérables supprimables et autres
preuves conservées. Les octets uniques sont attribués une seule fois ; un
balayage de références ambigu bloque les suppressions. Le volume cible est ≤3
Gio hors preuves protégées et runs actifs. Avant Playwright, FULL/DEPLOY,
coverage et audit qualité, le runner exécute ce cleaner puis observe à nouveau
le budget. Plus de 10 Gio d'artefacts inactifs ou moins de 15 Gio libres bloque
le lancement ; plus de 3 Gio inactifs avertit sans supprimer de preuve. Chaque
matérialisation dynamique est limitée à 10 Gio et surveillée toutes les
5 secondes ; sous 3 Gio libres, le processus enfant reçoit SIGTERM et son arbre
est arrêté. Les rapports Playwright/logs ciblés expirent après 7 jours et les
diagnostics compacts après 30 jours. L'owner qualité conserve ses 3 SHA récents,
la preuve complète la plus récente et les preuves actives. Les références trop
volumineuses ou ambiguës, backups, exports, preuves liées, owners inconnus et
travaux concurrents restent protégés ; aucune campagne lourde n'est relancée si
le nettoyage ne ramène pas le volume sous le seuil bloquant. Chaque run
Playwright redirige ses résultats et rapport HTML vers son dossier éphémère
dédié. Le moniteur couvre la racine temporaire entière, builds Next.js compris,
et l'arrête à 10 Gio ou sous 3 Gio libres. Une découverte Playwright avec
--list ne nettoie pas et ne matérialise pas de candidate. Le budget global est
vérifié après l'acquisition du verrou de campagne et avant la matérialisation.
Les producteurs de logs sont plafonnés à 32 Mio par
fichier (les appels existants allouent au plus 8 Mio).

## Verrous Git

`.git/index.lock` ne doit jamais être supprimé par réflexe.

Une suppression ciblée n’est permise qu’après vérification qu’aucune opération
Git mutatrice pertinente n’est encore active et qu’aucun état
`MERGE`, `REBASE`, `CHERRY_PICK` ou `REVERT` n’est en cours. Vérifier aussi
que le fichier est nul en octets et inchangé depuis au moins 30 secondes.

Si le lock réapparaît après une suppression justifiée, arrêter le lot avec un
diagnostic `HOST_ENVIRONMENT` plutôt que répéter les suppressions.

Ne jamais tuer globalement `git.exe`, `fsmonitor` ou d’autres processus Git.
Identifier le processus et le dépôt réellement concernés.

## Diagnostics volumineux

Les captures ProcMon, ETW ou équivalentes doivent être :

- filtrées avant capture lorsque possible ;
- bornées dans le temps ;
- limitées au processus, chemin ou événement utile ;
- traitées par requête ou export ciblé plutôt que chargées intégralement.

Obtenir une autorisation explicite avant une capture susceptible de dépasser
1 Go ou avant le chargement intégral d’un fichier de diagnostic d’au moins
500 Mo. Ne jamais charger ou parcourir intégralement une capture volumineuse
en Python sans cette autorisation ; préférer une requête native, une fenêtre
courte ou un export filtré.

Arrêter plutôt que provoquer volontairement une consommation RAM ou disque non
bornée.

## Processus et charge machine

Ne pas lancer plusieurs commandes lourdes concurrentes sans besoin démontré.

Exécuter séquentiellement les suites lourdes de tests, builds, E2E ou analyses
lorsqu’elles peuvent se concurrencer pour les mêmes ressources.

Après validation, arrêter les serveurs, watchers, workers ou processus lancés
par le lot.

Éviter l’exploration non ciblée des répertoires générés ou volumineux tels que
`node_modules/`, `.next/`, `.vercel/`, `artifacts/` et `backups/`.

## Runtime conteneurisé local

Docker, WSL et les runtimes de conteneurs ne font pas partie de
l’environnement local supporté lorsqu’un contrat spécialisé du dépôt l’indique.

Ne pas installer, démarrer ou arrêter un runtime conteneurisé uniquement pour
contourner cette contrainte. Une CI hébergée et éphémère explicitement prévue
peut utiliser son propre runtime.

Classifier une dépendance locale impossible à satisfaire sous
`HOST_ENVIRONMENT` ou le diagnostic spécialisé prévu par la documentation du
domaine.

## Outils utilisateur

Un workaround propre à Codex Desktop, à une configuration utilisateur locale
ou à un outil externe ne constitue pas un contrat du dépôt. Ne pas transposer
automatiquement dans la gouvernance du dépôt, les scripts ou la documentation
canonique une configuration locale telle que `config.toml`, un mode Git Review
ou un réglage de poste.

## Diagnostic réseau et CLI externes (Vercel)

Avant de classer un échec CLI (`TypeError: fetch failed`, timeout) en
`HOST_ENVIRONMENT`, exécuter un diagnostic borné dans l'ordre suivant :

1. Vérifier l'exécutable et l'environnement : `Get-Command vercel, node`,
   `node -v`, variables `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`/`NODE_EXTRA_CA_CERTS`
   (noms uniquement, jamais les valeurs sensibles).
2. Tester la résolution DNS et HTTPS IPv4/IPv6 :
   - `Resolve-DnsName api.vercel.com` (`api.vercel.com` répond en IPv4 `A`, sans `AAAA`)
   - `curl.exe -4 -sSI --max-time 8 https://api.vercel.com/v2/user`
3. Tester `fetch` Node.js en affichant `err.cause` (`ETIMEDOUT`, `ENETUNREACH`,
   certificat, proxy).
4. Tester le CLI en lecture seule avec `--debug` :
   `vercel whoami --debug` puis `vercel ls --scope maxdperso --debug`.

Ne jamais désactiver TLS (`NODE_TLS_REJECT_UNAUTHORIZED=0`), contourner une
restriction de sécurité ou modifier globalement le poste. Noter que
`vercel.ps1` (`Vercel CLI 59.16.0`, Node `24.x`) active `nonInteractive=true`
sous agent (`antigravity`, `codex`) et émet ses logs `--debug` sur `stderr`
(pouvant déclencher `NativeCommandError` sous PowerShell si
`$ErrorActionPreference = 'Stop'`). Distinguer : indisponibilité réseau
transitoire, authentification (`maxd4` / `maxdperso`), liaison `.vercel/project.json`,
échec de build et échec de déploiement.

## Quotas v2 des artefacts

Les quotas additionnels par famille sont obligatoires pour les nouvelles
sorties, preuves protégées comprises : validation 1 024 Mio, CI 768 Mio,
Playwright 512 Mio, quality-audits 512 Mio, coverage-publication 768 Mio,
duplication-publication 256 Mio, reports 768 Mio, logs 512 Mio, backups 1 024
Mio et exports 1 024 Mio. La rétention respecte l'owner spécialisé, les
références, les chemins suivis et les preuves; le quota n'autorise jamais leur
effacement. Les anciennes racines restent visibles comme non classées et ne
doivent pas recevoir de nouvelles sorties avant migration avec leurs
consommateurs. `artifacts:inventory -- --summary` mesure les volumes logiques et uniques,
affiche les quotas par famille et les racines historiques non classées. Un
writer canonique réserve sa capacité via `reserveArtifactFamily` sous le
verrou lifecycle partagé et refuse l'écriture si la mesure ou la place est
ambiguë. Les réservations comptent comme des slots de runs; deux writers ne
peuvent pas réserver le même run. La validation distingue son plafond inactif
de 1 Gio du budget d'un run temporaire actif de 10 Gio. Les chemins de sortie
sont vérifiés à travers chaque parent existant et refusés en présence d'un
lien symbolique ou d'une jonction. La lecture d'inventaire des réservations ne
modifie jamais les fichiers; les réservations mortes ne sont récupérées que
sous le verrou d'admission. Une limite de rétention atteinte n'autorise une
rotation que si l'owner canonique prouve qu'un run est supprimable; sinon la
génération est refusée. Les limites globales restent 3 Gio cible inactive,
blocage à 10 Gio, 15 Gio libres avant campagne lourde, 10 Gio par run et arrêt
sous 3 Gio libres.
Le rapport assemblé utilise `artifacts/reports/product/current/` avec une
réservation locale de 16 Mio avant écriture.
