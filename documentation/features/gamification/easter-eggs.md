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

## 2. Structure en deux actes et progression non bloquante

La quête est volontairement construite en **deux actes** :

### Acte I — Les 10 easter eggs
Un joueur peut tomber sur une pièce par hasard avant d’avoir trouvé les précédentes :

- **Aucune numérotation bloquante `1..10`** : les pièces sont identifiées par des symboles ou des repères narratifs plutôt que par un ordre rigide imposé dans l’interface.
- **Découverte hors ordre acceptée** : trouver une pièce avant une autre l’enregistre normalement et ne bloque jamais la suite.
- **Fausse fin / transition** : une fois les **10 easter eggs** trouvés, l’énigme qui paraissait finale ne clôture pas l’aventure ; elle révèle uniquement **l’accès à une URL cachée du domaine** à saisir manuellement.

### Acte II — L’espace caché (tableau de bord final)
- **URL cachée à saisir à la main** : l’énigme de transition de l’acte I donne la clé/adresse de cette page dédiée (sans exposition dans la navigation publique, le sitemap ni `robots.txt`).
- **Point de départ de la véritable énigme finale** : cette page offre un **tableau de bord final plus détaillé** que la vue gamification standard. Elle récompense le joueur sans lui livrer d’indice immédiat dès l’arrivée : c’est le vrai départ de la deuxième partie de la chasse.
- **Bouton d’accès permanent après déblocage** : une fois la page débloquée sur le compte, un **bouton** apparaît dans la section easter eggs de la gamification pour y revenir directement sans ressaisir l’URL.
- **Visite prématurée (`< 10 / 10`)** : un utilisateur authentifié qui découvre cette URL avant d’avoir trouvé les 10 easter eggs voit un message sobre « arrivé trop tôt » (hommage court et attribué à un manga d’aventure, **sans** dévoiler le tableau de bord ni d’indice). Un visiteur **sans compte** ne voit aucune trace de la quête.
- **Hommage narratif accessible à tous** : chaque easter egg porte une courte citation / référence thématique attribuée qui accompagne l’aventure, **sans jamais exiger de connaître l’œuvre référencée** pour résoudre les énigmes.

## 3. Raccordement à la gamification existante

La quête s’appuie sur l’infrastructure gamification existante sans créer de moteur parallèle ni rendre l’XP dépensable :

- **Récompenses XP et badge** :
  - **XP à chaque easter egg trouvé** (montant exact à calibrer côté serveur ; l’XP reste **strictement non dépensable** conformément au contrat CURRENT).
  - **Progression de badge dédiée** qui évolue au fil des découvertes (`1..10`).
  - **XP supplémentaire pour la résolution de l’énigme finale** (le mode de soumission reste à arbitrer : saisie texte, fichier ou autre mécanisme vérifié côté serveur).
- **Système de clés d’indice (distinct de l’XP)** :
  - Des **clés d’enquête** séparées de l’XP peuvent être récupérées puis **consommées** pour débloquer les niveaux d’indices supérieurs (localisation ou énigme finale).
  - **Économie retenue (cible `PLAN`)** :
    - **1 clé gratuite au départ** par compte utilisateur.
    - **Indice de localisation niveau 1 gratuit** lorsqu’une pièce possède un indice de localisation ; les **paliers 2 et 3** consomment des clés.
    - **+1 clé** à chaque easter egg trouvé **sans avoir consommé d’indice** sur cette pièce.
    - **Pistes d’obtention complémentaires** : +1 clé envisagée à chaque passage de niveau utilisateur de la gamification, petits défis annexes dédiés à la chasse aux clés, et autres mécanismes encourageant l’usage du site indépendamment de ce que récompense déjà la gamification (l’étendue exacte du couplage à la gamification générale reste à trancher avant implémentation).
  - Les clés ne sont **ni achetables**, **ni liées à un don**, **ni convertibles en XP** ou en avantage de classement.
  - Leur attribution et leur consommation sont strictement `server-only`, atomiques et idempotentes afin d’aider un utilisateur bloqué tout en valorisant celui qui résout directement et économise ses clés pour la suite.
