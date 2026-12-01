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
6. Exécuter les contrôles rapides et toutes les validations longues obligatoires avant commit sur le candidat immuable issu de l'index isolé. Si elles passent, commiter exactement l'arbre validé, puis pousser et vérifier immédiatement. Diagnostiquer les échecs ; seuls les changements touchés par un défaut obligatoire démontré et non résolu restent dirty/non commis. Un chantier global incomplet n'arrête pas les lots indépendants conformes. Pour un historique déjà commité, publier le préfixe validé et retenir les descendants seulement si leur dépendance au premier échec est établie. V8 reste informatif pendant sa suspension ; les tests comportementaux, la sécurité, l'intégrité, AuthZ et les preuves d'intégration requises restent actifs.
7. Au pre-push, vérifier chaque commit envoyé; réutiliser uniquement une preuve de lot dont l'arbre, le parent, les sources/tests, dépendances, configuration et politique sont encore identiques. Remesurer les preuves absentes ou invalides. Ne jamais mesurer le worktree partagé comme scope d'un writer.
8. Le verrou `publication-finalization` ne sérialise que les opérations finales prévues par le protocole. Le développement et les validations de candidats immuables restent parallèles.

Ne pousser que lorsque les contrôles obligatoires de publication réussissent.
Publier chaque lot conforme dès que ses contrôles exacts passent ; une absence
de V8, un worktree dirty, une divergence globale ou une attribution historique
inconnue ne sont pas des blocages. Avant toute clôture partielle, inventaire des
modifications restantes, preuve de leurs dépendances bloquantes, publication
des sous-ensembles indépendants. Aucun compte rendu ne laisse un lot conforme
non commité/non poussé sans tentative de publication et justification factuelle.
Si un obstacle
externe demeure insoluble après les solutions autorisées, sauvegarder les
acquis cohérents en commits attribués et garder le candidat qui échoue hors
publication. Le statut de clôture et les preuves exécutées suivent R03, R05,
R09 et R12 dans `AGENTS.md`.

Si un test, lint, typecheck ou hook échoue dans le périmètre
attribué, poursuivre le diagnostic et les corrections autorisées jusqu'à une
nouvelle validation conforme ; un rejet du pre-push appelle une correction, un
commit attribué et une nouvelle tentative avec les hooks normaux. La clôture
d'un lot exige son push vérifié, sans exiger worktree propre ni convergence
globale `0/0`. Les règles
universelles de reprise, de blocage externe et de clôture restent définies par
R05, R09 et R12 dans `AGENTS.md`.

## Livraison

Appliquer le workflow Git documenté dans le checkout Codex, avec allowlist et préservation des autres writers ; le skill ne redéfinit pas la politique Git. À clôture, citer preuves observées et tout blocage externe démontré sans inventer un `PASS`.
