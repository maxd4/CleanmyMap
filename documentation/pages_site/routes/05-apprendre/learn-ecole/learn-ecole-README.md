# École et ateliers pédagogiques

```capture-plan
{"sessionProfile":"anonymous","sessionRequirement":"anonymous public access","views":[{"id":"launch","kind":"tab","query":{},"anchor":"#choisir-niveau","expectedRole":"anonymous","dom":{"selector":"[role=\"tab\"][id=\"choisir-niveau\"][aria-selected=\"true\"]","text":"Lancer une séance"}},{"id":"prepare","kind":"tab","query":{},"anchor":"#fiche-enseignant","expectedRole":"anonymous","dom":{"selector":"[role=\"tab\"][id=\"fiche-enseignant\"][aria-selected=\"true\"]","text":"Préparer la séance"}},{"id":"student-sheet","kind":"tab","query":{},"anchor":"#fiche-eleve","expectedRole":"anonymous","dom":{"selector":"[role=\"tab\"][id=\"fiche-eleve\"][aria-selected=\"true\"]","text":"Fiche élève"}},{"id":"question-bank","kind":"tab","query":{},"anchor":"#banque-questions","expectedRole":"anonymous","dom":{"selector":"[role=\"tab\"][id=\"banque-questions\"][aria-selected=\"true\"]","text":"Banque de questions"}}]}
```

Vitrine publique du volet pédagogique CleanMyMap. Elle présente une vingtaine d'ateliers de sensibilisation en cours de conception pour les établissements scolaires, les enseignants et les élèves, ainsi que leur articulation avec les cleanwalks avant ou après l'action terrain. Les ateliers visent à permettre aux élèves de s'approprier les principes du développement durable. Le contact général existant `/contact` est la modalité d'échange pour les établissements intéressés ; la page ne propose pas de réservation.

Les visiteurs accèdent à cette page depuis la carte « Volet pédagogique » de la section homepage « L'union fait la force » et depuis le bloc « Apprendre » du ruban de navigation. Ces liens pointent vers la page publique sans modifier ses modalités de contact ni le fonctionnement du kit numérique collectif existant.

Le kit numérique collectif « Mode École » existant reste accessible sur cette page, sous la présentation des ateliers en conception. Ses fonctionnalités et son contrat restent distincts du programme d'ateliers physiques. Le [catalogue Mode Ateliers](../learn-ateliers/learn-ateliers-README.md) est accessible depuis cette page ; aucune date de finalisation ou disponibilité des nouveaux parcours n'est annoncée.

## Route

```txt
/learn/ecole
```

## Statut

- accès : public ;
- famille : Apprendre ;
- palette : famille Apprendre, surfaces jaune/orange clair via le registre partagé, canvas neutre ;
- type : page éducative ;
- source principale : `apps/web/src/app/learn/ecole/page.tsx`.

## Rôle

La page sert de point d’entrée public pour une séance adaptée au niveau choisi entre la 6e et la 3e. Le professeur choisit ensuite le format `quiz-30` ou `atelier-60`.

Elle permet de :

- choisir un niveau de 6e, 5e, 4e ou 3e avant de lancer le mode École ;
- choisir un format : `quiz-30` pour le quiz collectif court ou `atelier-60` pour `pré-quiz 15 min → atelier 30 min → post-quiz 15 min` ;
- voir, après le choix du niveau, les repères de durée, de matériel minimal et
  de fonctionnement collectif avant de lancer la séance ;
- dérouler automatiquement, dans les 30 minutes d’atelier, une progression
  d’éco-citoyenneté : définition, habitudes utiles, activité scientifique ou
  calcul, changement d’échelle jusqu’au territoire, puis action concrète à
  retenir ;
- lancer une séance publique de 15 questions réparties automatiquement entre les catégories internes ;
- pour `atelier-60`, mesurer localement 8 concepts avant puis les mêmes 8
  concepts après. Les deux situations de transfert supplémentaires produisent
  un indicateur séparé et ne modifient pas la progression conceptuelle ;
- sélectionner une banque unique où chaque question déclare ses niveaux éligibles, sa difficulté et les compétences mobilisées ;
- préparer une séance collective ;
- consulter une fiche enseignant ;
- utiliser une fiche élève ;
- ouvrir ensuite, si nécessaire, les détails de la banque de questions ;
- conserver un fonctionnement sans compte professeur, sans compte élève, sans nom d’élève et sans donnée personnelle.

## Organisation de la page