- **Collection séparée** : sur le même principe que la collection SPOGOMI, les pièces, les clés et la progression d’enquête restent dans une **collection séparée**, **hors `badgeTotal`** et **hors `/sections/leaderboard`** afin de ne pas fausser la comparaison d’engagement terrain.
- **Persistance** : validation et écriture exclusivement côté serveur (`server-only` / `service_role`), de manière idempotente par compte utilisateur.
- **Zéro fuite dans `/api/gamification/me`** : la projection utilisateur ne renvoie que le nombre total cible (`10`), le compteur acquis (`k / 10`), la progression de badge, le solde de clés, les métadonnées neutres des emplacements et les seules pièces déjà découvertes. Les indices de localisation non ouverts et **tous** les indices de l’énigme finale des pièces non trouvées restent absents du JSON initial.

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
  3. un indice pour le prochain (et le rappel du système de clés si applicable).
- **Fenêtre de découverte suivante** : affiche le symbole/nom de la pièce trouvée, un court texte narratif, l’avancement (`k / 10`), le gain XP, la progression de badge associée, le rappel de l’endroit où était la pièce et l’accès à son indice pour l’énigme finale.
- **Zone dédiée dans la gamification (10 emplacements)** : une page/zone rattachée à l’univers gamification explique les règles générales de la quête, affiche le compteur `k / 10` et le solde de clés, et liste les **10 emplacements** :
  - **Emplacement disponible (non trouvé)** : au clic, révèle l’**indice de localisation** (chargé à la demande côté serveur) **lorsque la pièce en possède un** — certains easter eggs peuvent volontairement n’avoir **aucun indice de localisation**. Plusieurs niveaux d’indices successifs peuvent être débloqués en consommant des clés.
  - **Easter egg trouvé** : apparaît comme acquis dans la liste ; au clic, affiche à la fois :
    1. l’**indice pour l’énigme finale** (avec éventuels niveaux supplémentaires déblocables via clés) ;
    2. un **rappel de l’endroit où se trouvait l’easter egg** (les deux informations pouvant servir pour la résolution finale).
  - **Double étiquetage de chaque indice de localisation** (lorsqu’il existe) :
    - **Rapport à l’IA** (indication de fair-play et de difficulté, pas un blocage technique côté client) : *IA trouvera directement* / *IA peut aider* / *IA ne peut pas trouver*.
    - **Terrain de recherche** : *Code GitHub* (piste assumée dans le dépôt public) / *Site Web* (observation et interactions sur l’application) / *Hybride / multi-étapes* (aller-retour entre les deux).
- **Énigme finale et niveaux d’indices** : plusieurs niveaux d’indices progressifs peuvent aussi aider à résoudre l’énigme finale en consommant des clés.
- **Visibilité progressive** : avant la première trouvaille, l’accès à la zone peut rester discret ou sobre afin de préserver la surprise et de ne pas encombrer les parcours terrain.
- **Design system et accessibilité** : grammaire 2D « patch / rosette » cohérente avec [GAMIFICATION_BADGES_VISUAL_DIRECTION.md](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md), compatibilité avec les modes `exhaustif`, `minimaliste` et `sobre`, respect de `prefers-reduced-motion`, navigation clavier complète (`Tab`, `Esc`, gestion du focus) et copie FR/EN chargée depuis le serveur après déblocage. Aucun raccourci caché ne doit perturber les lecteurs d’écran ni la navigation clavier.

## 6. Architecture anti-fuite, sécurité et sobriété de quotas

### Sécurité et anti-fuite

- **Secrets hors dépôt et hors client** : définitions d’énigmes, textes narratifs, indices de localisation (niveaux 1..n), indices finaux, solutions et vérificateurs (hashes/HMAC salés) résident uniquement côté serveur (base `server-only` non lisible par `anon`/`authenticated` et/ou configuration serveur). Les pistes volontairement placées dans le dépôt GitHub public (catégorie *Code GitHub*) ne doivent jamais contenir ni la validation, ni l’indice de l’énigme finale, ni la solution finale.
- **Chargement à la demande et validation serveur bornée** :
  - les indices de localisation ne sont retournés qu’au clic sur un emplacement (et après débit atomique de clé si un niveau supérieur est demandé) ;
  - les indices de l’énigme finale ne sont retournés **qu’après** validation serveur de la pièce ;
  - chaque soumission (découverte, déblocage d’indice par clé, résolution finale) passe par un endpoint authentifié avec validation stricte, idempotence et rate-limit anti-force-brute.
