# Protocole de rédaction des prompts

Statut : `CURRENT`. Ce protocole s'applique à la préparation des lots par le
rôle 1 de ChatGPT et aux prompts correctifs rédigés après revue par le rôle 2.
Les règles universelles restent dans [AGENTS.md](../../AGENTS.md) et la
récupération du contexte dans [agent-memory-governance.md](./agent-memory-governance.md).

## Standard unique en six sections

Tout prompt initial ou correctif forme un lot complet. Regrouper les symptômes
d'une même cause racine, couvrir les contrats et consommateurs impactés et
exiger au moins l'ajout ou le renforcement de tests discriminants sur le
périmètre touché. Adapter la profondeur au risque. Pour un lot exclusivement
documentaire, utiliser des contrôles de contrat documentaire pertinents, sans
créer de tests runtime artificiels.

1. **OBJECTIF** — résultat et invariants à conserver.
2. **CONSTATS VÉRIFIÉS** — faits observés, SHA ou état consulté, chemins et
   preuves ciblées. Identifier séparément les hypothèses à vérifier.
3. **PÉRIMÈTRE** — owners et consommateurs concernés, exclusions explicites.
4. **IMPLÉMENTATION** — actions ordonnées par cause racine et contrats à raccorder.
5. **VALIDATION** — assertions attendues, commandes exactes et résultats qui
   distinguent le défaut de la correction.
6. **PUBLICATION ET STOP CONDITION** — procédure applicable, preuves de clôture
   et conduite en cas de blocage démontré.

## Format d’émission pour Codex

Émettre chaque prompt destiné à Codex dans un unique bloc `text` autonome,
prêt à copier-coller. À l’intérieur du bloc, utiliser les six titres de
sections en majuscules, des listes à tirets `-` et des backticks simples
autour des chemins, symboles et commandes. Ne pas utiliser de gras avec
des doubles astérisques ni imbriquer de blocs de code à triples backticks.

## En-tête et clauses obligatoires

Dans le même bloc `text`, commencer par `ID | titre`. Ne jamais inclure de
ligne ni de clause de prérequis entre prompts (`Prérequis obligatoires`,
dépendances d'ID ou blocage sur un autre lot en file d'attente) : chaque
prompt doit être autonome et exécutable dans n'importe quel ordre, en
traitant directement ce qui manque ou en avançant sur les parties
indépendantes. Utiliser les titres suivants, dans cet ordre, sans
sous-listes indentées ni mise en gras.

- `1. OBJECTIF`
- `2. CONSTATS VÉRIFIÉS`
- `3. PÉRIMÈTRE`
- `4. IMPLÉMENTATION`
- `5. VALIDATION`
- `6. PUBLICATION ET STOP CONDITION`

Dans la section 6, inclure systématiquement les clauses suivantes.

- `SESSION_START_SHA` indique le SHA réel de départ du lot.
- `Livraison obligatoire` prévoit le mode `DEVELOPMENT` ciblé uniquement.
  Aucun `FULL`, scan global, `RELEASE` ou déploiement sans autorisation
  explicite dédiée. Aucun commit vide. Publier les changements versionnés
  via `npm run publish:main` et vérifier le SHA sur `origin/main` ainsi que
  le run CI associé, conformément à [AGENTS.md](../../AGENTS.md).
- `E2E HORS PÉRIMÈTRE` interdit de demander de créer, modifier, maintenir,
  réparer, exécuter ou relancer des tests E2E, dont Playwright et les
  campagnes navigateur locales ou CI.

Exiger la passation finale selon le
[gabarit de CHATGPT.md](../../CHATGPT.md#validation-et-compte-rendu), avec
`LOT`, `SESSION_START_SHA`, `COMMITS`, `ORIGIN_MAIN`, `CI_RUN`,
`FICHIERS`, `CHECKS` et `LIMITES / ATTENTION_REVUE`. Appliquer R02 et
ne recopier aucun identifiant, lien ou contenu privé dans Git.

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

Pour les correctifs de couverture du rôle 2, suivre la
[règle canonique de regroupement](../development/testing-quality-coverage.md#regroupement-des-correctifs-de-couverture-après-revue).
Pour les bilans, suivre la
[règle de restitution des mesures](../development/testing-quality-coverage.md#restitution-des-mesures-de-couverture).
Réutiliser l'identifiant canonique du lot ou celui explicitement attribué.
Ne pas créer de sous-identifiant présenté comme un lot du backlog.

Regrouper les symptômes d'une même cause et référencer l'owner de chaque
contrat. Éviter de recopier les règles d'AGENTS ou les procédures spécialisées.
Ne pas produire de prompt pour une question de clarification, une revue sans
défaut démontré ou un travail déjà validé dont aucune action nouvelle n'est
nécessaire. Une demande explicite de rédaction reste applicable.

## Passation à Codex

Décrire le travail restant, le SHA publié ou le candidat disponible, les
preuves acquises et les limites. Pour un lot fonctionnel, prévoir ensemble le
comportement consommé, les tests et la documentation `CURRENT` affectée.
Identifier les owners, consommateurs, invariants et validations nécessaires.
Appliquer le [renforcement post-revue](./COMMIT_REVIEW_PROTOCOL.md#renforcement-tests-post-revue)
aux correctifs runtime justifiés. Réutiliser les preuves compatibles.

Pour un lot XL, ordonner deux à quatre jalons internes sous une même condition
de clôture. Rappeler la publication canonique applicable et la vérification du
SHA publié. Une intervention humaine nécessaire précise l'interface, l'ordre
et la preuve attendue sans demander de secret. Ne pas solliciter un bilan
Codex si le dépôt et les preuves accessibles suffisent.

Pour transmettre les résultats au rôle 2, utiliser le
[gabarit de compte rendu de CHATGPT.md](../../CHATGPT.md#validation-et-compte-rendu).

La file privée de prompts suit les règles d'accès et de suivi de
[CHATGPT.md](../../CHATGPT.md). Via Drive/Sheets, lire « Mode d’emploi » puis
uniquement les onglets et plages nécessaires. Éviter les lectures et exports
intégraux pour préserver les quotas. Ne recopier dans Git aucun identifiant,
lien, prompt ou statut privé.
