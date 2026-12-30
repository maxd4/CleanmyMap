# Quête d’enquête — Easter eggs

> **Statut documentaire : `PLAN`.** Aucun runtime, route API, migration SQL ni composant UI n’est implémenté à ce stade.

> **Version publique tronquée.** Ce document décrit uniquement les décisions produit, l’architecture de sécurité, le contrat gamification et le cadre UI. Il ne contient **aucun** emplacement réel, déclencheur, texte d’indice, solution ni méta-énigme. La documentation privée complète reste exclusivement en local et est bloquée hors de Git.

## 1. Objectif et philosophie

Introduire sur le site Web CleanMyMap une **quête d’enquête optionnelle** inspirée d’une investigation de type Sherlock Holmes, reliée de manière sobre à la gamification existante :

- **Volume cible** : **10** easter eggs pour la première saison (`N = 10`).
- **Mélange de découverte** : une partie est volontairement trouvable par hasard lors d’un usage normal (pour donner envie de partir à la chasse), tandis que les autres sont réellement cachés et exigent observation et recoupement.
- **Un indice par découverte** : chaque easter egg trouvé délivre au moins **un indice** pointant vers la suite de l’enquête.
- **Résistance aux IA lisant le dépôt public** : aucun indice, déclencheur, réponse ni libellé spoiler ne doit figurer dans Git, le bundle client, les clés de traduction i18n, les tests ou les réponses d’API avant déblocage légitime.
- **Non compétitive et secondaire** : la quête reste un bonus de curiosité. Elle ne remplace ni ne déforme l’impact environnemental, les droits AuthZ ni le classement citoyen.

## 2. Ordre de découverte et progression non bloquante

Un joueur peut tomber sur une pièce par hasard avant d’avoir trouvé les précédentes :

- **Aucune numérotation bloquante `1..10`** : les pièces sont identifiées par des symboles ou des repères narratifs plutôt que par un ordre rigide imposé dans l’interface.
- **Découverte hors ordre acceptée** : trouver une pièce avant une autre l’enregistre normalement et ne bloque jamais la suite.
- **Méta-énigme / signification symbolique** : l’ordre logique (boucle `A → B → … → A`) et/ou un fragment associé à chaque pièce peuvent porter un sens caché ou un méta-indice final.

## 3. Raccordement à la gamification existante

La quête s’appuie sur l’infrastructure gamification existante sans créer de moteur parallèle ni de nouvelle monnaie :

- **Récompenses XP et badge** :
  - **XP à chaque easter egg trouvé** (montant exact à calibrer côté serveur).
  - **Progression de badge dédiée** qui évolue au fil des découvertes (`1..10`).
  - **XP supplémentaire pour la résolution de l’énigme finale** (le mode de soumission reste à arbitrer : saisie texte, fichier ou autre mécanisme vérifié côté serveur).
- **Collection séparée** : sur le même principe que la collection SPOGOMI, les pièces et la progression d’enquête restent dans une **collection séparée**, **hors `badgeTotal`** et **hors `/sections/leaderboard`** afin de ne pas fausser la comparaison d’engagement terrain.
- **Persistance** : validation et écriture exclusivement côté serveur (`server-only` / `service_role`), de manière idempotente par compte utilisateur.
- **Zéro fuite dans `/api/gamification/me`** : la projection utilisateur ne renvoie que le nombre total cible (`10`), le compteur acquis (`k / 10`), la progression de badge et les seules pièces déjà découvertes. Les pièces non trouvées ne sont jamais détaillées dans le JSON réseau.

## 4. Visibilité, accès et règles d’apparition

- **Invisibilité totale hors compte utilisateur** : pour un visiteur non connecté, la quête et les easter eggs sont strictement invisibles (aucune UI, aucun déclencheur actif, aucun indice et aucune invite à se connecter).
- **Accessibilité par rôle** : les easter eggs doivent rester placés sur des surfaces accessibles avec un niveau équivalent à **bénévole**, à l’exception de quelques emplacements possibles dans des parcours permettant d’acquérir un équivalent de rôle admin ou élu (sans réserver la quête à des comptes privilégiés préexistants).
- **Répartition privée des surfaces** : la liste des pages et rubriques ciblées est conservée exclusivement dans la documentation privée locale afin de ne pas faciliter la découverte automatisée.
- **Règles de déclenchement non immédiates** : un easter egg ne doit :
  1. **pas** apparaître à chaque ouverture de la page ;
  2. **pas** apparaître lors de la **première** action effectuée sur la page ;
  3. **pas** se trouver à un endroit visible par défaut dès l’ouverture de la page.

## 5. Parcours et UI prévus

- **Fenêtre de première découverte** : au **premier** easter egg trouvé (quel qu’il soit), une fenêtre simple présente :
  1. à quoi sert cette quête (curiosité optionnelle, sans obligation ni impact sur les droits) ;
  2. combien d’easter eggs il y a à récolter (`1 / 10`) ;
  3. un indice pour le prochain.
