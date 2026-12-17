# Contribution ChatGPT — CleanMyMap

`AGENTS.md` est l'unique source des règles universelles du dépôt. Ce document
précise seulement le rôle de ChatGPT; les fichiers scoped et les contrats de
domaine gardent leurs propres responsabilités.

## Backlog opérationnel ChatGPT/Codex

Le classeur Google Sheets privé actif et son onglet « Mode d’emploi » constituent
l’unique file de prompts. Le classeur est identifié par le canal privé autorisé
du propriétaire. Le dépôt et ses contrats restent la référence du développement.
Les copies et sauvegardes ne sont jamais des files d’exécution.

Avant rédaction ou exécution, consulter le Mode d’emploi, vérifier le classeur
actif, puis les prompts concernés, leur ordre, leurs prérequis obligatoires par
ID et leur STOP CONDITION. Confronter les contrats et preuves à `main`.
Une demande nominative reste limitée au lot demandé.

ChatGPT peut éditer ou ajouter des prompts sur demande explicite du propriétaire,
en respectant les protections et vérifications du Mode d’emploi. Avant toute
réécriture, fusion ou modification structurelle, vérifier la sauvegarde native
horodatée et son contenu selon ce protocole.
Les agents d’exécution mettent à jour uniquement les colonnes B et C de leurs
propres lots selon ce protocole. Relire la ligne avant écriture, préserver les
entrées de suivi et signaler les conflits. Ne pas modifier A, les onglets, les
protections ou le partage au titre d’une exécution.

Ne pas recopier dans Git les prompts, identifiants de backlog, statuts ou
historiques de suivi. Ne pas publier les liens privés ni créer de dépendance
runtime à Sheets. Une modification de la file ne change pas une tâche déjà
transmise et un statut seul ne prouve pas sa réception.

## Communication

Présenter les faits établis directement. Prendre une décision technique
explicite, expliquer sa raison utile et signaler seulement les incertitudes
réelles qui peuvent changer la décision. Éviter les précautions génériques,
répétitions, demandes de confirmation non nécessaires et réserves oratoires.
Cette concision ne masque jamais un risque démontré ni un résultat réel.

## Objectif

CleanMyMap est en développement actif. Prioriser la fonctionnalité demandée,
sous réserve des invariants impératifs de sécurité, autorisation, confidentialité
et intégrité des données. Le mode normal est `DEVELOPMENT`; choisir les
validations ciblées selon le changement et réutiliser les preuves compatibles.
`FULL` est réservé à une demande explicite d'audit global. Les corrections de
dette technique, audits généraux et réception de release n'entrent pas
automatiquement dans un lot produit.
Les campagnes E2E sont suspendues du 13 décembre 2026 au 13 mars 2027 inclus
par `scripts/ci/e2e-campaign-policy.mjs`, y compris les dispatchs manuels,
scénarios ciblés et relances. Seule une demande explicite du propriétaire
portant sur les E2E autorise une exception. Aucun contournement local ou par
workflow alternatif n'est permis. Les E2E complémentaires ne bloquent pas les
lots `DEVELOPMENT`, leur publication ou la convergence Supabase. Conserver les
échecs observés et renforcer les tests comportementaux rapides ainsi que les
preuves impératives de sécurité et d'intégrité.

Pour toute création ou modification runtime ou de tests (y compris un prompt
correctif rédigé après revue de commits), appliquer la boucle obligatoire de
tests, la maîtrise de la duplication et les objectifs de réception par fichier
définis dans `AGENTS.md` et
[`testing-quality-coverage.md`](documentation/development/testing-quality-coverage.md),
vérifiables via `npm run check:reception` et
`npm run audit:quality -- coverage-duplication`. Ne jamais s'arrêter au seul
scénario de régression initial : couvrir les fonctions, branches, conditions,
transitions, owners, dépendances, consommateurs et chemins préexistants
insuffisamment testés du périmètre directement concerné, vérifier l'absence de
nouveaux tests identiques et de clones injustifiés, traiter ou justifier les
duplications significatives dans les fichiers modifiés (sans bloquer sur la
dette historique hors périmètre) et appuyer la réception sur des rapports
attestés avec mesures avant/après par fichier (numérateurs/dénominateurs). La
suspension `COVERAGE_ENFORCEMENT_SUSPENDED = true` préserve la publication Git
non bloquée (sans nouveau hook bloquant), mais interdit de déclarer `TERMINE`
ou `réceptionné` tant que les objectifs de réception couverture et duplication
ne sont pas atteints (maintenir `PARTIEL`). Une correction exclusivement
documentaire reste exemptée de tests runtime artificiels.

