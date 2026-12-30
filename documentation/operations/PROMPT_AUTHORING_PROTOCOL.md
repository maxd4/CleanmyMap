# Protocole de rédaction des prompts

Statut : `CURRENT`. Ce protocole s'applique à la préparation des lots par le
rôle 1 : agent d’implémentation (outils actuels : Codex / ChatGPT), et aux prompts correctifs rédigés
après revue indépendante en lecture seule par le rôle 2 : Antigravity / Gemini.
Les règles universelles restent dans [AGENTS.md](../../AGENTS.md) et la
récupération du contexte dans [agent-memory-governance.md](./agent-memory-governance.md).

## Standard unique en six sections

Tout prompt initial ou correctif forme un lot complet. Regrouper les symptômes
d'une même cause racine, couvrir les contrats et consommateurs impactés et
exiger au moins l'ajout ou le renforcement de tests discriminants sur le
périmètre touché. Adapter la profondeur au risque. Pour un lot exclusivement
documentaire, utiliser des contrôles de contrat documentaire pertinents, sans
créer de tests runtime artificiels.

Rédiger la prose en français clair : préférer `responsable` / `fichier de
référence` à `owner`, `cloisonné` / `propre au périmètre` à `scoped`, `note de
synthèse` à `brief`, `exécutions` à `runs` et `Étant donné / Quand / Alors` à
`Given / When / Then`. Conserver en anglais uniquement les littéraux techniques
exacts entre backticks (statuts d'API comme `queued` ou `in_progress`, chemins,
symboles, identifiants et commandes).

