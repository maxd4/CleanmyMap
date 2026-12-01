# Apprendre - Bonnes pratiques

## Fiche canonique

- **Route** : `/learn/bonnes-pratiques`
- **Fichier source** : `apps/web/src/app/learn/bonnes-pratiques/page.tsx`
- **Sous-composants clés** :
  - `apps/web/src/components/learn/learn-practice-theme-tabs.tsx`
  - `apps/web/src/components/learn/learn-national-context-section.tsx`
  - `apps/web/src/components/learn/learn-numerique-theme-panel.tsx`
  - `apps/web/src/lib/learning/practice/numerique.ts`
  - `apps/web/src/components/learn/learn-tri-context-section.tsx`
  - `apps/web/src/components/learn/learn-behavior-awareness-section.tsx`
  - `apps/web/src/components/learn/learn-gestes-propres-campaign-section.tsx`
  - `apps/web/src/components/learn/learn-gestes-propres-barometer.tsx`
  - `apps/web/src/components/learn/learn-gestes-propres-myths-section.tsx`
  - `apps/web/src/components/learn/learn-gestes-propres-insights-section.tsx`
- **Type fonctionnel** : page éducative
- **Famille / bloc fonctionnel** : Apprendre
- **Palette attendue** : famille Apprendre, canvas neutre, surfaces jaune/orange clair depuis le registre partagé ; couleurs sémantiques inchangées.
- **Structure visible actuelle** :
  - encadré pédagogique `#plogging`, bilingue, accessible depuis le formulaire ; collecte facultative, consigne de ne pas ramasser en courant, déchets dangereux à laisser et mesures déclarées uniquement si réellement constatées
  - chapeau court dans `PageHeader`
  - 4 onglets accessibles
  - `Bien trier`, `Composter`, `Éviter les déchets abandonnés`
  - `Sobriété numérique`, avec un tutoriel Gmail court et actionnable
  - guides et actions en premier ; exemples de filières réelles pour le tri, équilibre et diagnostic de compost, situations de campagne uniques pour les déchets abandonnés
  - 3 règles essentielles maximum
  - guides essentiels avant les contenus éditoriaux
  - bloc `Campagne à la une` dans le troisième thème
  - bloc `Contexte national` dans le thème `reduire`, avec quatre repères projetés depuis les owners Gestes Propres et les limites d'interprétation visibles
  - séparation explicite entre contexte national déclaratif et données CleanMyMap ; aucun calcul d'impact de plateforme n'est dérivé de ces enquêtes
  - méthodologies et indicateurs détaillés conservés dans un accordéon replié, sans duplication des sources canoniques
  - bloc `Action collective` avec trois CTA vers les actions disponibles
  - accordéon unique pour les détails complémentaires
  - libellé et description de l’accordéon Gestes Propres disponibles en français et en anglais
  - pour la sobriété numérique : tutoriel en premier ; faits et estimations/équivalences séparés, calculs dimensionnellement cohérents ; sources et méthode secondaires et repliées
  - contexte de tri uniquement dans `tri` ; ressources transversales repliées après le panneau actif, sans doublon des deux éclairages du tri
  - ancres `guides-courts` et `ressources-utiles` et paramètres `theme` conservés
- **Hiérarchie UX** : l'essentiel reste visible en premier, les compléments passent en accordéons fermés par défaut.
- **Sources secondaires** : ADEME, Gestes Propres, ministère
- **Baromètre IFOP × Gestes Propres** : données déclaratives, 2 001 répondants, septembre 2025 ; le PDF de référence versionné et servi par l'application se trouve uniquement dans `apps/web/public/learn/bonnes-pratiques/gestespropres-Barometre_2025.pdf`.
- **Étude IFOP sur les dépôts** : enquête menée en 2024, volet quantitatif auprès de 2 003 personnes et volet qualitatif dans quatre villes ; le PDF de référence versionné et servi par l'application se trouve uniquement dans `apps/web/public/learn/bonnes-pratiques/gestesprorpe-ifop-depots.pdf`.
- **Owners de données** : les repères courts et les indicateurs détaillés restent alimentés par `apps/web/src/lib/learning/gestes-propres/gestes-propres-barometer.ts` et `apps/web/src/lib/learning/gestes-propres/ifop-depots-study.ts`; la page ne restaure pas l'ancien composant national ni ses constantes non sourcées.
- **Limites affichées** : ces enquêtes décrivent des déclarations, perceptions et leviers ; elles ne mesurent ni un taux réel de dépôts, ni un changement de comportement, ni un impact physique des déchets.
- **Validation éditoriale** : les contenus Gestes Propres et IFOP suivent le contrat `documentation/architecture/content-validation.md` avant publication. Les faits, estimations et recommandations sont conservés dans des collections séparées.
- **Sobriété numérique** : les procédures Gmail s’appuient sur l’aide Google. Le chemin principal est `Plus > Gérer les abonnements`; le raccourci `/#sub` est seulement proposé comme possibilité, car la fonctionnalité est déployée progressivement, avec le fallback `ouvrir un e-mail > Se désabonner`.
- **Facteurs d’impact** : `3,74 gCO₂e` par spam non lu, `0,24 gCO₂e` pour `1 Go` stocké pendant un an et `170 gCO₂e/km` pour une voiture thermique moyenne essence sont repris des pages Impact CO₂ citant la Base Empreinte ADEME. Les équivalences sont dérivées par calcul : `1 000 futurs spams évités ≈ 22 km` et `100 Go stockés pendant un an ≈ 0,14 km`.
- **Limite d’interprétation** : supprimer un mail déjà reçu n’annule pas les émissions de sa transmission ; le levier prioritaire est d’éviter les futurs envois. L’équivalence de 22 km ne doit jamais être présentée comme une économie obtenue en supprimant 1 000 spams déjà reçus.
- **Navigation** : accès aux routes existantes maintenu ; libellés conformes à leur fonction (carte des actions et signalements, création de collecte). Le guide des biodéchets et les solutions bouteille/meuble pointent vers les ressources ADEME adaptées plutôt que vers une carte de nettoyage. Les sources ADEME du tri et du compost sont accessibles depuis les exemples.
- **Surfaces intégrées** : le parcours commun `LearnBlockJourneySection` et
  les ressources différées de `learn-ressources-client.tsx` sont des blocs
  consommés par les pages Apprendre ; le parcours commun est rendu sur
  `bonnes-pratiques`, `comprendre` et `sentrainer`, tandis que les ressources
  sont intégrées aux panneaux de lecture. Ils ne créent pas de route autonome.
- **Priorité de correction** : moyenne

## Références legacy

- Référence legacy non versionnée dans le dépôt actuel ; consulter les documents canoniques de cette page et ne pas recréer l'ancien chemin.

## Notes d'audit

- Cette fiche reste la source de vérité canonique pour la page.
- La campagne Gestes Propres est traitée comme contenu éditorial secondaire, sans duplication des guides actionnables.
- Les visuels autorisés restent exclus tant qu'aucune preuve d'autorisation explicite n'est documentée.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ne sont plus la référence principale.
