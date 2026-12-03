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
`NOT_RUN`. Une preuve absente n'est pas un succès. Les contrôles bloquants
couvrent les invariants de sécurité/intégrité et les risques directement
introduits par le lot. Envoyer les contrôles complémentaires à la CI et les
anomalies non critiques aux registres existants. `FULL` est réservé aux audits
globaux explicitement demandés; ni `FULL`, ni `RELEASE_READY`, ni une couverture
exhaustive ne conditionnent un commit ou un push.

### R04 — Contrats et documentation

Chaque comportement a un owner canonique. Mettre à jour un contrat ou une fiche
`CURRENT` uniquement lorsque le contrat concerné évolue ou que son contenu
deviendrait faux. Les notes de travail, audits, candidats et plans ne remplacent
pas le contrat. Ne pas corriger une dette technique ou une anomalie secondaire
sans lien direct au lot; la signaler si elle affecte réellement le résultat.

### R05 — Git partagé et publication

Le travail reste sur `main`; ne pas créer branche, clone ou worktree. **À la
fin de chaque lot fonctionnel terminé et conforme, créer un commit et le pousser
sur `main` : cette étape est obligatoire même si le prompt ne demande pas
explicitement de commit ou de push.** Ne pas terminer le lot en laissant ses
changements non commités ou son commit local non publié. Publier chaque lot
indépendant dès que ses contrôles essentiels passent, sans attendre la fin de
travaux sans lien. Au début, avant chaque push et avant clôture, récupérer
`origin/main`, inventorier les commits locaux en attente quel qu'en soit
l'auteur et les publier s'ils satisfont les contrôles essentiels. Le publisher
canonique est `npm run publish:main`. Une panne doit
être corrigée à sa cause; pendant ce temps, publier les lots indépendants
conformes. Ne pas conditionner la publication à `FULL`, `RELEASE_READY`, à la
couverture exhaustive, aux audits globaux ou à des corrections hors périmètre.
Ne jamais réécrire l'historique ou forcer le push.

Si un contrôle essentiel échoue, ne pas contourner le contrôle et ne pas
présenter le lot comme publié : corriger l'échec, ou signaler explicitement le
blocage concret et poursuivre les lots indépendants qui restent conformes.
Un refus de push, un retard distant ou un échec du publisher doit être rapporté
avec sa preuve et traité avant de déclarer la publication achevée. Avant de
clôturer, vérifier que le SHA local publié correspond à `origin/main`.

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

Terminer quand le comportement demandé est réalisé et que ses validations
proportionnées passent. Une clôture partielle exige un obstacle concret,
démontré et non résoluble; elle ne suspend pas les lots indépendants. Ne pas
retenir une fonctionnalité pour des travaux hors périmètre. Rapporter
brièvement les changements, validations réelles, commit et push vérifiés, et limites matérielles. Ne jamais
annoncer une release, un déploiement ou une preuve qui n'a pas été observé.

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
