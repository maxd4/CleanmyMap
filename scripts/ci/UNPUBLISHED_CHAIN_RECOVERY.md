# Récupération contrôlée d'une chaîne locale non publiable

## Autorisation et limites

Cette transaction est l'unique exception permettant de reconstruire une
historique Git local non publiable à cause d'intentions invalides ou manquantes.
Elle vise uniquement une chaîne linéaire strictement au-dessus de `origin/main`.
La référence distante, son historique et les objets publiés ne sont jamais
réécrits. La publication éventuelle passe ensuite par `npm run publish:main`.
Toute demande d'implémentation ou de publication constitue l'autorisation
permanente du propriétaire pour la récupération contrôlée nécessaire au lot.
Après validation d'un manifeste stable et d'un `--dry-run` qui démontre le rejeu
exact, exécuter la récupération sans demander de confirmation supplémentaire.
Consigner le manifeste et le plan `--dry-run` avec la base, le `HEAD`, les commits
sources, leur classement d'attribution et les deltas qui seront rejoués; cette
présentation n'est pas une pause d'approbation. L'autorisation ne crée ni ne
remplace la preuve d'attribution originale. Une simple investigation sans demande
d'implémentation ou de publication ne lance pas la phase mutante.

La transaction refuse les merges, les commits déjà inclus dans `origin/main`,
les intentions absentes ou ambiguës, les patches dont le contenu ou les chemins
ne sont pas démontrés, tout conflit de replay, toute évolution inexpliquée de
`HEAD`, de l'index, du worktree ou de la tête distante, ainsi que tout échec du
CAS final. Elle ne crée aucune attestation rétroactive pour un commit d'origine.

## Préparer puis lancer

Créer un manifeste JSON hors du dépôt, après `git fetch origin main`, contenant
la racine du dépôt, les deux SHA attendus et tous les commits locaux dans l'ordre
first-parent :

```json
{
  "repositoryRoot": "C:/chemin/vers/CleanmyMap-main",
  "baseSha": "<SHA origin/main>",
  "expectedHead": "<SHA de main>",
  "commits": [
    { "sha": "<SHA commit 1>" },
    { "sha": "<SHA commit 2>" }
  ]
}
```

Un `intentId` explicite peut être fourni à une entrée; sinon le mécanisme utilise
l'unique trailer valide ou recherche l'unique intention exacte par parent, tree
et patch. Une intention historique sans trailer n'est recevable que si elle
correspond exactement aux objets Git d'origine.

Valider d'abord sans déplacer de référence :

```powershell
npm run recover:unpublished-chain -- --manifest=C:/temp/recovery.json --dry-run
```

Le dry-run vérifie la provenance et rejoue les patches dans des index temporaires.
Il refuse toute divergence de tree final. Il ne crée ni backup durable, ni
intention, ni attestation, ni référence Git.

Après validation du dry-run et revue du plan, exécuter la même commande sans
`--dry-run`. Ne pas modifier le manifeste entre les deux phases.

## Sauvegarde, verrous et transaction

Le mécanisme prend le verrou partagé `publication-finalization.lock` et le
verrou exclusif de l'index réel. Il vérifie la branche `main`, `HEAD`, l'ascendance
first-parent depuis la base distante, la tête de `origin/main` par `ls-remote`,
les intentions, les attestations, les trailers et les deltas exacts.

Avant toute création d'intention ou de commit reconstruit, il écrit puis
vérifie un snapshot sous
`.git/cleanmymap-commit-attribution/unpublished-chain-recoveries/<id>/`.
La sauvegarde contient :

- une ref dédiée vers le `HEAD` original, qui conserve tous les commits de la
  chaîne et toute leur ascendance;
- les intentions et attestations historiques concernées;
- les patches binaires `--full-index` des intentions et des deltas réellement
  portés par les commits;
- l'index brut, les patches indexés et worktree, et les octets/modes/liens des
  chemins staged, modifiés, supprimés ou non suivis;
- un manifeste de hashes vérifié avant et après copie.

Le répertoire se trouve sous le git-common-dir, hors de la rétention des
artefacts locaux. Les fichiers sources et le dépôt ne sont jamais restaurés ou
réécrits pendant la transaction.

Pour chaque commit, l'outil prépare une nouvelle intention sur le parent
reconstruit, crée le commit avec un unique trailer valide, puis produit et
vérifie l'attestation avec les APIs canoniques du registre. Il conserve les noms,
adresses et dates d'auteur des commits sources, mais crée de nouveaux SHA et
dates committer.

Une intention portée par un ancêtre plus ancien n'est recevable que si cet
ancêtre est dans l'ascendance réelle et si le patch intention/tree ou son delta
scopé est vérifiable. Lorsque le tree de l'intention est celui du commit mais
que son patch ancien englobe des changements déjà présents dans le parent réel,
les chemins du delta réel doivent être exactement ceux déclarés par l'intention;
seul ce delta réel est rejoué. Les deux patches sont sauvegardés. Les attestations
legacy divergentes restent archivées et sont classées comme invalides.

Avant le déplacement de `main`, le processus compare le tree final au tree du
`HEAD` source, re-vérifie l'index byte par byte, les chemins locaux modifiés et
leurs empreintes, le statut Git, `HEAD`, la branche et `origin/main`. Le dernier
changement de référence est un `git update-ref refs/heads/main <nouveau>
<ancien>` conditionnel. Une interruption avant le CAS laisse `main` intact et
préserve la sauvegarde et le plan de récupération.

Si une observation révèle une avancée concurrente ou si un échec transitoire
empêche une étape, actualiser les refs, réinventorier l'index et le worktree,
reconstruire le manifeste depuis le dernier état réconcilié et relancer un
`--dry-run`. Ne pas répéter un conflit déterministe sans changement d'entrée;
un premier échec transitoire seul ne justifie pas une clôture partielle. Ne jamais
appliquer cette transaction à un commit déjà contenu dans `origin/main`.

## Validation et publication

Les tests autonomes sont dans
`scripts/ci/recover-unpublished-chain.test.mjs`. Ils couvrent trailers valides,
invalides et absents, parents divergents, descendants conformes, intention sur
un ancêtre, attestations legacy, conservation de l'index/worktree, verrou
concurrent, interruption et modification worktree de même statut Git.

Après récupération, vérifier le backup avec
`verifyUnpublishedChainRecoveryBackup`, puis vérifier toute la plage d'attribution
avec `verifyPublishedCommitAttributions`. Rejouer les validations produit
uniquement si les arbres ou entrées de preuve ont changé; réutiliser seulement
les preuves dont les sources, patches, configuration et SHA restent compatibles.
La publication se fait ensuite exclusivement avec `npm run publish:main` et
doit être un fast-forward confirmé par le SHA distant.
