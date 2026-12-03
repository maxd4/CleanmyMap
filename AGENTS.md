# AGENTS.md — CleanMyMap

## Priorité du dépôt

CleanMyMap est en développement actif. L'objectif principal est de livrer des
améliorations produit utiles. La sécurité, l'autorisation, la confidentialité
et l'intégrité des données sont des invariants impératifs. Les autres travaux
de qualité, de dette technique et les anomalies secondaires restent dans leur
périmètre et ne retardent pas une fonctionnalité sans lien direct.

`main` et le checkout canonique sont les sources Git de référence. Respecter
l'instruction la plus spécifique applicable et lire les contrats directement
concernés. QMD peut aider à découvrir les sources; le fichier réel fait foi.
Pour une recherche QMD importante, vérifier la fraîcheur de la collection et
la rafraîchir seulement si elle a plus de 24 h ou si le checkout a beaucoup
changé.

## Règles de travail

### R01 — Développement produit par défaut

Le mode normal est `DEVELOPMENT`. Comprendre le besoin et le flux concerné,
puis apporter le changement cohérent le plus petit qui le réalise. Ne pas
prolonger le lot par des corrections périphériques, audits généraux ou refontes
qui ne sont pas nécessaires au comportement demandé.

Une demande d'implémentation impose une modification effective du code. Une
investigation, un plan, la complexité du chantier ou l'identification de
dépendances ne sont jamais une condition d'arrêt. En cas de difficulté,
implémenter, valider et publier progressivement les lots indépendants cohérents.
Ne clôturer partiellement que face à un obstacle concret, démontré et non
résoluble; poursuivre tous les lots qui n'en dépendent pas.

### R02 — Sécurité et intégrité

Ne jamais exposer de secrets, contourner AuthN/AuthZ ou RLS, affaiblir une
protection, perdre des données ou effectuer une mutation distante non demandée.
Les changements de contrat sensible exigent les tests positifs et négatifs
adaptés et les preuves de persistance nécessaires. Supabase local/Docker reste
interdit; les migrations éditables résident uniquement dans
`apps/web/supabase/migrations/` et suivent le runbook Supabase lié.

### R03 — Validation proportionnée

Les exécutions de tests et preuves de navigateur suivent aussi les garde-fous
opérationnels de [`documentation/development/validation-execution-guardrails.md`](documentation/development/validation-execution-guardrails.md)
pour le rattachement au worktree, la sélection effective, les relances et
l'invalidation des preuves devenues obsolètes.

Choisir les tests et contrôles qui couvrent les fichiers, leurs consommateurs
directs et le risque du changement. Commencer par la validation ciblée. Élargir
seulement si un impact partagé ou un résultat l'exige. Réutiliser une preuve
compatible lorsque le SHA/arbre, les sources, les tests et la configuration
n'ont pas changé. Ne pas relancer une preuve inchangée.

Les statuts sont `PASS` (exécuté et réussi), `FAIL`, `BLOCKED`, `PENDING` ou
`NOT_RUN`. Leur sens reste distinct : `PASS` est une validation réussie;
`FAIL` est un échec observé; `BLOCKED` signifie que la validation ne peut pas
s'exécuter dans l'environnement disponible; `PENDING` signifie qu'elle attend
notamment la CI; `NOT_RUN` indique qu'elle n'a pas été lancée. `BLOCKED`,
`PENDING` et `NOT_RUN` ne sont jamais présentés comme `PASS`.

Exécuter les validations accessibles, corriger les défauts démontrés qui
relèvent du lot, puis publier sans attendre une preuve indisponible ou
complémentaire. Seuls les contrôles impératifs des hooks et protections Git,
ainsi que les invariants de sécurité et d'intégrité, peuvent arrêter le commit
ou le push. Une validation non impérative `BLOCKED`, `PENDING` ou `NOT_RUN` ne
constitue pas un motif d'arrêt; la CI poursuit les contrôles qui lui
appartiennent. `FULL` est réservé aux audits globaux explicitement demandés.
`RELEASE_READY`, la couverture exhaustive et les
validations runtime complémentaires ne conditionnent pas la publication Git;
aucun d'eux n'est prérequis au push.

### R04 — Contrats et documentation

Chaque comportement a un owner canonique. Mettre à jour un contrat ou une fiche
`CURRENT` uniquement lorsque le contrat concerné évolue ou que son contenu
deviendrait faux. Les notes de travail, audits, candidats et plans ne remplacent
pas le contrat. Ne pas corriger une dette technique ou une anomalie secondaire
sans lien direct au lot; la signaler si elle affecte réellement le résultat.

### R05 — Git partagé et publication

