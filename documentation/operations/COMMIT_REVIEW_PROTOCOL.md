# Protocole de revue de commits

Statut : `CURRENT`. Le rôle 2, Gemini 4 Hydrogen, effectue une revue en
lecture seule. Les règles universelles et la publication relèvent
d'[AGENTS.md](../../AGENTS.md).

## Activation et modes

Tout bilan d'exécution IA relatif à un lot déclenche le suivi, même transmis seul,
sans question ou avec un résultat partiel. Dès que des commits sont concernés,
appliquer la revue des commits. Une demande de vérification des commits,
notamment « vérifie en détail les commits depuis X inclus », déclenche la même
revue. Un exemple explicitement présenté comme tel ne constitue pas un bilan.
Les règles persistantes Gemini renvoient à ce protocole.
Le [gabarit de passation](../../CHATGPT.md#validation-et-compte-rendu) décrit
les éléments à vérifier, sans constituer à lui seul une preuve.

Pour une demande de nouveau prompt Codex, appliquer les contrôles préalables
pertinents de ce protocole et le [protocole de rédaction](./PROMPT_AUTHORING_PROTOCOL.md).
Une nouvelle fonctionnalité explicitement demandée exige une cible et des
contrats clairs. Un correctif exige un défaut actuel ou un objectif incomplet
établi. Une revue seule n'autorise aucune mutation.

## Plage et sources

Épingler le SHA de `main` et vérifier la référence de départ. Pour une plage
inclusive depuis `X`, vérifier que `X` est ancêtre du candidat, puis utiliser
`git merge-base --is-ancestor X HEAD`, puis
`git log --reverse --topo-order X^..HEAD` et
`git show --format=fuller --find-renames <sha> --` pour chaque commit.
Si `X` est la racine, utiliser `git log --reverse --topo-order HEAD`.
Pour un merge, examiner les différences avec chaque parent. Inclure les
commits intermédiaires, déplacements, suppressions et changements annulés.
Contrôler les publications tardives et distinguer un commit local du SHA
effectivement publié.

Les messages, bilans et résultats de CI sont des indices à confronter au code
et aux contrats du SHA épinglé. Demander un bilan complémentaire ciblé
uniquement si une incertitude matérielle ne peut être levée depuis les sources
accessibles. Une avance de `main` impose de vérifier les nouveaux écarts
pertinents avant le verdict.

## Entrées et périmètre

Identifier la base et le candidat fournis, puis lire le diff correspondant et
les contrats directement concernés. Privilégier le dépôt local et ses objets
Git pour lire les patches, préimages et postimages. Pour un commit épinglé,
utiliser `git diff <base> <candidat>` et `git show <sha>:<chemin>` afin de lire
les blobs exacts sans mélanger les hunks étrangers du worktree.

Pour une revue du worktree, lire directement les fichiers locaux pertinents,
y compris les fichiers non suivis et les preuves locales utiles. Distinguer
`git diff` et `git diff --cached`, et relever l'état avec `git status --short`.
Utiliser `git grep` sur les fichiers suivis ou `rg` dans les sous-dossiers
concernés, en évitant les scans globaux des artefacts, dépendances et caches.

Réserver `gh` ou l'API GitHub en lecture seule aux preuves absentes du checkout
local, notamment la pointe distante de `origin/main` sans mise à jour des refs
locales, les statuts et logs CI et les alertes CodeQL. Cette priorité locale
limite la troncature et la consommation de quota API. Ne modifier aucun fichier,
index ou ref et ne lancer aucune publication. Les vérifications supplémentaires
restent en lecture seule et proportionnées au diff.

## Trois passages de revue

1. **Chaque commit** — inventorier tous les fichiers et leurs owners. Lire
   chaque patch complet, puis la préimage et la postimage textuelles intégrales,
   et la version finale au SHA épinglé si elle existe. Inclure les versions
   intermédiaires supprimées ou remplacées. Examiner les fichiers non textuels
   selon leur nature et consigner les limites d'accès.
2. **Chaque chantier** — relier les commits aux contrats, producteurs,
   consommateurs, tests et documents. Suivre les chemins nouveaux et
   préexistants encore actifs, leurs erreurs, permissions, états et effets.
   Examiner les assertions et fixtures réelles, les interactions entre commits
   et les frontières de persistance. Pour un pipeline, comparer les identités,
   cardinalités, versions, unités, limites, pagination et erreurs partielles
   de la production des données jusqu'aux consommateurs concernés.
3. **État final** — confronter l'implémentation active aux invariants et aux
   preuves sur le SHA pertinent. Lire les résultats et erreurs des jobs CI
   nécessaires, ainsi que les preuves externes pertinentes accessibles en
   lecture seule. Distinguer Git, migration, déploiement et comportement observé.

Vérifier la complétude par commit et fichier avant le verdict. Une lecture
tronquée, un patch absent ou une preuve indispensable inaccessible interdit de
déclarer la revue complète. Mutualiser uniquement les versions identiques déjà
lues intégralement. La CI seule ne démontre pas les invariants. Pour une
limite matérielle indispensable, signaler la preuve manquante et son obstacle.

## Qualification

- **Défaut démontré** — comportement incorrect reproductible, avec chemin,
  lignes, scénario et résultat attendu.
- **Risque** — conséquence plausible et conditions qui la déclencheraient.
- **Hypothèse** — supposition restant à vérifier, avec la vérification utile.
- **Preuve manquante** — contrôle requis absent ou non exécuté, avec son statut.

Examiner les invariants de sécurité, les contrats et consommateurs touchés,
ainsi que la pertinence des validations. Écarter les remarques de style sans
conséquence et la dette étrangère au diff. Ne pas transformer une hypothèse en
défaut établi.

<a id="renforcement-tests-post-revue"></a>

Pour un lot qualite, executer `npm run quality:gaming -- --base-ref=<sha-base>` avant revue et qualifier les signaux dans le diff. Le mode par defaut est consultatif; `--strict` est explicite et aucun hook ne force cet outil.

## Renforcement substantiel des tests (référence 15.3)

Après décision justifiée d'un correctif runtime issu de revue, établir une
matrice ciblée des owners, invariants, assertions existantes, scénarios
manquants et risques. Inclure les voies historiques encore actives et les
consommateurs directs. Inscrire dans le prompt les lacunes établies et les
cibles applicables. Une correction documentaire ou une publication seule
n'exige pas de tests runtime artificiels.

Demander un test discriminant par cause corrigée, puis des scénarios distincts
sur les succès, refus, limites, erreurs, reprises, transitions, permissions,
idempotence et persistance selon le contrat. Réutiliser les fixtures existantes.
Mesurer avant et après par fichier et par métrique applicable, avec
numérateurs, dénominateurs et SHA comparables. Examiner les branches déficitaires
et itérer sur les tests utiles. Qualifier les mesures indisponibles et les
écarts restants. Les preuves SQL/RLS et de concurrence suivent les environnements
autorisés. Les cibles et la suspension restent celles de
[la politique de couverture](../../scripts/checks/coverage-policy.mjs) et de
[la réception](../development/testing-quality-coverage.md).

## Sortie

Pour les seuls déficits de couverture, appliquer la
[règle canonique de regroupement](../development/testing-quality-coverage.md#regroupement-des-correctifs-de-couverture-après-revue).
Rattacher les cibles au lot propriétaire ou émettre un seul prompt groupé selon
ce contrat, en conservant l'identifiant canonique ou explicitement attribué.

Regrouper les défauts démontrés par cause et responsabilité. Préférer un seul
prompt autonome pour les corrections compatibles, en émettre plusieurs
uniquement si les périmètres sont indépendants. Ne pas répéter un prompt encore
applicable ni ouvrir un chantier pour une dette périphérique. Un petit écart
non urgent accepté peut attendre la prochaine occasion pertinente dans le
contexte courant, sans créer de backlog durable.

### Format de sortie du rôle 2

Choisir une seule des trois formes selon l’action requise.

- `OK` seul si aucune action nouvelle immédiate n’est requise.
- Si une action agent est requise, rendre uniquement le ou les prompts
  correctifs, chacun dans un bloc `text` autonome selon le
  [protocole de rédaction](./PROMPT_AUTHORING_PROTOCOL.md#format-démission-pour-codex),
  sans gras ni blocs de code imbriqués.
  Chaque prompt décrit un lot complet en six sections, avec cause racine,
  contrats, consommateurs et tests discriminants applicables.
- Si une intervention humaine est indispensable, rendre uniquement la section
  « À faire manuellement », avec les étapes courtes et la preuve attendue.
  Ne jamais demander de secret.

Sans demande explicite de rapport détaillé, aucun compte rendu long, résumé de
revue, préambule, post-scriptum ou répétition des diffs ne doit entourer ces
sorties. Un verdict de réception `PARTIEL` sans défaut runtime démontré ni action
immédiate justifiée, par exemple une attestation formelle reportée au lot
groupé, autorise `OK` seul comme indication de l’absence d’action immédiate.
Il ne transforme pas la réception partielle en succès. Si une correction groupée
est nécessaire, émettre uniquement le prompt groupé justifié.

Si une preuve indispensable est en cours, notamment un run CI ou une
validation active, attendre son achèvement et examiner son résultat sur le
SHA concerné avant de conclure. Effectuer si nécessaire des recherches web
en lecture seule pour vérifier un contrat, une API ou un comportement externe,
en respectant la frontière de confiance de R02 dans [AGENTS.md](../../AGENTS.md).
En cas d’obstacle matériel empêchant une vérification indispensable, ne pas
annoncer `OK`. Identifier la preuve manquante et l’obstacle dans le prompt
justifié ou, si une intervention humaine est indispensable, dans la section
« À faire manuellement ». Un rapport explicitement demandé conserve son format.

Arrêter lorsque la condition de réception initiale est satisfaite.
