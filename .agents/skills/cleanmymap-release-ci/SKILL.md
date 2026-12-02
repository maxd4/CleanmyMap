---
name: cleanmymap-release-ci
description: "Contrôles CI, hooks, publication Git et déploiement Vercel CleanMyMap selon l'opération explicitement demandée."
category: repository
risk: medium
source: local
tags: "[release, ci, git]"
---

# CI, Git et déploiement

## Utiliser quand

Le changement touche les hooks, scripts CI, protections Git ou un déploiement,
ou lorsque l'utilisateur demande explicitement une publication ou une release.

## Règles

- `AGENTS.md` est l'owner unique du workflow de développement et de la
  coordination Git. Ne pas dupliquer ses règles universelles ici.
- En développement, sélectionner les checks selon les chemins et le risque.
  Ne pas lancer FULL sauf demande explicite d'audit global.
- Une publication Git ne constitue ni une réception de release ni un
  déploiement. N'exécuter les contrôles de release et le runbook Vercel que
  lorsque cette opération est demandée.
- Préserver les changements étrangers et leur staging. Avant un push, vérifier
  la destination, les commits concernés, les hooks et protections effectifs.
- Ne jamais contourner un contrôle obligatoire, une protection de branche, un
  hook ou un garde de fast-forward. Diagnostiquer les échecs réels et ne pas
  inclure de chemin hors attribution.
- Réutiliser une preuve seulement si son candidat, ses fichiers d'entrée, ses
  tests et sa configuration correspondent encore exactement.

## Compte rendu

Indiquer le SHA et la référence distante vérifiée pour un push, et distinguer
les validations exécutées des états non exécutés ou bloqués. Ne pas affirmer
qu'un déploiement est actif sans l'avoir inspecté.
