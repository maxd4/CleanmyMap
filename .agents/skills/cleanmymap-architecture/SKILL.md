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
3. Séparer faits, hypothèses, symptômes et causes. Pour un changement architectural, établir un défaut mesurable : couplage, cycle, duplication, risque ou coût; la taille seule ne justifie pas une extraction. Évaluer l'impact sur les performances, le couplage, la testabilité et la lisibilité : un refactoring doit réduire la complexité globale, pas uniquement celle du fichier mesuré.
4. Vérifier d'abord les propriétaires canoniques et les abstractions existantes avant toute création de module, service, helper ou composant, puis comparer `EXTEND_EXISTING`, `CREATE_MODULE` et `RESTRUCTURE_FIRST`. Ne mutualiser que des responsabilités et invariants réellement communs (jamais une simple ressemblance syntaxique ni une abstraction plus complexe que la duplication locale). Préserver les frontières métier, les dépendances orientées, les contrats publics, les runtimes Web/Mobile, AuthN/AuthZ et la persistance ; éviter de multiplier barrels, façades, wrappers, paramètres booléens et indirections.
5. Pour une décision contestée, tester contre-exemples, états, erreurs, accès, données historiques, reprises et dépendances utiles. Demander seulement l'information indispensable non inférable.
6. Proposer le lot cohérent minimal avec invariants, compatibilité, preuves et `STOP CONDITION`. Séquencer seulement aux frontières autonomes ou risquées.

## Sources canoniques

Pour les diagnostics de structure, de frontières, de cycles et de modularité,
utiliser `npm run audit:quality -- architecture`. Le catalogue des producteurs
et leurs preuves sont décrits dans
[le contrat des audits](../../../documentation/development/testing-quality-audits.md).
Les signaux de modularité incomplets restent soumis à une revue humaine.

- Architecture : `documentation/architecture/master-architecture.md`, `system-overview.md` et `documentation/development/conventions-modularisation.md`.
- Toute règle métier, validation ou intégration reste gouvernée par son owner scoped, les contrats `CURRENT` et `AGENTS.md`.

## Sortie

Fournir une carte, décision ou trajectoire testable selon la demande. Créer ADR, HTML, issue ou fichiers `CONTEXT.md` uniquement si demandé ou nécessaire à une décision durable. Aucune mutation GitHub implicite.
