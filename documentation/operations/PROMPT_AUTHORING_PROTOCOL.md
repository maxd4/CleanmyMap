# Protocole de rédaction des prompts

Statut : `CURRENT`. Ce protocole appartient au rôle 1 de ChatGPT. Les règles
universelles restent dans [AGENTS.md](../../AGENTS.md) et la récupération du
contexte dans [agent-memory-governance.md](./agent-memory-governance.md).

## Choisir la forme

Pour un micro-fix dont la cause et le périmètre sont établis, utiliser quatre
blocs courts.

1. **Objectif** — résultat observable attendu.
2. **Constat et modification** — chemin et preuve du défaut, correction ciblée.
3. **Validation** — assertion discriminante et commande exacte.
4. **Clôture** — condition d'arrêt et publication applicable.

Pour un changement transverse, une spécification ou un état complexe, utiliser
six sections.

1. **OBJECTIF** — résultat et invariants à conserver.
2. **CONSTATS VÉRIFIÉS** — faits observés, SHA ou état consulté, chemins et
   preuves ciblées. Identifier séparément les hypothèses à vérifier.
3. **PÉRIMÈTRE** — owners et consommateurs concernés, exclusions explicites.
4. **IMPLÉMENTATION** — actions ordonnées par cause racine et contrats à raccorder.
5. **VALIDATION** — assertions attendues, commandes exactes et résultats qui
   distinguent le défaut de la correction.
6. **PUBLICATION ET STOP CONDITION** — procédure applicable, preuves de clôture
   et conduite en cas de blocage démontré.

## Assertions et limites

Pour les états complexes, écrire les assertions sous la forme `Given / When /
Then`, avec état initial, action et résultat observable. Indiquer les cas
positifs et négatifs pertinents et les commandes exécutables depuis le
répertoire indiqué. Un résultat attendu demeure une attente jusqu'à son
exécution.

Exemple pour une modification documentaire préparée dans l'index

- Given les fichiers du lot sont indexés.
- When exécuter `git diff --cached --check` à la racine.
- Then le code de sortie est nul et aucune erreur d'espacement n'est signalée.

Regrouper les symptômes d'une même cause et référencer l'owner de chaque
contrat. Éviter de recopier les règles d'AGENTS ou les procédures spécialisées.
Ne pas produire de prompt pour une question de clarification, une revue sans
défaut démontré ou un travail déjà validé dont aucune action nouvelle n'est
nécessaire. Une demande explicite de rédaction reste applicable.

La file privée de prompts suit les règles d'accès et de suivi de
[CHATGPT.md](../../CHATGPT.md). Ne pas publier de conversations ou de données
privées dans le dépôt.