Quatre onglets : Lancer une séance (par défaut), Préparer la séance, Fiche élève, Banque de questions. Les ancres historiques `#choisir-niveau`, `#fiche-enseignant`, `#fiche-eleve` sélectionnent le panneau correspondant ; `#banque-questions` ouvre le support. Le clavier utilise flèches, Home et End. Le choix de classe et de format reste en mémoire lors du changement d'onglet. Le lancement exige une classe et conserve les URL existantes. Le format et les repères matériels sont visibles avant lancement. La fiche élève est à compléter sur papier, sans saisie nominative sur le site.

Le support enseignant `QUIZ_SCHOOL_KIT_BANK` est distinct de la banque du moteur : ses questions et corrigés sont regroupés en quatre thèmes, sans sélection de track pour la séance. Le total et les statuts de revue sont dérivés du support. Les questions à vérifier sont explicitement identifiées et ne sont pas proposées par le moteur public. Le texte original de ce support est en français ; les commandes et fiches de préparation sont localisées en FR/EN. Les corrigés sont réservés à la consultation du support, à ne pas projeter pendant le vote.

## Repères actuels

```txt
Public visé : 6e | 5e | 4e | 3e
Formats : quiz-30 | atelier-60
Durée cible : 30 min ou 60 min
Questions par séance : 15 pour `quiz-30` ; 8 avant et 10 après pour `atelier-60`
Diversification interne : 4 catégories
Compte professeur ou élève : non requis
```

Ces valeurs viennent du code actuel et doivent être mises à jour si le contrat change.

## CTA principaux

```txt
/learn/s-entrainer?mode=ecole&level=6e&format=quiz-30
/learn/s-entrainer?mode=ecole&level=5e&format=quiz-30
/learn/s-entrainer?mode=ecole&level=4e&format=quiz-30
/learn/s-entrainer?mode=ecole&level=3e&format=quiz-30
/learn/s-entrainer?mode=ecole&level=4e&format=atelier-60
/learn/s-entrainer?mode=demo
```

Le lien de retour du kit utilise `/learn/bonnes-pratiques`, la page publique
canonique correspondante. Les ressources différées restent des blocs intégrés
aux pages d’apprentissage ; `/learn/ressources` n’est pas une destination
autonome du Mode École.

`level` est borné au contrat canonique `QuizSchoolLevel`. Une valeur absente ou
invalide retombe sur `4e` pour préserver les anciens liens École ; le paramètre
`track` reste accepté pour compatibilité mais ne constitue plus un choix public.
`format` est borné au contrat `QuizSchoolFormat`; une valeur absente ou invalide
retombe sur `quiz-30`. Les réponses ne sont jamais encodées dans l’URL.

Pour `atelier-60`, l’état de phase et les réponses collectives restent
uniquement en mémoire dans le navigateur : pré-quiz, séquence pédagogique,
post-quiz puis bilan. Aucun nom, compte, classe nominative ou classement n’est
nécessaire.

## Liaison avec une action scolaire

Une action peut réutiliser cette page comme préparation pédagogique avant le
terrain : le formulaire conserve le même lien `/learn/ecole` et les formats
`quiz-30` / `atelier-60`. Le quiz, l’atelier, leurs réponses et leurs résultats
restent collectifs et en mémoire ; ils ne déclenchent aucune reconnaissance.

Pendant l’action, les élèves sont encadrés sur les déchets ordinaires. Les
adultes prennent en charge les mégots, objets dangereux et situations à risque,
avec gants, pinces et sacs adaptés. Le bilan distingue personnes présentes et
unités opérationnelles, conserve les catégories et mesures réellement saisies,
et laisse toute valeur absente inconnue.

La reconnaissance non compétitive est portée par l’action, pas par un compte
élève. Elle exige une confirmation scolaire explicite par le créateur ou un
organisateur canonique autorisé, une action approuvée, finalisée, publiée,
visible et publique, puis les preuves propres à chaque jalon. La composition
de participants projetée dans l’attestation vient des colonnes typées finales
`children_count`, `adult_count` et `retired_count` lorsqu’elles sont complètes
et cohérentes. Les métadonnées `[cmm-meta]` restent une compatibilité de
lecture réservée aux historiques dont ces colonnes sont absentes ; une donnée
typée absente, incomplète ou incohérente reste inconnue. La prévision de
préparation n’est jamais utilisée comme mesure finale. Une correction, un rejet, une annulation, une dépublication,
un masquage, une privatisation ou une reclassification désactive la projection
sans supprimer sa trace d’invalidation. L’attestation est descriptive et ne
constitue pas une certification officielle de l’Éducation nationale ; la
présence structurée d’un organisateur ne vaut pas vérification externe.

