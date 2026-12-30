# Apprendre - S'entraîner

## Fiche canonique

- **Route** : `/learn/s-entrainer`
- **Compatibilité** : `/learn/sentrainer` redirige en `308` vers cette route et conserve les paramètres de quiz (`mode`, `level`, `format`).
- **Fichier(s) source(s)** :
- `apps/web/src/app/learn/s-entrainer/page.tsx`
- `apps/web/data/environmental-quiz-bank.ts` et `apps/web/data/environmental-quiz-bank/` (questions sourcées et sélection des parcours)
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
- Le kit public `/learn/ecole` est le point de préparation distinct de la session : il conserve les deep-links `mode=ecole&level=…&format=…`, exige le choix d'une classe pour lancer, et propose une démo sans classe. Ses quatre vues, fiches et banque de support ne remplacent pas la sélection du moteur. Les réponses scolaires restent en mémoire pendant la séance, sans nom, URL ni persistance scolaire.
- Sélection du piégeage conservée entre choix individuels ; réinitialisation École/Démo préservée. Correction immédiate, explications, reprise et bilan du moteur restent en place.
- **R4 — réception bilingue partielle** : les 14 questions (9 recyclage, 5 IA) réutilisent les modes Tri & sécurité et Données scientifiques. Les intitulés, options, explications, sources et retours pédagogiques sont localisés FR/EN; la même permutation s’applique aux options affichées et canoniques, sans modifier la réponse, les identifiants, unités, conditions ou métadonnées scientifiques. La normalisation conserve `needsReview` et `structure.source`. Le retour de choix unique affiche la réponse sélectionnée dans la langue active. Tests comportementaux ciblés : `22/22 PASS`; Chromium : sélecteur et navigation clavier en EN, dimensions responsive 390 px et 1440 px `PASS`. La capture du flux navigateur d’une erreur R4, de sa source et de sa révision reste `BLOCKED` : budget local d’artefacts dépassé sans contenu inactif supprimable prouvé, puis port 3000 occupé par un serveur existant. Le facteur fournisseur mégots reste une simulation opt-in sous conditions de filière et non vérifiée par ACV indépendante; le proxy 500 L décrit un risque potentiel, pas une économie d’eau.
- Déclenchement E2E : les sources des routes `/learn/comprendre` et `/learn/s-entrainer`, des composants et contrats `components/learn` / `lib/learning`, et des données partagées Vulgarisation sélectionnent le projet public. Les dépendances quiz de `/learn/s-entrainer` sélectionnent aussi `authenticated campaign`; Vulgarisation seule ne le déclenche pas. Push et pull request suivent les mêmes chemins, sans sélectionner la preuve SQL.
- Vérifications E2E : cas de sélection push/PR 15/15 PASS ; `check:github-actions` PASS. Les parcours navigateur public (2/2) et Clerk individuel (avec setup/teardown, 4/4) avaient passé sur le checkout de réception précédent.
- Preuve V8 ciblée exacte : gate canonique PASS pour le candidat publié `5824558ef120d3c3ed85d56d3d05136fae0ea1cc` depuis la base `873287ce1cb5165ae28cb0c994b7e868662ff68f` ; 21 fichiers runtime instrumentés, 135 fichiers de test / 1 084 tests, tous les seuils par fichier PASS. Les 9 sources runtime LEARN conservées sont identiques à celles du commit LEARN `77d46a7b0`. Mesures agrégées : 95,01 % statements, 85,24 % branches, 95,08 % fonctions, 97,39 % lignes. Manifeste et rapports vérifiables dans `artifacts/coverage-publication/5824558ef120d3c3ed85d56d3d05136fae0ea1cc/web/`.
- Le contrôle complémentaire des lignes modifiées reste `NOT_MEASURED` (`LCOV_INCOMPLETE`); les quatre métriques obligatoires V8 par fichier sont PASS. Le gate historique du SHA `77d46a7b0` seul ne passait pas avec sa suite initiale; la preuve du SHA courant utilise les tests comportementaux publiés ensuite et confirme les mêmes blobs runtime LEARN. Le SQL et les autres échecs attribués à leurs chantiers ne sont pas modifiés ici.
- La CI `46208742536` a révélé que le scénario Clerk authentifié n'était pas classifié et que le projet Playwright `local public` divergeait du catalogue. Ces deux contrats sont désormais alignés et couverts par le test de gouvernance et les scénarios Playwright, sans retirer de scénario ni modifier l'authentification. Les échecs Reports, SQL et consommateurs de couverture restent attribués à leurs lots.




## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
