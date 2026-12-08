---
name: cleanmymap-architecture
description: "Challenge decisions, map unfamiliar modules, or plan evidence-based architecture and refactoring across CleanMyMap contracts, boundaries, and consumers."
category: workflow
risk: medium
source: local
tags: "[architecture, refactor, decisions]"
---

# Architecture et refactorisation

## Déclenchement

Utiliser sur demande de challenger une décision, cartographier une zone inconnue, diagnostiquer une frontière architecturale ou préparer une refactorisation. Pour une correction locale identifiable, rester dans le flux normal.

## Procédure

1. Partir du résultat attendu et des décisions déjà prises. Lire le dépôt courant, le `AGENTS.md` scoped, les owners `CURRENT`, tests et ADR directement concernés.
2. Tracer `entrée → owner → contrats → consommateurs → données/effets → tests`; ne lire que les voisins utiles.
3. Séparer faits, hypothèses, symptômes et causes. Pour un changement architectural, établir un défaut mesurable : couplage, cycle, duplication, risque ou coût; la taille seule ne justifie pas une extraction.
4. Comparer `EXTEND_EXISTING`, `CREATE_MODULE` et `RESTRUCTURE_FIRST`. Garder les responsabilités profondes et autonomes; préserver API, AuthN/AuthZ, persistance et comportement.
5. Pour une décision contestée, tester contre-exemples, états, erreurs, accès, données historiques, reprises et dépendances utiles. Demander seulement l'information indispensable non inférable.
6. Proposer le lot cohérent minimal avec invariants, compatibilité, preuves et `STOP CONDITION`. Séquencer seulement aux frontières autonomes ou risquées.

## Sources canoniques

- Architecture : `documentation/architecture/master-architecture.md`, `system-overview.md` et `documentation/development/conventions-modularisation.md`.
- Toute règle métier, validation ou intégration reste gouvernée par son owner scoped, les contrats `CURRENT` et `AGENTS.md`.

## Sortie

Fournir une carte, décision ou trajectoire testable selon la demande. Créer ADR, HTML, issue ou fichiers `CONTEXT.md` uniquement si demandé ou nécessaire à une décision durable. Aucune mutation GitHub implicite.
