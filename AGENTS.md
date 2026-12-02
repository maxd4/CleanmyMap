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

### R02 — Sécurité et intégrité

Ne jamais exposer de secrets, contourner AuthN/AuthZ ou RLS, affaiblir une
protection, perdre des données ou effectuer une mutation distante non demandée.
Les changements de contrat sensible exigent les tests positifs et négatifs
adaptés et les preuves de persistance nécessaires. Supabase local/Docker reste
interdit; les migrations éditables résident uniquement dans
`apps/web/supabase/migrations/` et suivent le runbook Supabase lié.

### R03 — Validation proportionnée

Choisir les tests et contrôles qui couvrent les fichiers, leurs consommateurs
directs et le risque du changement. Commencer par la validation ciblée. Élargir
seulement si un impact partagé ou un résultat l'exige. Réutiliser une preuve
compatible lorsque le SHA/arbre, les sources, les tests et la configuration
n'ont pas changé. Ne pas relancer une preuve inchangée.

Les statuts sont `PASS` (exécuté et réussi), `FAIL`, `BLOCKED`, `PENDING` ou
`NOT_RUN`. Une preuve absente n'est pas un succès. `FULL` est réservé aux
demandes explicites d'audit global; il ne fait pas partie du développement
courant ni d'une publication Git ordinaire. Les contrôles de release et de
déploiement ne s'appliquent que lorsqu'une release ou un déploiement est
demandé.

### R04 — Contrats et documentation

Chaque comportement a un owner canonique. Mettre à jour un contrat ou une fiche
`CURRENT` uniquement lorsque le contrat concerné évolue ou que son contenu
deviendrait faux. Les notes de travail, audits, candidats et plans ne remplacent
pas le contrat. Ne pas corriger une dette technique ou une anomalie secondaire
sans lien direct au lot; la signaler si elle affecte réellement le résultat.

### R05 — Git partagé et publication

Le travail reste sur `main`; ne pas créer branche, clone ou worktree. Au début
d'un lot, avant un push et avant clôture, récupérer `origin/main` et examiner
les commits en avance/en retard. Synchroniser les commits conservés selon
`npm run publish:main`; ne jamais réécrire l'historique ou forcer le push.

Préserver intégralement les fichiers et hunks dirty étrangers, leur staging et
les fichiers non suivis. Stager seulement les chemins attribués, de préférence
avec l'index isolé canonique décrit dans `scripts/AGENTS.md`. En cas de
collision, laisser le fichier intact et poursuivre le travail indépendant.
Committer et pousser lorsque c'est demandé; publication Git, intégration et
réception de release sont des états distincts. Un push prouve seulement le SHA
effectivement présent sur la branche distante.

### R06 — Clôture

Terminer quand le comportement demandé est réalisé et que ses validations
proportionnées passent. Ne pas retenir une fonctionnalité pour des travaux
hors périmètre. Rapporter brièvement les changements, validations réelles,
commit/push éventuels et limites matérielles. Ne jamais annoncer une release,
un déploiement ou une preuve qui n'a pas été observé.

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
moindre privilège. Les actions distantes (déploiement, migration production,
publication, suppression, notification ou écriture en base) exigent une demande
explicite. Un déploiement suit `documentation/operations/runbook-deploiement.md`
et sa validation DEPLOY; aucune release ne découle d'un push seul.

La suspension actuelle de l'enforcement V8 reste définie par
`COVERAGE_ENFORCEMENT_SUSPENDED` dans `scripts/checks/coverage-policy.mjs`.
Ne pas modifier seuils, baselines, exclusions ou règles de sécurité pour faire
passer un lot.