Le travail reste sur `main`; ne pas créer branche, clone ou worktree. **Chaque
lot fonctionnel terminé et conforme est commité et poussé immédiatement sur `main`**, même
si le prompt ne le redemande pas. Avant publication, synchroniser `origin/main`
avec `npm run publish:main`, inventorier les commits locaux en attente quel
qu'en soit l'auteur et publier les candidats attribués, sans attendre les
validations complémentaires ou indisponibles. Le publisher vérifie le
fast-forward, les protections et le SHA effectivement envoyé.

Un résultat `BLOCKED`, `PENDING` ou `NOT_RUN` d'une validation non impérative
n'arrête ni le commit ni le push. Les défauts démontrés et pertinents sont
corrigés avant publication; les échecs non impératifs hors lot sont rapportés
avec leur statut réel et transmis à la CI quand elle en est l'owner. Ne jamais
contourner un hook, une protection Git, un contrôle de secret, AuthN/AuthZ, RLS,
un invariant de sécurité ou d'intégrité, ni masquer un `FAIL` observé.
`npm run publish:main` est le publisher canonique; traiter tout refus effectif
de ce publisher sans forcer le push. Après publication, vérifier que le SHA
publié est présent sur `origin/main`.

L'attribution est automatique à partir du worktree et des objets Git : tout
fichier créé, modifié ou supprimé par l'agent dans la conversation appartient
à son lot. Un fichier dirty préexistant non touché reste étranger. Si l'agent
modifie ensuite ce fichier, il prend en charge le résultat complet en
préservant les changements antérieurs et en validant le contenu final. Pour
chaque commit, Git fournit l'auteur, le committer, les parents, l'arbre et les
chemins; l'attribution historique inconnue n'exige ni manifeste supplémentaire
ni confirmation. Tout commit local non publié est repris dès que possible et
tout retard sur `origin/main` est synchronisé. Les fichiers dirty étrangers
non repris ne bloquent jamais ces opérations.

Préserver intégralement les fichiers et hunks dirty étrangers, leur staging et
les fichiers non suivis; leur présence seule ne bloque jamais un push
indépendant. Stager seulement les chemins attribués, de préférence avec
l'index isolé décrit dans `scripts/AGENTS.md`. Ne jamais contourner hooks,
secrets, AuthN/AuthZ, RLS, intégrité des données ou protections concurrentes.
La publication Git, l'intégration et la réception de release restent distinctes. Un
push prouve seulement le SHA effectivement présent sur la branche distante.

### R06 — Clôture

Terminer quand le comportement demandé est implémenté et les validations
accessibles sont exécutées. Une clôture partielle exige un obstacle concret,
démontré et non résoluble qui empêche réellement le comportement demandé; une
validation non impérative indisponible n'est
pas une condition de clôture ou de publication. Rapporter uniquement les
limites réelles qui peuvent changer une décision : statut, cause concrète,
vérifications effectuées et preuve restante, notamment en CI. Distinguer
implémentation, commit, push, validation et déploiement; ne jamais annoncer une
preuve ou un déploiement non observé.

STOP CONDITION : aucun agent ne suspend un lot uniquement par prudence
discursive ou parce qu'une validation non impérative est indisponible. Les
protections impératives de sécurité, d'intégrité et de publication Git restent
applicables.

## Périmètres sensibles

- **Web** : `apps/web/AGENTS.md`; API : `apps/web/src/app/api/AGENTS.md`.
- **Supabase et SQL** : `apps/web/supabase/AGENTS.md` et
  `documentation/operations/runbook-supabase-convergence.md`.
- **Mobile** : `apps/mobile/AGENTS.md`.
- **Scripts et Git** : `scripts/AGENTS.md`.
- **Documentation** : `documentation/AGENTS.md`.
- **E2E** : `e2e/AGENTS.md` et `documentation/development/TESTING.md`.
- **Tests et preuves** : `documentation/development/TESTING.md`.
- **GitHub Actions** : `.github/AGENTS.md`.
- **Python** : `maintenance/python/AGENTS.md`.

## Sécurité et publication externe

Les secrets restent côté serveur; valider les entrées non fiables et
l'autorisation au serveur. Préserver les données existantes et appliquer le
moindre privilège. Les mutations distantes (déploiement, migration production,
suppression, notification ou écriture en base) exigent une demande explicite.
La publication Git suit R05 dès qu'un lot conforme est terminé. Un déploiement
Production est une opération distincte, exécutée à la demande depuis le SHA
publié selon `documentation/operations/runbook-deploiement.md`; il ne requiert
pas le pipeline local DEPLOY. Aucun déploiement ne découle d'un push seul.

La suspension actuelle de l'enforcement V8 reste définie par
`COVERAGE_ENFORCEMENT_SUSPENDED` dans `scripts/checks/coverage-policy.mjs`.
Ne pas modifier seuils, baselines, exclusions ou règles de sécurité pour faire
passer un lot.
