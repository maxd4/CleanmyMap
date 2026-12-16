# Plan — refactors techniques prioritaires

## Statut

```text
PLAN — à revalider contre `main` avant chaque exécution
```

Ce document ordonne les refactors transverses qui ne sont pas déjà pilotés par
une source plus spécialisée.

Il ne remplace pas :

- [`monolith-split-plan.md`](./monolith-split-plan.md) pour le radar généré et
  les mesures des fichiers lourds ;
- [`modularity-decisions.md`](./modularity-decisions.md) pour les décisions
  architecturales humaines et leurs déclencheurs ;
- [`../development/TESTING.md`](../development/TESTING.md) pour les validations
  et regression gates ;
- [`../security/README.md`](../security/README.md) pour les chantiers de
  sécurité ;
- les plans propres à une fonctionnalité ou à une page.

Une entrée de ce plan n'est jamais une preuve que le problème existe encore.
Avant toute exécution, vérifier le code et les contrats actuels sur `main`.

## P0 — cohérence fonctionnelle et données

- **Registry, navigation et résolution** : éviter qu'une rubrique ou une route soit déclarée dans une source sans être résolue dans les contrats actifs ; corriger la source de vérité plutôt qu'un miroir documentaire.
- **Données géolocalisées partielles** : distinguer absence, invalidité et donnée partielle sans filtre silencieux.
- **Imports administratifs hétérogènes** : normaliser les entrées externes avant écriture métier et refuser les contournements du contrat canonique.

## P1 — dette technique confirmée par les contrôles

Les familles suivantes ne sont des priorités que si les contrôles courants confirment un risque réel : estimation d'impact environnemental, export PDF, helpers Supabase, surfaces pilotage, administration et UI. Ne pas conserver ici une liste de warnings ou de compteurs régénérables automatiquement.

### Décisions durables sur la duplication

Ces décisions conservent le raisonnement architectural des lots de
déduplication ; elles ne constituent pas une seconde liste du radar ni un
backlog à exécuter sans relecture du code CURRENT.

#### Extractions confirmées

- Le catalogue Learn FR/EN porte une même identité produit, un même ordre et
  des métadonnées structurelles communes : un owner canonique et une projection
  localisée sont justifiés.
- La résolution et l'interpolation i18n server/client ont des frontières
  d'exécution différentes, mais leur algorithme pur est commun : le noyau
  partagé est l'owner de cette règle.

Ces deux décisions ont été exécutées et validées ; elles décrivent désormais
une architecture CURRENT, pas des tâches ouvertes.

#### Décisions opportunistes bornées

- Pour `AccountIdentityChip`, l'item de profil sélectionnable peut rester une
  sous-vue locale lorsque la répétition converge avec la longueur du composant,
  sans créer de menu ou de hook générique.
- Pour les rendus de croissance de `storage-usage-panel.data.tsx`, une petite
  sous-vue locale est justifiée uniquement si `bucketGrowth` et
  `extensionGrowth` conservent exactement le même contrat d'affichage et les
  mêmes calculs propriétaires.

Ces règles ne justifient aucune abstraction préventive : une nouvelle
évolution doit relire les occurrences et les owners avant d'extraire.

#### Non-refactors explicites

- `button-theme.ts` conserve les palettes complètes par thème ; une égalité
  actuelle entre tokens ne constitue pas une identité durable.
- Les panneaux feedback et promotion admin ne sont pas fusionnés : workflows,
  statuts, payloads et décisions divergent.
- La répétition locale des gardes AuthN/AuthZ reste acceptable lorsqu'elle
  rend chaque frontière de privilège explicitement auditable.
- Les tests ne reçoivent pas de fixture ou helper uniquement destiné à réduire
  jscpd lorsqu'il masquerait l'invariant du scénario.
- Les persistances et fallbacks de domaines distincts ne sont pas centralisés
  sur une simple similarité de forme sans owner de données commun.
- La décision Route n'est pas recopiée ici : `route.response.ts` relève du
  chantier spécialisé de modularisation et de sa source canonique.

## P2 — monolithes

Le radar généré est dans
[`monolith-split-plan.md`](./monolith-split-plan.md) et les décisions humaines
associées dans [`modularity-decisions.md`](./modularity-decisions.md).

Ne pas maintenir ici une seconde liste de fichiers.

Choisir une cible seulement si plusieurs facteurs convergent :

- impact utilisateur ou métier ;
- couplage ;
- difficulté de test ;
- fréquence de modification ;
- risque de régression.

La taille seule ne suffit pas.

## P3 — TypeScript et warnings React

Traiter par lots ciblés lorsque le diagnostic révèle un risque réel.

Pour TypeScript :

- suivre
  [`../development/typescript-precision-policy.md`](../development/typescript-precision-policy.md) ;
- ne pas remplacer mécaniquement `any` par `unknown` ;
- ne pas introduire de cast uniquement pour faire disparaître un diagnostic.

Pour React/runtime, prioriser les signaux pouvant provoquer :

- boucle de rendu ;
- donnée obsolète ;
- effet déclenché à tort ;
- état incohérent ;
- crash ou comportement non déterministe.

Le playbook de diagnostic statique est
[`../development/lint-refactor-playbook.md`](../development/lint-refactor-playbook.md).
