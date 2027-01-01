# Garde-fous supplémentaires — validations de développement

Ces règles complètent `AGENTS.md` pour éviter les relances inutiles et les
preuves rattachées au mauvais contenu.

## Séquence opérationnelle (5 étapes)

En complément de `AGENTS.md` (`R01`–`R06`), tout lot suit cinq étapes :

1. **CONCEPTION** : fixer `SESSION_START_SHA`, owner, invariants,
   consommateurs directs/indirects, contrats impactés, critères d'acceptation et
   `STOP CONDITION` avant toute écriture substantielle.
2. **IMPLEMENTATION** : réaliser le lot complet (consommateurs, registres, AuthZ,
   tests et documentation `CURRENT` concernés) ; pour SQL, vérifier signatures,
   types, contraintes, grants et fixtures avant édition (`apps/web/supabase/AGENTS.md`).
3. **VALIDATION** : exécuter les tests discriminants du domaine et de ses
   frontières sur le candidat exact ; distinguer tests statiques,
   comportementaux et preuves d'intégration ; corriger les régressions
   attribuables au lot.
4. **PUBLICATION** : publier les lots conformes via `npm run publish:main` sans
   attendre les preuves complémentaires non impératives ; vérifier les commits
   attribués sur `origin/main` et consulter les résultats CI du SHA.
5. **CLOTURE** : distinguer `implémenté`, `committé`, `publié`, `validé`,
   `migré`, `déployé` et `réceptionné` ; ne jamais traiter une preuve
   complémentaire suspendue (`SUSPENDED / NOT_RUN`) comme un blocage de clôture
   `DEVELOPMENT`, et ne pas clôturer un objectif réellement incomplet. Pour un
   lot runtime, maintenir `PARTIEL` tant que les objectifs par fichier, les
   mesures avant/après (`covered/total`), les preuves discriminantes et
   `npm run check:reception` ne sont pas satisfaits
   ([`testing-quality-coverage.md`](testing-quality-coverage.md)).

## Périmètre figé par prompt

Au début de chaque prompt, consigner `SESSION_START_SHA`, la portée attribuée
par ses intentions/attestations et sa `STOP CONDITION` dans le contexte de
travail. Garder ce SHA fixe jusqu'à la clôture. Un commit poussé par le
publisher pendant une réconciliation appartient à son intention d'origine et
ne rejoint pas le prompt courant. Une nouvelle pointe `main` n'élargit jamais
sa portée.

Ne relancer aucun `FULL`, build, mesure de couverture, audit, déploiement,
migration ou push uniquement parce que `main` a avancé. Réutiliser toute preuve
compatible selon ses entrées exactes. Après une correction, invalider seulement
les preuves dont le code, la fixture, la configuration, les dépendances ou le
scope ont changé. Une fois les commits attribués atteignables depuis
`origin/main`, la publication est acquise; une avance compatible ultérieure
n'impose ni nouveau push ni nouvelle réception. Conserver les protections
multi-writer, hooks, intentions, index isolés et réconciliation canonique.
Un conflit réel suit sa procédure existante et ne justifie jamais checkout
historique, écrasement ou bypass.

## Validation en deux paliers

Pendant les itérations, exécuter les tests directs et le lint des fichiers touchés
sur le worktree courant. Ces résultats restent WORKTREE_LIVE. Regrouper les
micro-corrections, notamment les imports et variables inutilisés, avant de figer
le candidat final. Sur ce candidat, exécuter une seule passe lourde ciblée de
couverture V8 par fichier, JSCPD et check:reception. Une correction ultérieure
invalide les seules preuves dont les entrées ont changé.

Pour établir une cause au parent, lire d’abord `git show <parent>:<chemin>`
et exécuter le plus petit test discriminant nécessaire. Matérialiser le parent
uniquement si cette comparaison ne suffit pas. Ne pas multiplier les dossiers
de comparaison pour un diagnostic déjà établi avec les mêmes entrées.

Réutiliser les scans longs, notamment type-safety Web, depuis
`artifacts/quality-audits/<sha>/` lorsque les empreintes des fichiers du
périmètre, de l’outil et de sa configuration restent compatibles. Conserver la
provenance du SHA initial et vérifier ces entrées avant réutilisation. Si elles
changent, relancer uniquement le périmètre affecté.

Consulter la CI et CodeQL sur le SHA final publié du lot. Une avance compatible
de main ne justifie aucune relance des commits dépassés ni attente de leurs runs
intermédiaires. Les protections impératives de publication restent applicables.