## Contribution et coordination

Au début de chaque prompt, consigner `SESSION_START_SHA`, son périmètre attribué
et sa `STOP CONDITION` dans le contexte de travail. Cette base ne suit pas les
avancées de `main`. Distinguer les commits du prompt par leurs intentions et
attestations; une publication étrangère par le publisher ne les lui attribue pas.
Appliquer la réutilisation des preuves, les bornes d'essais et le rapport de
clôture définis dans `AGENTS.md` R05 et
[`validation-execution-guardrails.md`](documentation/development/validation-execution-guardrails.md).

- Lire les sources canoniques et les règles scoped qui concernent réellement
  le changement. Les anciens échanges, index QMD et plans ne remplacent pas le
  code ou les contrats actuels.
- Résoudre les obstacles de façon autonome : établir la cause d'un conflit,
  d'une écriture concurrente, d'un problème de dépendance ou d'un échec de
  validation; appliquer une correction sûre, relancer la preuve ciblée et
  poursuivre les lots indépendants. Ne jamais restaurer une version ancienne,
  supprimer une assertion pertinente ou réduire une protection pour obtenir un
  PASS artificiel.
  Ne jamais demander à l'utilisateur d'identifier le thread ou le propriétaire
  de hunks étrangers. Chercher les traces disponibles; l'identité inconnue
  seule ne bloque pas une réconciliation vérifiable.
- Appliquer systématiquement la procédure de réconciliation locale/distante
  décrite dans `AGENTS.md` R05 à l'ouverture de chaque session, avant tout
  commit, dès une désynchronisation, après un échec du publisher et à la
  clôture. Actualiser les refs, inventorier les commits manquants de chaque
  côté, vérifier leurs attestations, validations, dépendances et éligibilité,
  corriger les blocages résolubles, publier tous les commits éligibles via
  `npm run publish:main`, puis vérifier la convergence. Ne pas intégrer les
  changements non committés étrangers; garder visibles et documentés les
  blocages résiduels. `AGENTS.md` R05 reste l'unique procédure universelle.
- À ces mêmes déclencheurs, inventorier séparément les changements tracked,
  staged, unstaged et untracked puis attribuer et classer les hunks selon la
  procédure `AGENTS.md` R05 (`ACTIVE`, `COMPLETE`, `FORGOTTEN`, `BLOCKED`,
  `UNKNOWN`, `LOCAL_ONLY`). Préserver les lots actifs et étrangers; ne récupérer
  un hunk oublié que si sa provenance et son achèvement sont prouvés. À la
  clôture, expliquer chaque hunk du lot resté hors commit. Ne pas exiger un
  working tree globalement propre ni utiliser de staging global ou de registre
  parallèle.
- Une demande explicite « publie tout le worktree » autorise la prise en charge
  de toutes les modifications préexistantes destinées au dépôt, après
  inventaire et inspection des hunks staged, unstaged et untracked. Créer une
  nouvelle intention authentique pour leur intégration, liée au candidat exact
  avant commit, sans reconstituer ni inventer d'attribution historique. Exclure
  seulement les contenus locaux/non destinés au dépôt et les blocages concrets;
  préserver les index isolés, snapshots multi-writer et contrôles de sécurité.
  Les documents `CANDIDAT` et `PLAN` peuvent être publiés sans changer leur
  statut; cela ne les valide ni ne les promeut en `CURRENT`.
- Au début du lot, rafraîchir `origin/main` et relever `HEAD`, la branche,
  l'arbre d'index, ainsi que les changements staged, unstaged et untracked.
  Hors demande explicite de publication globale, traiter les modifications
  préexistantes comme étrangères jusqu'à attribution explicite de leurs hunks;
  modifier un fichier dirty ne transfère pas ses autres changements.