- **Nommage neutre dans le code futur** : éviter les noms de fichiers, routes, classes CSS ou commentaires qui dévoilent les emplacements ou mécanismes non assumés publics.
- **Tests sans spoiler** : les tests unitaires et d’intégration utilisent uniquement des fixtures fictives.
- **Limite assumée** : cette architecture empêche une IA lisant le dépôt public ou un inspecteur réseau passif d’extraire les solutions, clés et indices des pièces classées *IA ne peut pas trouver*. Sur le web, « autoriser ou non l’IA » reste une règle de fair-play affichée (on ne peut pas empêcher techniquement le copier-coller d’un indice dans une IA externe), ni le partage communautaire humain.

### Suivi et transparence des quotas Supabase et Vercel

Les easter eggs et le système de clés ne doivent **pas** être bridés au point de restreindre la créativité : la priorité est de **mesurer, documenter et arbitrer** l’impact réel plutôt que d’interdire par principe. Conformément à la [gouvernance des coûts plateforme](../../operations/platform-cost-governance.md) :

- **Documentation obligatoire par mécanique** : pour **chaque** easter egg et **chaque** mécanisme de clé implémenté, documenter sa consommation attendue (et observée lorsque mesurable) sur :
  - **Supabase** : lectures, écritures, stockage, RPC, éventuels triggers / Realtime / tâches planifiées ;
  - **Vercel** : invocations serverless, poids ajouté au bundle client, bande passante et cache.
- **Vision globale et optimisation** : maintenir une vue consolidée permettant de comparer les coûts cumulés, de repérer les optimisations faciles (ex. suivi local avant appel serveur unique, chargement paresseux, lecture groupée, absence d’appel anonyme) et d’éviter toute dépense accidentelle.
- **Exceptions gourmandes autorisées** : quelques easter eggs plus coûteux en quota peuvent être autorisés **de façon exceptionnelle** lorsqu’ils apportent une vraie valeur créative, à condition que leur coût, leurs bornes et les alternatives étudiées soient explicitement documentés et validés.
- **Rôle d’accompagnement de l’IA** : lors de la conception ou de l’implémentation de chaque pièce, l’agent doit indiquer clairement si la mécanique est légère, modérée ou gourmande, expliquer pourquoi en termes simples, et proposer le meilleur compromis entre effet ludique et quota.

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
- **Étant donné** un utilisateur authentifié ouvrant un emplacement disponible dans la zone dédiée gamification.
- **Quand** il clique sur l’emplacement (et, si un palier supérieur est demandé, dépense une clé disponible).
- **Alors** le serveur renvoie uniquement l’indice de localisation correspondant (avec ses tags IA et terrain de recherche) — ou l’indication qu’aucun indice de localisation n’existe pour cette pièce — sans jamais divulguer l’indice de l’énigme finale ni la solution.
- **Étant donné** un utilisateur consommant une clé sur un palier d’indice déjà débloqué ou en double clic concurrent.
- **Quand** le serveur traite la requête.
- **Alors** la transaction est idempotente et une seule clé au maximum est consommée, sans jamais modifier le solde XP.
- **Étant donné** un utilisateur cliquant sur un easter egg déjà trouvé dans la liste gamification.
- **Quand** la fiche s’ouvre.
- **Alors** elle affiche à la fois l’indice pour l’énigme finale (avec ses éventuels niveaux supérieurs déblocables par clés) et le rappel de l’endroit où se trouvait l’easter egg.
- **Étant donné** un utilisateur trouvant une pièce hors ordre.
- **Quand** le serveur valide cette pièce.
- **Alors** la découverte réussit sans blocage, son XP et son avancée de badge sont enregistrés, un indice vers la suite est restitué et la page d’explication gamification reflète le nouveau compteur `k / 10`.
- **Étant donné** une réponse réseau initiale ou une inspection du dépôt public.
- **Quand** un tiers lit le code source ou la projection initiale de `/api/gamification/me`.
- **Alors** aucune solution, aucun déclencheur privé et aucun indice d’une pièce non découverte ne sont exposés (seules les pistes assumées publiques de la catégorie *Code GitHub* peuvent exister dans le dépôt).
- **Étant donné** un utilisateur authentifié ayant trouvé les 10 easter eggs et résolu l’énigme de transition de l’acte I.
- **Quand** il saisit manuellement l’URL cachée du domaine.
- **Alors** l’acte II est débloqué de manière persistante, le tableau de bord final détaillé s’affiche sans indice spoiler immédiat et un bouton d’accès permanent apparaît dans sa zone easter eggs de la gamification.
- **Étant donné** un utilisateur authentifié n’ayant pas trouvé les 10 easter eggs qui visite l’URL cachée.
- **Quand** la page est chargée côté serveur.
- **Alors** le tableau de bord reste inaccessible et seul le message « arrivé trop tôt » s’affiche (sans indice ni fuite).
- **Étant donné** un visiteur sans compte visitant cette même URL.
- **Quand** la requête est traitée.
- **Alors** l’existence de la quête n’est pas révélée.
- **Étant donné** une nouvelle mécanique d’easter egg ou de clé ajoutée au projet.
- **Quand** elle est conçue ou implémentée.
- **Alors** sa consommation attendue (Supabase et Vercel), son niveau de coût (léger / modéré / gourmand exceptionnel), ses bornes et le compromis retenu sont consignés dans la fiche consolidée de suivi des quotas.
- **Étant donné** une tentative de `git add -f` dans `documentation/features/gamification/easter-eggs-private/`.
- **Quand** `secret-audit.mjs` s’exécute au `pre-commit`, au `pre-push` ou en CI.
- **Alors** le contrôle échoue en `BLOCKING/critical` et empêche la publication dans l’historique Git.