Le runner conserve pour chaque contrôle son verdict, sa portée, son empreinte de
commande/configuration, sa durée, son `failureKind` classifié et un diagnostic
expurgé de 4 000 caractères maximum, marqueur de troncature compris. Il surveille
les fichiers du candidat ainsi que les métadonnées Git pendant chaque contrôle,
revérifie son empreinte à la fin de chaque contrôle et avant le démarrage du
suivant. Si une dérive est observée pendant un contrôle déjà lancé, ce contrôle
est enregistré `BLOCKED / ATTESTATION_INVALIDATED`, jamais `PASS` réutilisable;
les contrôles encore en attente deviennent `NOT_RUN`. Une dérive observée fait
échouer l'attestation de cette exécution même si le contenu initial revient
ensuite. Les preuves d'exécutions antérieures restent conservées et ne sont
réutilisées que si leurs entrées restent compatibles. Une preuve DEVELOPMENT n'est réutilisée que
si le candidat global, le scope, la commande, la configuration et l'environnement
ont la même empreinte et si son verdict enregistré est `PASS`. Les empreintes de
candidat actuelles ne décrivent pas les dépendances propres à chaque contrôle;
une modification du candidat ne permet donc pas de réutiliser une preuve
individuelle sur le nouveau candidat, même si le changement semble sans rapport.
Les causes sont propagées jusqu'au rapport et aux artefacts sous `failureKind`,
notamment `ENVIRONMENT_FAILURE`, `ACCESS_BLOCKED`, `TIMEOUT`,
`EXECUTION_FAILURE`, `CONTROL_FAILURE` et `ATTESTATION_INVALIDATED`. Les contrôles
enregistrés `FAIL`, `BLOCKED`, `NOT_RUN` ou sans diagnostic restent visibles pour
la reprise, mais ne sont jamais traités comme preuve réussie.

## Avant chaque exécution

- Vérifier le worktree et l'index pour les fichiers réellement chargés par le
  test : `git status --short -- <chemins>`, le diff utile et les assertions ou
  corrections attendues dans les sources. Vérifier également le sélecteur,
  le projet navigateur et la commande effective. Une preuve d'une source
  antérieure ou d'un candidat différent ne valide pas le contenu courant.
- Vérifier le scope que le runner annonce et les chemins qu'il sélectionne.
  Une option nommée `candidate-file` ne prouve pas à elle seule que les tests
  exécutent un candidat isolé. Si le scope effectif diffère du scope voulu,
  arrêter et classer le résultat `NOT_RUN` pour ce scope.
- Après une modification d'une source, d'une fixture, du setup ou de la
  configuration consommée, invalider toute preuve antérieure qui en dépend.
  Ne jamais relancer un snapshot ou une candidate devenue obsolète.

## Scope développement et publication

- Pendant le développement et les reproductions ciblées, tester le worktree
  courant (`WORKTREE_LIVE`) et identifier explicitement cette preuve comme
  non attestable pour publication. Ne pas matérialiser un candidat immuable à
  chaque itération.
- Créer et valider une candidate immuable uniquement pour la validation finale
  de publication. La candidate doit inclure exactement les corrections et les
  tests retenus ; toute évolution de son arbre ou de ses sources invalide les
  preuves concernées.
- Ne pas convertir `MEASUREMENT_UNAVAILABLE`, une assertion non exécutée ou un
  résultat tronqué en exemption ou en `PASS`. Une exemption d'accessibilité
  exige une preuve explicite correspondant au critère WCAG applicable.
- Classer une preuve matériellement indisponible `BLOCKED` et une preuve non
  lancée `NOT_RUN`; ne pas les convertir en succès. Ces statuts ne bloquent pas
  commit ou push lorsque la validation est complémentaire. Exécuter les
  protections impératives du hook, corriger les défauts démontrés et publier
  sans attendre une preuve non impérative; la CI reste propriétaire des
  validations qui lui sont affectées.
- Pour les campagnes E2E applicatives automatiques sur push et hebdomadaires,
  appliquer `scripts/ci/e2e-campaign-policy.mjs` : du 13 décembre 2026 au
  13 mars 2027 inclus, inscrire `SUSPENDED / NOT_RUN`, jamais `PASS`. Ne pas
  exiger systématiquement une campagne E2E à la clôture d'un lot DEVELOPMENT;
  les validations comportementales sensibles restent choisies selon le risque.

## Relances et dépendances partagées

