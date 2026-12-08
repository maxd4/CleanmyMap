---
name: cleanmymap-product-specification
description: "Turn CleanMyMap product needs into testable PRDs or coherent implementation issues with verified scope, dependencies, and acceptance criteria."
category: workflow
risk: medium
source: local
tags: "[product, specification, issues]"
---

# Spécification produit et découpage

## Déclenchement

Utiliser sur demande de PRD, définition de fonctionnalité, découpage d'une roadmap ou préparation d'issues. Une proposition ne vaut jamais publication.

## Procédure

1. Partir des besoins et contraintes fournis. Vérifier `main`, la vision produit, les parcours, le catalogue de routes, le runtime et les owners pertinents avant d'affirmer ce qui existe.
2. Définir problème, utilisateurs, résultat mesurable, parcours, états, erreurs, données, permissions, limites et non-objectifs; distinguer `CURRENT` de `TARGET`.
3. Énoncer critères d'acceptation observables, limites, sécurité, données partielles, compatibilité et preuves adaptées.
4. Pour les issues, grouper par capacité ou contrat cohérent; ne pas séparer artificiellement API, types, tests et documentation d'un même invariant.
5. Séquencer uniquement pour dépendance réelle, migration risquée, frontière autonome ou approbation/déploiement distinct. Vérifier doublons et labels existants.
6. Comparer extension de l'existant et nouveau module uniquement si une responsabilité autonome le justifie.

## Sortie

PRD : problème, objectifs, utilisateurs, parcours, contrat, non-objectifs, risques, preuves et `STOP CONDITION`. Issues : titres, comportement, scope, invariants, critères testables, dépendances et priorité. Ne créer ni issue, label ni ADR automatiquement.