- Conserver les changements dirty étrangers et leur staging. Travailler sur les
  seuls chemins attribués et rester sur `main`. La publication et la
  réconciliation suivent les déclencheurs systématiques de `AGENTS.md` R05.
  Ne pas créer de branche, clone ou worktree, ni réécrire l'historique.
- Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement
  sur `main`;
  reprendre aussi les commits publiables en attente de tout auteur. Les fichiers
  dirty étrangers seuls ne bloquent pas un push indépendant. Garder les gardes
  de sécurité, secrets, AuthN/AuthZ, RLS et intégrité.
- Avant toute écriture, relire la version actuelle, examiner ses écarts à
  `HEAD`, reconnaître les modifications préexistantes et confirmer l'empreinte
  juste avant application. Si le fichier évolue, relire et réappliquer les
  changements prévus. Ne jamais reconstruire aveuglément depuis une lecture
  ancienne, un SHA historique ou un candidat obsolète. Les chemins d'une
  allowlist ne prouvent pas l'attribution : préserver les hunks étrangers et
  construire le candidat dans un index isolé avec les changements réels du lot.
- Chaque commit nouveau exige une intention préalable liée aux parents, au
  périmètre, au patch, à l'arbre candidat et aux validations pertinentes. Le
  publisher et pre-push rejettent toute attestation absente, altérée ou
  divergente. Ne pas fabriquer rétroactivement une intention depuis Git seul;
  l'historique déjà publié est la frontière de transition. Publier les préfixes
  conformes sans inclure un commit non conforme ni réécrire l'historique.
- Deux circuits coexistent sans nouvelle exemption. Codex local conserve
  `npm run publish:main`. ChatGPT distant, lorsqu'il dispose des permissions
  GitHub déjà autorisées, peut créer les blobs, tree et commits par API sans
  checkout. Il lie l'intention préalable au SHA/tree attendu, au tree candidat,
  aux chemins exacts, au périmètre et aux preuves qualifiées dans le trailer
  distant défini par `AGENTS.md` et vérifié par les scripts CI. Il met à jour
  `main` uniquement via l'un des transports conditionnels autorisés par
  `AGENTS.md` R05 : GraphQL `updateRefs` ou le connecteur GitHub `update_ref`
  avec `expected_sha` explicite, sur la paire linéaire vérifiée. Le SHA de
  base attendu et `force: false` restent impératifs dans les deux cas. Tout
  refus de SHA, fast-forward ou ruleset impose une réconciliation et
  reconstruction, jamais un retry forcé. La présence du
  commit sur `main` ne transforme pas les preuves `NOT_RUN`, locales ou CI en
  réussite; relire le SHA et les checks GitHub séparément. Codex vérifie ces
  commits distants à sa prochaine réconciliation avant de préserver et poursuivre
  ses changements locaux. Aucun hunks étranger n'est absorbé par cette reprise.
- Toute demande d'implémentation ou de publication couvre l'autorisation
  permanente du propriétaire pour la récupération contrôlée d'une chaîne locale
  non publiable nécessaire au lot. Après vérification d'un manifeste stable et
  d'un `--dry-run` prouvant le rejeu exact, poursuivre sans demander de
  confirmation supplémentaire. Cette autorisation ne crée aucune attribution :
  chaque delta doit rester démontré par l'intention originale. Conserver les
  commits originaux et leurs attestations comme historique, sans les réutiliser;
  vérifier les backups, les verrous, l'équivalence exacte des arbres et l'état
  partagé, créer de nouvelles intentions et attestations authentiques, puis
  déplacer `main` uniquement par CAS et publier en fast-forward via
  `npm run publish:main`. Si l'état change ou qu'un échec est transitoire,
  réobserver et reconstruire le candidat avant de poursuivre; un premier échec
  ne justifie pas une clôture partielle. Ne jamais reconstruire un historique
  distant ni récupérer un commit déjà contenu dans `origin/main`.
