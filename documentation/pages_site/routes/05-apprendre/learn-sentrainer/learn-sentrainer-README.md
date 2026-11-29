# Apprendre - S'entraîner

## Fiche canonique

- **Route** : `/learn/sentrainer`
- **Fichier(s) source(s)** :
- `apps/web/src/app/learn/sentrainer/page.tsx`
- **Type fonctionnel** : page éducative
- **Famille / bloc fonctionnel** : Apprendre (bloc)
- **Statut** : public
- **Contexte nécessaire** : Aucun
- **Objectif utilisateur principal** : Ancrer les notions par des sessions courtes, des questions mélangées et un retour immédiat.
- **Action principale attendue** : Lancer le quiz, répondre aux questions et consulter les explications.
- **Palette attendue** : famille Apprendre via les tokens canoniques issus de LEARN-1, canvas neutre, surfaces jaune/orange clair.
- **Scope** : quiz au premier plan, quatre onglets d'accès (Quiz individuel, Ma progression, Mode École, Démo rapide). Le quiz individuel présente les sept parcours du registre, le niveau de piégeage conservé à la sélection et les tailles maximales du moteur. La progression repose sur le snapshot existant, sans données fictives ; le mode École conserve les niveaux 6e à 3e, les deux formats et le mode collectif ; la démo reste sans enregistrement de progression. Les onglets d'accès ne s'affichent pas pendant une session. Les entrées URL et le suivi de visite restent inchangés.
- **Publication** : runtime LEARN-2 publié dans `1d81caeaa` ; le candidat `01-sentrainer.patch` est consommé et retiré. Les contrats de catalogue et de configuration Playwright sont alignés dans `72b3eaf2c`.
- **Contrat de couleurs** : registre de famille et primitives canoniques ; rendu responsive vérifié à 390 px et 1440 px, en exhaustif/minimaliste/sobre. Les contrôles de contraste globaux restent ceux du registre Apprendre.
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : faible à moyen : le jaune doit rester lisible sans devenir pâle sur fond clair.
- **Organisation** : un seul titre de page, quiz pleine largeur, navigation secondaire compacte après le quiz. États de chargement et absence de progression explicites.
- **Textes à conserver** :
- Titre de module
- résumés
- ressources
- CTA d'apprentissage
- **Textes à réduire ou supprimer** :
- Paragraphes introductifs trop longs
- double explication
- bulle d'orientation inutile
- **Bulles / cartes / contextes trop nombreux** : Le contenu pédagogique peut rapidement s'alourdir si l'on empile des encarts d'aide.
- **Composants UI concernés** :
- Cards pédagogiques
- chapitres
- ressources
- CTA
- navigation secondaire
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## État CURRENT — réception LEARN-2

- Quatre onglets accessibles au clavier ; quiz pleine largeur, ancre `#quiz-architecture` conservée et navigation secondaire après le quiz.
- Le parcours individuel affiche seulement le niveau contenu dans le snapshot réel. L'état vide est explicite ; aucun résumé de progression fictif. Les sessions terminées mettent à jour la progression individuelle et celle-ci est relue après rechargement.
- École conserve niveaux, mode collectif et formats Quiz 30 min / Atelier 60 min. École et démo n'enregistrent pas de progression personnelle ; la démo atteint son bilan et peut être reprise.
- Sélection du piégeage conservée entre choix individuels ; réinitialisation École/Démo préservée. Correction immédiate, explications, reprise et bilan du moteur restent en place.
- Contrôles exécutés sur le checkout courant : Vitest ciblé 20 fichiers / 62 tests PASS ; E2E public 2/2 PASS (démo, quatre vues, clavier, 30/60, collectif, FR/EN, trois modes, responsive) ; E2E Clerk individuel authentifié PASS, progression persistée puis relue (avec setup/teardown Clerk) ; test de gouvernance catalogue/configuration 14/14 PASS ; typecheck Web PASS ; ESLint ciblé PASS.
- Mesure V8 ciblée sur les 9 fichiers runtime conservés du patch : 21 fichiers / 64 tests PASS ; agrégat 97,11 % statements, 91,35 % branches, 95,50 % fonctions, 98,14 % lignes ; chaque fichier dépasse les seuils Apprendre (70 % sur les quatre métriques). Cette mesure locale n'est pas le manifeste de gate lié au candidat SHA exact, non réexécuté pour le runtime déjà publié. Les documents specs non attribués sont toujours présents dans le worktree et doivent rester préservés.
- La CI `46208742536` a révélé que le scénario Clerk authentifié n'était pas classifié et que le projet Playwright `local public` divergeait du catalogue. Ces deux contrats sont désormais alignés et couverts par le test de gouvernance et les scénarios Playwright, sans retirer de scénario ni modifier l'authentification. Les échecs Reports, SQL et consommateurs de couverture restent attribués à leurs lots.




## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
