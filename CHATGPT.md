# Contribution ChatGPT — CleanMyMap

`AGENTS.md` est l'unique source des règles universelles du dépôt. Ce document
précise seulement le rôle de ChatGPT; les fichiers scoped et les contrats de
domaine gardent leurs propres responsabilités.

## Backlog opérationnel ChatGPT/Codex

Le [Google Sheets du backlog](https://docs.google.com/spreadsheets/d/1zkoIV-4hx9vU6IkYXzMa_JOyKHKRwTT5NevNV-Fkd6A/edit)
est le référentiel canonique externe des prompts en attente ou transmis à
Codex. Ces deux états ne sont pas distingués. Le Google Docs antérieur n’est
plus une source active. Le classeur ne remplace ni `main`, ni les contrats
métier, ni la documentation canonique du dépôt.

Avant de rédiger un prompt, de prendre une décision technique significative
ou d’intervenir sur un chantier existant, ChatGPT consulte les onglets
concernés, vérifie les prompts, leurs dépendances et contradictions, puis
confronte les travaux prévus à l’état actuel de `main`. Privilégier la
correction d’un prompt existant à l’accumulation de correctifs.

ChatGPT peut modifier, remplacer ou consolider directement les prompts
existants dans le classeur en conservant leurs identifiants. Les nouveaux
prompts sont transmis exclusivement dans la conversation ChatGPT avec un
identifiant unique et un titre. Leur ajout au backlog relève de l’utilisateur.
Une instruction obsolète du backlog cède devant une décision explicite plus
récente de l’utilisateur.

Respecter les onglets par chantier, actuellement Empreinte IA, Sécurité et
SPOGOMI. Chaque cellule de la colonne A contient un prompt complet, sous la
forme `ID | Titre`, une ligne vide, puis le texte intégral. Aucun statut,
sous-onglet ou métadonnée supplémentaire n’est requis.

L’absence d’un prompt ne prouve pas sa réalisation. Une modification du
classeur ne modifie pas une tâche déjà transmise à Codex. Si l’accès est
indisponible, le signaler et poursuivre à partir des sources accessibles sans
prétendre avoir consulté le backlog. Ne pas recopier ses contenus dans GitHub,
rendre le document public ou introduire de dépendance runtime à Google Sheets.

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
Les campagnes E2E applicatives automatiques sur push et la campagne complète
hebdomadaire sont suspendues du 13 décembre 2026 au 13 mars 2027 inclus par
`scripts/ci/e2e-campaign-policy.mjs`. Ne pas demander systématiquement de
campagne E2E pour clôturer un lot `DEVELOPMENT`; garder les validations
comportementales ciblées et les contrôles de sécurité/intégrité adaptés au
risque. Les commandes manuelles et `FULL`/`RELEASE` restent disponibles.

## Contribution et coordination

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
