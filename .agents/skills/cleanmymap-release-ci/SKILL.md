---
name: cleanmymap-release-ci
description: "Use for CleanMyMap CI, hooks, canonical Git publication, release readiness, or explicitly requested Vercel deployment."
category: repository
risk: medium
source: local
tags: "[release, ci, git]"
---

# CI, Git et déploiement

## Utiliser quand

Le changement touche les hooks, scripts CI, protections Git ou un déploiement,
ou lorsqu'un lot doit être publié.

## Règles

- `AGENTS.md` est l'owner unique du workflow de développement et de la
  coordination Git. Ne pas dupliquer ses règles universelles ici.
- En développement, sélectionner les checks selon les chemins et le risque.
  Ne pas lancer FULL sauf demande explicite d'audit global.
- Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement
  sur `main`.
  Reprendre les commits publiables en attente indépendamment de leur auteur.
  Ni FULL, ni RELEASE, ni couverture exhaustive ne conditionnent ce push.
- Une publication Git ne déclenche pas Production. Lorsqu'un déploiement est
  demandé, utiliser le déploiement Vercel natif depuis le SHA publié et suivre
  le runbook; ne pas relancer localement le pipeline DEPLOY.
- Préserver les changements étrangers et leur staging; ils seuls ne bloquent
  pas un candidat indépendant. Avant un push, vérifier la destination, les
  commits concernés, les hooks essentiels et protections effectifs.
- Attribuer automatiquement les fichiers touchés par l'agent; les fichiers
  dirty préexistants non touchés restent étrangers. Git est la source de vérité
  pour l'auteur, le committer, les parents, l'arbre et les chemins des commits.
  Publier tous les commits locaux conformes en attente et synchroniser le retard
  distant sans demander une attribution ou identité de publisher.
- Garder les contrôles de sécurité, secrets, AuthN/AuthZ, RLS et intégrité
  bloquants lorsqu'ils sont concernés. Envoyer les compléments à la CI.
- Ne pas retarder la publication pour une validation complémentaire
  `BLOCKED`, `PENDING` ou `NOT_RUN` ni pour les seuils numériques de couverture
  pendant `COVERAGE_ENFORCEMENT_SUSPENDED = true` (`npm run check:reception` et
  la maîtrise conjointe couverture/duplication ne bloquent jamais le push). La présenter sous son vrai statut, avec sa cause
  concrète, les contrôles exécutés, l'état de réception (`PARTIEL` vs `TERMINÉ`)
  et la preuve restante.
- Ne jamais contourner un contrôle obligatoire, une protection de branche, un
  hook ou un garde de fast-forward. Diagnostiquer les échecs réels et ne pas
  inclure de chemin hors attribution.
- Réutiliser une preuve seulement si son candidat, ses fichiers d'entrée, ses
  tests et sa configuration correspondent encore exactement.

## Compte rendu

Indiquer le SHA et la référence distante vérifiée pour un push, et distinguer
les validations exécutées des états non exécutés ou bloqués. Ne pas affirmer
qu'un déploiement est actif sans l'avoir inspecté.