1. **OBJECTIF** — résultat et invariants à conserver.
2. **CONSTATS VÉRIFIÉS** — faits observés, chemins et preuves ciblées.
   Identifier séparément les hypothèses à vérifier. Ne pas inclure de SHA ni
   de statut de vérification Git dans le prompt, conformément à
   [le workflow IA](../../AI_WORKFLOW.md#prompts-et-comptes-rendus).
3. **PÉRIMÈTRE** — responsables et consommateurs concernés, exclusions explicites.
4. **IMPLÉMENTATION** — actions ordonnées par cause racine et contrats à raccorder.
5. **VALIDATION** — assertions attendues, commandes exactes et résultats qui
   distinguent le défaut de la correction.
6. **PUBLICATION ET STOP CONDITION** — procédure applicable, preuves de clôture
   et conduite en cas de blocage démontré.

## Format d’émission pour l’agent d’implémentation (rôle 1)

Émettre chaque prompt destiné au rôle 1 dans un unique bloc `text` autonome,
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

- Enregistrer `SESSION_START_SHA` dans le suivi interne conformément à R05;
  ne pas l'insérer dans le prompt.
- `Livraison obligatoire` prévoit le mode `DEVELOPMENT` ciblé uniquement.
  Aucun `FULL`, scan global, `RELEASE` ou déploiement sans autorisation
  explicite dédiée. Aucun commit vide. Publier les changements versionnés
  via `npm run publish:main`; vérifier en interne leur présence sur
  `origin/main`, puis relever l'identifiant et le statut initial des exécutions
  CI et CodeQL déclenchées, conformément à [AGENTS.md](../../AGENTS.md). Si une
  exécution renvoie le statut `queued` ou `in_progress`, conclure immédiatement
  en `PASS_LOCAL_CI_PENDING` sans attente passive; le rôle 2 suit son état
  terminal en revue indépendante. Ne pas inclure de numéro de SHA ni de statut
  de vérification Git dans le prompt. Tout sous-lot conforme, validé et isolable
  doit être publié immédiatement via `npm run publish:main`, même si d'autres
  fichiers ou objectifs du même lot restent `PARTIEL` ou bloqués ; laisser de
  côté uniquement les éléments non conformes.
- `Granularité des commits` : un commit regroupe une unité logique complète et
  testable, avec le code, ses tests directs et la documentation `CURRENT`
  impactée (viser environ 3 à 8 fichiers). Scinder seulement des domaines
  indépendants, pour isoler un fichier bloqué par un hunk étranger ou une
  suppression staged fantôme, ou pour un refactor volumineux (plus d'environ
  10 fichiers). Éviter les micro-commits artificiels qui multiplient les
  exécutions CI/CodeQL et leurs annulations.
- `E2E HORS PÉRIMÈTRE` interdit de demander de créer, modifier, maintenir,
  réparer, exécuter ou relancer des tests E2E, dont Playwright et les
  campagnes navigateur locales ou CI. Le déclenchement automatique d'un
  workflow GitHub Actions après un push sur `origin/main` ne constitue pas une
  exécution E2E demandée par l'agent et ne doit jamais bloquer la publication ;
  ne pas inspecter, réparer ni relancer ce workflow sauf demande explicite.

Exiger la passation finale selon le
[gabarit de AI_WORKFLOW.md](../../AI_WORKFLOW.md#validation-et-compte-rendu), avec
`LOT`, `CI_RUN`, `FICHIERS`, `CHECKS` et `LIMITES / ATTENTION_REVUE`. Appliquer
R02 et ne recopier aucun identifiant, lien ou contenu privé dans Git.

## Assertions et limites

Pour les états complexes, écrire les assertions sous la forme `Étant donné /
Quand / Alors`, avec état initial, action et résultat observable. Indiquer les
cas positifs et négatifs pertinents et les commandes exécutables depuis le
répertoire indiqué. Un résultat attendu demeure une attente jusqu'à son
exécution.

Exemple pour une modification documentaire préparée dans l'index

- Étant donné que les fichiers du lot sont indexés.
- Quand exécuter `git diff --cached --check` à la racine.
- Alors le code de sortie est nul et aucune erreur d'espacement n'est signalée.

Pour les correctifs de couverture du rôle 2, suivre la
[règle canonique de regroupement](../development/testing-quality-coverage.md#regroupement-des-correctifs-de-couverture-après-revue).
Pour les bilans, suivre la
[règle de restitution des mesures](../development/testing-quality-coverage.md#restitution-des-mesures-de-couverture).
Réutiliser l'identifiant canonique du lot ou celui explicitement attribué.
Ne pas créer de sous-identifiant présenté comme un lot du backlog.

Regrouper les symptômes d'une même cause et référencer le responsable de chaque
contrat. Éviter de recopier les règles d'AGENTS ou les procédures spécialisées.
Ne pas produire de prompt pour une question de clarification, une revue sans
défaut démontré ou un travail déjà validé dont aucune action nouvelle n'est
nécessaire. Une demande explicite de rédaction reste applicable.

## Passation au rôle 1

Décrire le travail restant, l'état de publication, les preuves acquises et les
limites, sans numéro de SHA ni statut de vérification Git. Pour un lot
fonctionnel, prévoir ensemble le comportement consommé, les tests et la
documentation `CURRENT` affectée.
Identifier les responsables, consommateurs, invariants et validations nécessaires.
Appliquer le [renforcement post-revue](./COMMIT_REVIEW_PROTOCOL.md#renforcement-tests-post-revue)
aux correctifs runtime justifiés. Réutiliser les preuves compatibles.

Pour un lot XL, ordonner deux à quatre jalons internes sous une même condition
de clôture. Rappeler la publication canonique applicable et la vérification
interne de sa présence distante. Une intervention humaine nécessaire précise
l'interface, l'ordre et la preuve attendue sans demander de secret. Ne pas
solliciter un bilan du rôle 1 si le dépôt et les preuves accessibles suffisent.

Pour transmettre les résultats au rôle 2 — Antigravity / Gemini — utiliser le
[gabarit de compte rendu de AI_WORKFLOW.md](../../AI_WORKFLOW.md#validation-et-compte-rendu).

La file privée de prompts suit les règles d'accès et de suivi de
[AI_WORKFLOW.md](../../AI_WORKFLOW.md). Via Drive/Sheets, lire « Mode d’emploi » puis
uniquement les onglets et plages nécessaires. Éviter les lectures et exports
intégraux pour préserver les quotas. Ne recopier dans Git aucun identifiant,
lien, prompt ou statut privé.
