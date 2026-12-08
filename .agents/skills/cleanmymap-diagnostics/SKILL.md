---
name: cleanmymap-diagnostics
description: "Reproduce CleanMyMap defects, classify bugs and issues, identify root causes, and prepare evidence-based fixes or priorities."
category: workflow
risk: medium
source: local
tags: "[diagnostics, qa, triage]"
---

# Diagnostic et triage

## Déclenchement

Utiliser pour reproduire ou qualifier un comportement inattendu, analyser une régression, classer des issues explicitement désignées ou comparer leurs priorités.

## Procédure

1. Réutiliser les faits fournis; noter attendu, observé, surface, acteur, état métier, environnement et preuves manquantes.
2. Vérifier `main`, owners, contrats, tests et issues seulement dans le domaine concerné. Consulter l'issue et ses labels actuels avant toute recommandation.
3. Reproduire avec le harness autorisé si possible. Séparer `REPRODUIT`, `NON_REPRODUIT`, `BLOQUÉ` et `HYPOTHÈSE`; ne pas assimiler corrélation et causalité.
4. Classer le signal (`BUG_DÉMONTRÉ`, `RÉGRESSION`, `AMÉLIORATION`, `QUESTION`, `DETTE`, `NON_REPRODUIT`) et qualifier impact, utilisateurs, fréquence prouvée, contournement et coût.
5. Rechercher cause commune, doublons, dépendances, voies alternatives et frontières d'accès pertinentes. Proposer une expérience discriminante si la cause reste incertaine.
6. Préparer le correctif complet le plus étroit, tests positifs/négatifs/limites, priorité fondée sur les labels existants, et `STOP CONDITION`.

## Sortie et limites

Rapport bref ou brief d'intégration selon la demande. Les labels sont des valeurs réellement disponibles, jamais une taxonomie supposée. La création, modification, publication ou commentaire d'une issue n'est jamais implicite.
