# Domaine Learning

Ce dossier contient les modules de domaine, contrats et règles partagées par les surfaces Learning. Il ne dépend pas des composants React de `apps/web/src/components/learn/`.

## Organisation

- `quiz/` regroupe les contrats génériques, la logique pédagogique partagée, la taxonomy, la sélection, la progression, les audits et les tests du Quiz.
- `quiz/school/` regroupe la capacité École : niveaux `6e | 5e | 4e | 3e`, formats scolaires, éligibilité, tracks internes, kit, activités, évaluation pré/post, bilan collectif, registre territorial et tests associés. Voir son [README](quiz/school/README.md).
- `gestes-propres/` regroupe les données éditoriales et validations de la capacité Gestes Propres.
- `policies/` porte les registres éditoriaux de politiques publiques. Le module
  `presidential-environmental-corpus.ts` est un corpus préparatoire séparé du
  registre des décisions juridiques : il conserve les candidatures officielles
  2012, 2017 et 2022, une structure 2027 vide, les engagements à vérifier et
  leur provenance. Le corpus 2022 conserve les pages et liens directs des PDF
  CNCCEP pour les sept candidatures dépouillées, sans compléter les cinq
  candidatures restantes. La page `/learn/comprendre` n'en projette
  publiquement que les candidatures officielles et les engagements validés. La
  comparaison historique propose le même corpus par thème ou candidature, avec
  un filtre de niveau de documentation ; le statut de suivi reste
  `not_documented` tant qu’aucune preuve propre n’établit une réalisation, une
  modification, un abandon ou une mise en œuvre. Le millésime 2027 reste vide,
  sans candidature officielle ni politique préremplie.
- `practice/themes.ts` contient le contrat neutre et l'ordre des thèmes de pratique.
- Les autres fichiers à la racine portent les primitives Learning transverses, le progrès global, les ressources, le compost ou les ordres de grandeur lorsqu'ils ne forment pas une famille plus étroite.

## Banque Quiz — une donnée canonique, deux niveaux de fichiers

`apps/web/data/environmental-quiz-bank.ts` est **l'assembleur public** et le propriétaire de l'ordre déterministe des questions. Les sources thématiques éditables vivent dans `apps/web/data/environmental-quiz-bank/` ; les éditer à leur emplacement de responsabilité, pas en dupliquant leur contenu dans l'assembleur. Les types, sélection, validation, SRS et moteur restent sous `src/lib/learning/quiz/`. Les composants React ne sont pas un second moteur de Quiz.

Pour une évolution de contenu, vérifier les IDs, la cohérence de l'assemblage, la source scientifique et les tests de banque/qualité pertinents. Ne pas inventer de quantité totale de questions à partir d'un ancien snapshot documentaire.

## Dates de révision Quiz

Le résumé et la session n'affichent pas les dates d'initialisation des
questions jamais travaillées comme des révisions programmées. Une date
invalide d'une question déjà travaillée la laisse à revoir, sans inventer
une échéance ni la présenter comme maîtrisée. Le tri utilise le temps de
référence de la session lorsque l'échéance est illisible. Ces règles de
lecture ne modifient ni les statistiques enregistrées ni les intervalles SRS.

## Direction des dépendances

Les composants de `apps/web/src/components/learn/` peuvent consommer les modules de ce dossier. L'inverse est interdit : aucun module sous `lib/learning/` ne doit importer `components/learn/`, par alias ou par chemin relatif.

Le domaine Quiz est distinct de son UI : les règles et contrats génériques vivent dans `quiz/`, les règles propres à École dans `quiz/school/`, tandis que la composition React vit dans `apps/web/src/components/learn/quiz/`.

La banque de questions reste à son emplacement de données explicite : `apps/web/data/environmental-quiz-bank.ts`. Elle doit dépendre uniquement des contrats et de la logique du domaine Learning.

## Règles de placement futures

Ajouter dans `quiz/` toute nouvelle règle, contrat, taxonomy, sélection, progression, audit ou test générique qui appartient au Quiz. Ajouter dans `quiz/school/` ce qui est purement scolaire et dans `components/learn/quiz/` uniquement la composition React et les éléments de rendu Quiz. Créer un sous-dossier seulement pour une capacité cohérente, pas pour isoler un fichier unique sans frontière claire.