- Après un échec, lire d'abord le diagnostic compact, isoler la signature et
  lancer le plus petit test discriminant. Avant une répétition de signature,
  utiliser le registre canonique `artifacts/validation/investigation-state.json`
  et fournir une hypothèse causale distincte étayée par un indice nouveau.
  Sans hypothèse et indice nouveaux, ne pas relancer; classer la preuve absente
  `BLOCKED` ou `NOT_RUN` et poursuivre la publication si elle n'est pas
  impérative.
- Avant toute commande susceptible de remplacer, réconcilier ou modifier
  `node_modules`, vérifier les campagnes qui l'utilisent. Sérialiser ces
  opérations avec leurs consommateurs et laisser le temps aux processus actifs
  de terminer. Réutiliser les dépendances présentes ; ne pas imposer une
  installation isolée ou complète à chaque test. Si les dépendances partagées
  deviennent indisponibles, arrêter les campagnes affectées et diagnostiquer
  cet état avant une nouvelle exécution.
- Garder les campagnes proportionnées au défaut. Ne pas répéter des familles,
  langues, largeurs ou thèmes déjà couverts par un témoin ciblé sauf exigence
  d'acceptation, risque démontré ou demande explicite. `FULL` reste réservé à
  une demande explicite et ne doit pas être lancé implicitement.
- Le budget de tentatives d'un prompt ne repart pas à zéro quand une commande
  est relancée. Réutiliser `validation-investigation-state.mjs` pour compter les
  signatures persistantes. Après épuisement, aucun retry identique sans
  correction ou hypothèse causale distincte étayée par un nouvel indice.
  L'attente d'un verrou n'est pas une reconstruction; conserver les bornes
  existantes des publishers et runners.

## Attribution causale et clôture CI

- **Comparaison causale** : pour chaque échec pertinent, comparer le candidat à
  son parent ou à une référence compatible afin de le classer en régression du
  lot, défaut préexistant, échec d'environnement/fixture ou cause non
  déterminée. Ne jamais déclarer un échec préexistant sans preuve comparative;
  toute hausse du nombre d'échecs E2E impose une investigation ciblée sans
  imputer automatiquement l'ensemble des échecs au dernier commit.
- **Attribution des erreurs `typecheck` en worktree partagé** : conserver
  `tsc --noEmit` global (via les 5 projets `tsconfig.*.json` Web et Mobile)
  pour détecter les régressions transversales sur les consommateurs non
  modifiés. Utiliser `npm run typecheck:lot -- --files=<chemins>` (ou
  `--workspace=apps/mobile`) pour classer automatiquement chaque erreur :
  - toute erreur dans un fichier du lot (`IN_LOT`) ou dans un consommateur
    propre (`CLEAN_CONSUMER_OR_UNATTRIBUTED`) est **bloquante** et doit être
    corrigée avant publication ;
  - toute erreur exclusivement située dans un fichier `dirty` étranger
    (`DIRTY_FOREIGN`, non modifié ni cassé par le lot) est classée **hors lot** :
    ne pas modifier le brouillon étranger, publier le lot conforme via
    `npm run publish:main` et consigner le fichier exact dans
    `LIMITES / ATTENTION_REVUE`. La CI GitHub Actions valide ensuite le commit
    publié isolément, sans le worktree partagé.
- **Clôture factuelle** : distinguer `implémenté`, `committé`, `publié`,
  `validé localement`, `validé en CI` et `déployé`. Ne jamais annoncer une
  réussite globale tant que des validations nécessaires restent `FAIL`,
  `PENDING`, `BLOCKED` ou `NOT_RUN`. Après publication, consulter les résultats CI
  du SHA publié et corriger les régressions démontrées du lot.

## Compte rendu

Rattacher chaque résultat au scope, à la source ou au SHA réellement testés.
Signaler `PASS`, `FAIL`, `BLOCKED`, `PENDING`, `NOT_RUN` ou
`SUSPENDED / NOT_RUN` sans assimiler un
contrôle incomplet à une réussite. Rapporter séparément les tests ciblés,
campagnes élargies, preuves AuthN et validations de publication.
Pour une preuve manquante, limiter le rapport à son statut, sa cause concrète,
ce qui a été vérifié et la preuve restant à obtenir.
Inclure aussi `SESSION_START_SHA`, les commits attribués au prompt, le SHA
effectivement validé, le SHA publié, le SHA déployé si applicable et le SHA
`origin/main` observé à la clôture. Lister les preuves manquantes et blocages
propres au lot séparément des commits étrangers et des états globaux (notamment
la convergence complète de la base).