## 9. Arbitrages ouverts avant implémentation

- Fixer les montants d’XP (par easter egg trouvé et pour la résolution de l’énigme finale) ainsi que les seuils de la progression de badge dédiée.
- Préciser le **coût exact en clés** des paliers 2 et 3 (localisation et énigme finale) et arrêter la liste exacte des **petits défis annexes** et autres mécanismes du site donnant des clés (sans contredire les règles `NON_GAMIFIED` et en gardant un coût quota minimal).
- Confirmer définitivement le degré de couplage avec la **gamification générale** (notamment la règle de `+1 clé` à chaque passage de niveau utilisateur : lecture rétroactive ou à partir de l’activation uniquement).
- Fixer quels emplacements n’ont **aucun** indice de localisation et quel nombre de niveaux d’indices (ex. 2 ou 3) est prévu pour les autres et pour l’énigme finale.
- Fixer la distinction affichée pour le tag IA *« trouverait directement »* (déconseillée en fair-play vs explicitement interdite par la charte de jeu) et les règles d’éthique des pistes *Code GitHub*.
- Choisir le mode de soumission et de vérification de la résolution de l’énigme finale (champ texte dans une case, dépôt de fichier, combinaison interactive ou autre).
- Choisir entre un **indice fixe en boucle** (`A → B → … → A`, plus narratif pour la méta-énigme) et un **indice dynamique** vers la prochaine pièce non encore découverte par le joueur.
- Fixer l’URL exacte et la visibilité initiale (discrète avant `1 / 10` ou toujours accessible) de la zone/page d’explication dans la gamification.
- Finaliser localement les 10 énigmes et la méta-énigme dans la documentation privée avant tout développement runtime.

## Références

- [Index des contrats gamification](./README.md)
- [Moteur de gamification](./GAMIFICATION_ENGINE.md)
- [Spécification canonique](../../pages_site/routes/03-cartographie-impact/gamification/gamification-SPEC_CANONIQUE.md)
- [Direction visuelle des badges](../../design-system/GAMIFICATION_BADGES_VISUAL_DIRECTION.md)