- **Fenêtre de découverte suivante** : affiche le symbole/nom de la pièce trouvée, un court texte narratif, l’avancement (`k / 10`), le gain XP et la progression de badge associée, ainsi que son indice (re-consultable après fermeture).
- **Page d’explication dédiée dans la gamification** : une page rattachée à l’univers gamification explique les règles générales de la quête, son caractère optionnel et non compétitif, la progression (`k / 10`) et permet de retrouver les pièces déjà découvertes ainsi que leurs indices déjà obtenus. Les pièces non trouvées restent muettes (sans titre, lieu ni indice spoiler).
- **Visibilité progressive** : avant la première trouvaille, l’accès peut rester discret afin de préserver la surprise et de ne pas encombrer les parcours terrain.
- **Design system et accessibilité** : grammaire 2D « patch / rosette » cohérente avec [GAMIFICATION_BADGES_VISUAL_DIRECTION.md](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md), compatibilité avec les modes `exhaustif`, `minimaliste` et `sobre`, respect de `prefers-reduced-motion`, navigation clavier complète (`Tab`, `Esc`, gestion du focus) et copie FR/EN chargée depuis le serveur après déblocage. Aucun raccourci caché ne doit perturber les lecteurs d’écran ni la navigation clavier.

## 6. Architecture anti-fuite et sécurité

- **Secrets hors dépôt et hors client** : définitions d’énigmes, textes narratifs, indices, solutions et vérificateurs (hashes/HMAC salés) résident uniquement côté serveur (base `server-only` non lisible par `anon`/`authenticated` et/ou configuration serveur).
- **Validation serveur bornée** : chaque soumission passe par un endpoint dédié avec authentification, validation stricte et rate-limit anti-force-brute.
- **Nommage neutre dans le code futur** : éviter les noms de fichiers, routes, classes CSS ou commentaires qui dévoilent les emplacements ou mécanismes.
- **Tests sans spoiler** : les tests unitaires et d’intégration utilisent uniquement des fixtures fictives.
- **Limite assumée** : cette architecture empêche une IA lisant le dépôt public ou un inspecteur réseau passif d’extraire les solutions et indices. Elle ne peut pas empêcher définitivement le partage communautaire humain ni l’exploration manuelle du site publié.

## 7. Séparation documentation publique / privée

- **Documentation publique (présente fiche, versionnée)** : décisions produit, architecture de sécurité, contrat gamification et exigences UI, sans aucun secret, surface cible ni indice réel.
- **Documentation privée (locale uniquement, jamais commitée)** : conservée dans le dossier pertinent du projet `documentation/features/gamification/easter-eggs-private/`.
  - Ce dossier est **ignoré par Git** dans `.gitignore`.
  - Il est en plus **bloqué en `critical / BLOCKING`** par `scripts/checks/secret-audit.mjs` sur tous les scopes (`staged`, `ref`, `candidate` / `pre-push`, `worktree` si suivi), y compris en cas de `git add -f`, quelle que soit l’extension du fichier et sans possibilité de contournement par allowlist.
  - Il accueille l’inventaire détaillé des 10 pièces, leurs surfaces obligatoires, emplacements, déclencheurs, indices FR/EN, méta-énigme et checklist de vérification manuelle.

## 8. Critères d’acceptation du futur lot d’implémentation

- **Étant donné** un visiteur sans compte utilisateur.
- **Quand** il navigue ou interagit sur le site.
- **Alors** aucun easter egg, aucun indice et aucune UI de quête ne sont visibles ni déclenchés.
- **Étant donné** un utilisateur authentifié découvrant son tout premier easter egg (peu importe lequel parmi les 10).
- **Quand** le serveur valide la découverte.
- **Alors** la découverte est persistée idempotemment avec son XP et l’avancement de sa progression de badge, la fenêtre de présentation simple s’ouvre avec le rôle de la quête, le total `1 / 10` et un indice pour la suite, sans modifier `badgeTotal` ni le leaderboard.
- **Étant donné** un utilisateur effectuant la première action sur une page ou ouvrant une page par défaut.
- **Quand** il n’a pas satisfait la condition différée ou non immédiate.
- **Alors** l’easter egg n’apparaît pas.
- **Étant donné** un utilisateur trouvant une pièce hors ordre.
- **Quand** le serveur valide cette pièce.
- **Alors** la découverte réussit sans blocage, son XP et son avancée de badge sont enregistrés, un indice vers la suite est restitué et la page d’explication gamification reflète le nouveau compteur `k / 10`.
- **Étant donné** une réponse réseau ou une inspection du dépôt public.
- **Quand** un tiers lit le code source ou la projection de `/api/gamification/me`.
- **Alors** aucune solution, aucun déclencheur, aucune surface cible et aucun indice d’une pièce non découverte ne sont exposés.
- **Étant donné** une tentative de `git add -f` dans `documentation/features/gamification/easter-eggs-private/`.
- **Quand** `secret-audit.mjs` s’exécute au `pre-commit`, au `pre-push` ou en CI.
- **Alors** le contrôle échoue en `BLOCKING/critical` et empêche la publication dans l’historique Git.

## 9. Arbitrages ouverts avant implémentation

- Fixer les montants d’XP (par easter egg trouvé et pour la résolution de l’énigme finale) ainsi que les seuils de la progression de badge dédiée.
- Choisir le mode de soumission et de vérification de la résolution de l’énigme finale (champ texte dans une case, dépôt de fichier, ou autre).
- Choisir entre un **indice fixe en boucle** (`A → B → … → A`, plus narratif pour la méta-énigme) et un **indice dynamique** vers la prochaine pièce non encore découverte par le joueur.
- Fixer l’URL exacte et la visibilité initiale (discrète avant `1 / 10` ou toujours accessible) de la page d’explication dans la gamification.
- Finaliser localement les 10 énigmes et la méta-énigme dans la documentation privée avant tout développement runtime.

## Références

- [Index des contrats gamification](./README.md)
- [Moteur de gamification](./GAMIFICATION_ENGINE.md)
- [Spécification canonique](../../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md)
- [Direction visuelle des badges](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md)
