---
name: cleanmymap-release-ci
description: "CI GitHub Actions, hooks, checks, candidats Git, Vercel et preuves de publication ou de déploiement CleanMyMap."
category: repository
risk: medium
source: local
tags: "[release, ci]"
---

# CI, validations et publication

## Déclenchement

Activer pour `.github/workflows`, hooks, `scripts/ci`, échec de check, candidat STAGED/PUSH_CANDIDATE, deployment Vercel, configuration de release ou preuve d'un commit.

## Sources

`AGENTS.md`, `scripts/AGENTS.md`, `.github/AGENTS.md`, `documentation/development/TESTING.md`, `documentation/operations/runbook-deploiement.md` et le workflow/script réellement concerné.

## Diagnostic

`AGENTS.md` racine est l'unique owner des règles universelles R01–R12. Avant
toute publication, appliquer R03 (état et preuve distincts) et R11 (lecture
des protections actives et autorisation d'update explicitement accordée par un
ruleset à l'identité de publication). Seule cette exception d'update est
recevable ; hooks, contrôles obligatoires, sécurité, suppression et
non-fast-forward restent protégés. Ce skill précise seulement les gardes
techniques de CI/release.

1. Identifier SHA, candidat, environnement, trigger, condition `if`, permissions, job et artefact. `skipped`, `not run`, `failed` et `passed` sont des états différents.
2. Séparer `WORKTREE_LIVE`, `STAGED`, `COMMITTED_SNAPSHOT`, `PUSH_CANDIDATE` et `DYNAMIC_CANDIDATE` ; une preuve locale ne prouve pas un autre candidat.
3. Remonter au garde-fou et au scénario réel avant de changer un seuil, une baseline, un timeout ou une exclusion. Ne jamais rendre vert en affaiblissant le contrôle.
4. Pour les intégrations externes, séparer Git publié, build terminé, déploiement actif et comportement de production observé.
5. Tester les changements de garde-fou avec cas qui doit réussir et cas qui doit échouer, selon la gouvernance scoped.
6. Après les contrôles rapides obligatoires du pre-commit, commiter localement chaque sous-ensemble cohérent avant les validations longues : couverture, Vitest, Playwright sur Chromium/Firefox/WebKit, PostgreSQL, E2E, CI et intégration. Le commit est une sauvegarde attribuée, pas un succès de validation ni une autorisation de push. Diagnostiquer chaque échec, corriger les défauts dans le périmètre autorisé, commiter les corrections puis revalider le candidat immuable. Aucun échec ne justifie à lui seul un lot cohérent laissé non commité. Jusqu'à nouvel ordre, V8 est informatif ; tests comportementaux, sécurité, intégrité, AuthZ et preuves d'intégration requises restent actifs.
7. Au pre-push, vérifier chaque commit envoyé; réutiliser uniquement une preuve de lot dont l'arbre, le parent, les sources/tests, dépendances, configuration et politique sont encore identiques. Remesurer les preuves absentes ou invalides. Ne jamais mesurer le worktree partagé comme scope d'un writer.
8. Le verrou `publication-finalization` ne sérialise que les opérations finales prévues par le protocole. Le développement et les validations de candidats immuables restent parallèles.

Ne pousser que lorsque les contrôles obligatoires de publication réussissent.
Publier les sous-ensembles indépendants dès qu'ils sont sûrs. Si un obstacle
externe demeure insoluble après les solutions autorisées, sauvegarder les
acquis cohérents en commits attribués et garder le candidat qui échoue hors
publication. Le statut de clôture et les preuves exécutées suivent R03, R05,
R09 et R12 dans `AGENTS.md`.

Si un test, lint, typecheck ou hook échoue dans le périmètre
attribué, poursuivre le diagnostic et les corrections autorisées jusqu'à une
nouvelle validation conforme ; un rejet du pre-push appelle une correction, un
commit attribué et une nouvelle tentative avec les hooks normaux. La clôture
normale après modification exige le push et la convergence `0/0`. Les règles
universelles de reprise, de blocage externe et de clôture restent définies par
R05, R09 et R12 dans `AGENTS.md`.

## Livraison

Appliquer le workflow Git documenté dans le checkout Codex, avec allowlist et préservation des autres writers ; le skill ne redéfinit pas la politique Git. À clôture, citer preuves observées et tout blocage externe démontré sans inventer un `PASS`.
