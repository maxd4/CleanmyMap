# Protocole de rédaction des prompts

Statut : `CURRENT`. Ce protocole s'applique à la préparation des lots par le
rôle 1 : agent d’implémentation (outils actuels : Codex / ChatGPT), et aux prompts correctifs rédigés
après revue indépendante en lecture seule par le rôle 2 : Antigravity / Gemini.
Les règles universelles restent dans [AGENTS.md](../../AGENTS.md) et la
récupération du contexte dans [agent-memory-governance.md](./agent-memory-governance.md).

## Deux formats selon le type de prompt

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

Ne jamais recopier dans un prompt les règles générales que le rôle 1 lit déjà
dans [AGENTS.md](../../AGENTS.md) ou les `AGENTS.md` locaux : privilégier la
précision du code à créer ou modifier, des fichiers exacts, des fonctions et
des tests attendus.

### Format A — Prompt « nouveau » (six sections)

Utiliser ce format pour une nouvelle fonctionnalité, un lot structurant, une
intégration externe ou un refactor transversal — en dehors des prompts qui
corrigent un bilan Codex transmis par l'utilisateur.

1. `1. OBJECTIF` — résultat attendu et invariants à conserver.
2. `2. CONSTATS VÉRIFIÉS` — faits observés, chemins et preuves ciblées.
   Identifier séparément les hypothèses à vérifier. Ne pas inclure de SHA ni
   de statut de vérification Git dans le prompt, conformément à
   [le workflow IA](../../AI_WORKFLOW.md#prompts-et-comptes-rendus).
3. `3. PÉRIMÈTRE` — responsables et consommateurs concernés, exclusions explicites.
4. `4. IMPLÉMENTATION` — actions ordonnées par cause racine, fichiers/symboles
   exacts à créer ou modifier et contrats à raccorder.
5. `5. VALIDATION` — assertions attendues, commandes exactes et résultats qui
   distinguent le défaut de la correction.
6. `6. PUBLICATION ET STOP CONDITION` — clauses synthétiques de clôture
   (voir la section dédiée ci-dessous).

### Format B — Prompt de correction (format compact orienté code)

Utiliser ce format **par défaut pour tout prompt qui corrige un bilan Codex
transmis par l'utilisateur** (correctif ciblé, continuation après arrêt partiel
ou renforcement de tests post-revue). Pour un lot structurant hors correction
de bilan Codex, utiliser le Format A (six sections).

Prioriser le concret : lorsque le défaut est déjà vérifié dans le dépôt,
indiquer directement le chemin, la fonction ou la ligne exacte, la
modification précise attendue et les cas positif/négatif à tester. Éviter les
formulations vagues (« examiner », « localiser ») quand la localisation est
déjà connue.

1. `1. FICHIERS ET CHANGEMENTS` — chemins exacts autorisés (et exclusions
   utiles), fonction/ligne concernée et modification précise à apporter (cause
   racine, signature ou garde).
2. `2. TESTS` — tests précis à ajouter ou adapter (cas positif et négatif).
3. `3. VALIDATION` — commandes exactes à exécuter.
4. `4. CLÔTURE` — 1 à 2 lignes rappelant `DEVELOPMENT`, `npm run publish:main`
   sur les seuls fichiers du lot, `PASS_LOCAL_CI_PENDING` si CI `queued` ou
   `in_progress`, `E2E hors périmètre` et compte rendu `AI_WORKFLOW.md`.

## Format d’émission pour l’agent d’implémentation (rôle 1)

Émettre chaque prompt destiné au rôle 1 dans un unique bloc `text` autonome,
prêt à copier-coller. À l’intérieur du bloc, utiliser les titres de sections en
majuscules du format retenu (Format A ou Format B), des listes à tirets `-` et
des backticks simples autour des chemins, symboles et commandes. Ne pas
utiliser de gras avec des doubles astérisques ni imbriquer de blocs de code à
triples backticks.

## En-tête et clauses obligatoires

Dans le même bloc `text`, commencer par `ID | titre`. Ne jamais inclure de
ligne ni de clause de prérequis entre prompts (`Prérequis obligatoires`,
dépendances d'ID ou blocage sur un autre lot en file d'attente) : chaque
prompt doit être autonome et exécutable dans n'importe quel ordre, en
traitant directement ce qui manque ou en avançant sur les parties
indépendantes. Ne pas utiliser de sous-listes indentées ni de mise en gras.

Pour le Format A (prompt « nouveau »), utiliser ces titres dans cet ordre :

- `1. OBJECTIF`
- `2. CONSTATS VÉRIFIÉS`
- `3. PÉRIMÈTRE`
- `4. IMPLÉMENTATION`
- `5. VALIDATION`
- `6. PUBLICATION ET STOP CONDITION`

Pour le Format B (prompt de correction), utiliser ces titres dans cet ordre :

- `1. FICHIERS ET CHANGEMENTS`
- `2. TESTS`
- `3. VALIDATION`
- `4. CLÔTURE`

Les règles ci-dessous s'appliquent aux deux formats. Elles sont détaillées dans
la section `6. PUBLICATION ET STOP CONDITION` du Format A et résumées en 1 à 2
lignes dans `4. CLÔTURE` du Format B (sans recopier le texte de
[AGENTS.md](../../AGENTS.md)).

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
`PROMPT`, `CI_RUN`, `FICHIERS`, `CHECKS` et `LIMITES / ATTENTION_REVUE`. Appliquer
R02 et ne recopier aucun identifiant, lien ou contenu privé dans Git.

## Assertions et limites

Pour les états complexes, écrire les assertions sous la forme `Étant donné /
Quand / Alors`, avec état initial, action et résultat observable. Indiquer les
cas positifs et négatifs pertinents et les commandes exécutables depuis le
répertoire indiqué. Un résultat attendu demeure une attente jusqu'à son
exécution.

Pour `apps/mobile/`, demander `npm run mobile:coverage` en local et la
correction avant publication de tout échec imputable ; pour `apps/web/`, garder
les tests ciblés en local et laisser la suite complète à la CI.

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