## Fichiers liés

- `learn-ecole-objectifs-non-pertinents.md`

## Code principal

```txt
apps/web/src/app/learn/ecole/page.tsx
apps/web/src/components/learn/quiz/quiz-school-kit-page.tsx
apps/web/src/components/learn/quiz/school/quiz-school-level-launcher.tsx
apps/web/src/components/learn/quiz/school/quiz-school-picker.tsx
apps/web/src/components/learn/quiz/school/quiz-school-session-guide.tsx
apps/web/src/components/learn/quiz/school/quiz-school-bank-section.tsx
apps/web/src/components/learn/quiz/school/quiz-school-workshop-session.tsx
apps/web/src/components/learn/quiz/session/use-quiz-session-controller.ts
apps/web/src/lib/learning/quiz/school/quiz-school-types.ts
apps/web/src/lib/learning/quiz/quiz-selection-engine.ts
apps/web/src/components/learn/quiz/school/quiz-school-modes.tsx
apps/web/src/lib/learning/quiz/school/quiz-school-kit.ts
apps/web/src/lib/learning/quiz/school/quiz-school-eligibility.ts
apps/web/src/lib/learning/quiz/school/quiz-school-workshop-state.ts
apps/web/src/lib/learning/quiz/school/quiz-school-workshop-activities.ts
apps/web/src/lib/learning/quiz/school/quiz-school-workshop-assessment.ts
apps/web/src/lib/learning/quiz/school/quiz-school-workshop-summary.ts
apps/web/src/lib/learning/quiz/school/quiz-school-territorial-resources.ts
apps/web/src/lib/learning/quiz/quiz-session-summary.ts
apps/web/src/lib/learning/quiz/school/README.md
```

## Notes

- La page utilise `LearnRubricShell`.
- La palette attendue est celle du bloc Apprendre.
- Les questions nécessitant une vérification doivent rester signalées explicitement.
- Les questions `needsReview` sont exclues des séances publiques, même si elles restent visibles dans les outils de revue de la banque.
- Une source externe doit être réelle et traçable.
- La progression 6e → 3e est une catégorisation pédagogique interne du quiz, pas un alignement officiel aux programmes scolaires.
- Les profils 6e/5e/4e/3e de la séquence `atelier-60` sont une adaptation
  pédagogique interne : ils ne constituent pas un alignement officiel aux
  programmes scolaires.
- Les activités publiques sont typées (`QCM raisonné`, estimation, calcul,
  lecture de graphique, comparaison, critique de source, situation-problème),
  durées et compétences comprises. Leur composition vise 30 minutes et
  exclut tout contenu marqué `needsReview`.
- La page ne doit pas recueillir de donnée personnelle d'élève si elle continue d'annoncer « sans compte élève ».
- Les catégories `debat-classe`, `mission-terrain`, `ordres-de-grandeur` et
  `gestes-du-quotidien` servent à équilibrer la séance en interne ; elles ne
  sont pas proposées comme choix principal.
- La banque du kit et ses corrigés restent dans un onglet secondaire, avec des groupes fermés par défaut. Le professeur peut lancer la séance sans consulter ce support.
- Une question peut être éligible à plusieurs niveaux sans être recopiée : le
  contrat porte les profils de difficulté et de compétences par niveau, tandis
  que le texte de la question reste unique.
- Le pré/post de `atelier-60` mesure des résultats collectifs uniquement. Les
  huit concepts sont repris avec des formulations différentes au post-quiz,
  puis deux situations de transfert sont évaluées séparément. Les taux et la
  progression portent uniquement sur les huit concepts appariés ; les notions
  retenues sont limitées aux réponses post-quiz effectivement correctes et ne
  sont pas inventées pour remplir trois emplacements. Aucune réponse n’est
  envoyée ni encodée dans l’URL.
- Le bilan propose trois notions, trois actions possibles dans le collège et
  jusqu’à trois ressources validées d’Île-de-France, Paris étant prioritaire
  (par exemple l’Académie du Climat, la Maison Paris Nature ou un lieu ressource
  « Apprendre dehors »).
  Les lieux et programmes sont des prolongements possibles, jamais des
  partenariats CleanMyMap ; disponibilités, tarifs et réservations doivent être
  revérifiés sur leurs sites officiels.
- Le lancement conserve la démo `mode=demo`. Les liens historiques avec
  `mode=ecole&track=...` retombent sur le niveau `4e` et restent utilisables.