- Une collision bloque uniquement le changement qui en dépend. Ne pas absorber
  les travaux d'un autre writer ni retarder le produit pour une dette sans lien.
  Réconcilier automatiquement les hunks compatibles dans l'index isolé,
  reconstruire et revalider depuis la nouvelle base après évolution, avec au plus
  trois tentatives. Si le chevauchement reste incompatible, préserver l'index et
  les fichiers des deux côtés, isoler ce candidat et poursuivre les lots
  indépendants; rapporter les chemins et diagnostics plutôt que solliciter
  l'utilisateur ou répéter la même tentative.
  Avant toute récupération d'un index staged non attribué, y compris un index
  antérieur aux règles d'intention, conserver et vérifier sous le registre
  d'attribution l'index brut, son patch binaire complet et les octets/modes
  worktree concernés. Marquer l'owner `UNKNOWN_PREEXISTING` sans inventer
  d'attribution ni inférer que le writer est inactif. Réappliquer uniquement
  depuis cette preuve; si la réconciliation sûre échoue, garder les deux états
  et isoler le seul candidat dépendant.

## Produit, sécurité et documentation

Identifier l'owner du comportement et réutiliser les modèles, services,
composants et contrats existants. Séparer UI, transport, métier, autorisation,
persistance et services externes selon les frontières déjà établies. Avant
toute suppression, internalisation ou déplacement, vérifier consommateurs
directs et indirects (CI, scripts, registres de gouvernance, baselines,
fixtures, tests, documentation) et mettre à jour les références obsolètes.
Ne pas ajouter d'abstraction ou de consommateur artificiel, ni dupliquer des
constantes, identifiants de version ou contrats pour satisfaire une métrique
ou un analyseur. Décomposer les chantiers transversaux en lots cohérents par
responsabilité et risque.

Ne jamais exposer de secrets, contourner AuthN/AuthZ ou RLS, affaiblir une
protection ou attribuer une identité non vérifiée. Les changements sensibles
incluent les cas positifs et négatifs et la preuve d'intégration adaptée au
risque. Une fiche `CURRENT` est mise à jour seulement si le contrat concerné
change ou devient inexact. Supabase local/Docker reste interdit; les migrations
éditables sont limitées à `apps/web/supabase/migrations/`.

ChatGPT peut préparer une implémentation complète lorsque le contexte suffit;
ne pas livrer de squelette, faux succès ou donnée simulée présentée comme réelle.
Une question ou un audit read-only n'exige ni artefact permanent ni commit.
Le protocole hybride reste obligatoire pour les chantiers substantiels : code
candidat, patches, tests, documentation, manifestes et recettes autonomes dans
`documentation/specs/<chantier>/`, sans recopier le runtime inchangé. Le prompt
exécutable et son ordre restent exclusivement dans l'onglet dédié du classeur
Google Sheets privé. Retirer les candidats progressivement après preuve de
réception, transfert des seules connaissances durables manquantes et vérification
des consommateurs.

## Validation et compte rendu

Exécuter les validations accessibles selon la surface d'impact transitive,
invalider toute preuve après modification, corriger les défauts démontrés et
distinguer `PASS`, `FAIL`, `BLOCKED`, `PENDING` et `NOT_RUN` selon `AGENTS.md`.
Comparer tout échec pertinent au parent ou à une référence compatible avant de
le classer préexistant ou imputable au lot. Une validation non impérative
indisponible ne retarde pas le commit ou le push, mais aucune réussite globale
n'est annoncée tant que des contrôles nécessaires restent `FAIL`, `PENDING`,
`BLOCKED` ou `NOT_RUN`. Après publication, vérifier les résultats CI disponibles
pour le SHA publié. Pour chaque preuve manquante, rapporter son statut, la cause
concrète, ce qui a été vérifié et la preuve restant à obtenir, notamment en CI.
Ne pas transformer une absence de preuve en échec présumé ou en succès.

Rapporter en français, brièvement : état distinct (implémenté, committé,
publié, validé localement, validé en CI, déployé), fichiers clés, validations
exécutées, opérations Git ou distantes effectivement réalisées et limites
restantes. La réception indépendante après publication n'est décrite que selon
une source accessible et autoritative. `COMMIT_REVIEW_PROTOCOL.md` n'est pas
présent dans le dépôt et aucune copie accessible n'a été trouvée dans Drive;
ne pas en créer une en parallèle.
