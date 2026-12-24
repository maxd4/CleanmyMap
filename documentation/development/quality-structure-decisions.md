# Décisions humaines — Quality Structure

> Statut : `CURRENT` — registre documentaire des décisions humaines par
> dossier. Ce document qualifie des signalements `REVIEW_STRUCTURE` ; il ne
> remplace ni le rapport machine, ni ses mesures, ni le registre des décisions
> de modularisation par fichier.

## Contrat du registre

Une entrée décrit une décision de conservation observable, son classement, le
SHA de la revue et la condition qui impose de la réexaminer. Elle ne modifie
aucun seuil, aucune exclusion, aucun gate, aucune baseline et aucun calcul de
`quality:structure`.

Les décisions ci-dessous portent sur le rapport `all` du SHA de revue
`9a9882fac5cf63df3b4356c949d9ebf453f25b77`. Les métriques sont des éléments de
preuve de la revue, pas des seuils de maintien et pas des compteurs à
réconcilier manuellement dans le rapport suivant.

## Décisions acquises

### `apps/mobile/tests`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 59 fichiers directs / 65 récursifs, 28 imports internes / 67 sortants / 3 clusters; signaux `DIRECT_FILES_REVIEW, DIRECT_CONCENTRATION, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 59 fichiers directs couvrent des tests de
  fonctionnalités, services, navigation, stockage, GPS, identité et contrats.
  Les 67 sorties visent les owners Mobile déjà distincts (`features`,
  `navigation`, `shared`, `tasks`, `app.tsx`) ; elles ne montrent pas des sources
  runtime mêlées dans le dossier de tests.
- **Classification** : `KEEP_COLOCATED_TESTS` — centralisation de la preuve
  Mobile, sans frontière de runtime supplémentaire.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : créer une frontière si une suite acquiert un
  owner, un lifecycle ou une surface d'exécution autonome ; le volume seul ne
  suffit pas.

### `apps/web/src/components/accueil`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 26 fichiers directs / 26 récursifs, 28 imports internes / 35 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 26 fichiers directs sont principalement des
  composants, modèles et tests préfixés `accueil-`; 28 relations internes
  relient cette famille. Les sorties vers UI, navigation et `lib/accueil`
  correspondent à des contrats de consommation de la page d'accueil.
- **Classification** : `KEEP_COHESIVE_ACCUEIL_UI` — modules d'une même surface
  d'accueil et tests colocalisés.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : réexaminer si cookie, crédibilité communautaire
  ou activité deviennent des fonctionnalités autonomes avec owner et lifecycle
  distincts.

### `apps/web/src/components/actions`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 141 fichiers directs / 497 récursifs, 1089 imports internes / 1023 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 141 fichiers directs et 497 récursifs couvrent
  création, participation, historique et cartes d'actions. Les 1 089 liens
  internes récursifs et les sous-dossiers existants témoignent de frontières
  internes déjà exploitées ; les sorties vers `lib/actions`, cartes, UI et
  rapports sont des dépendances de cette même surface métier.
- **Classification** : `KEEP_ACTIONS_UI_DOMAIN` — conserver la racine de domaine
  et ses sous-modules actuels ; ne pas déplacer les composants par préfixe.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : déplacer un groupe uniquement si son contrat,
  ses consommateurs et ses tests prouvent un owner distinct de la gestion des
  actions.

### `apps/web/src/components/gamification`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 30 fichiers directs / 43 récursifs, 46 imports internes / 54 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : badges, classements, jalons, profils et
  parrainage forment l'interface de gamification; 46 relations internes
  réutilisent ces vues. Les sorties vers `lib/gamification`, `lib/spogomi` et
  l'UI sont des contrats de présentation et de données du même domaine.
- **Classification** : `KEEP_GAMIFICATION_UI_DOMAIN` — sous-familles UI
  conservées dans leur owner de présentation commun.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire une famille si elle acquiert un contrat
  de présentation et des consommateurs indépendants.

### `apps/web/src/components/reports`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 80 fichiers directs / 130 récursifs, 194 imports internes / 251 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 83 fichiers directs et 133 récursifs couvrent
  rapports personnels, exports, contributions et tableaux de bord. Les 198
  relations internes sont supérieures aux sorties de zone; les dépendances
  vers `lib/reports`, `lib/pdf-export`, impact et UI alimentent les mêmes
  parcours de consultation et d'export.
- **Classification** : `KEEP_REPORTS_PRESENTATION` — les rapports personnels et
  environnementaux restent des vues du domaine rapports.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer un sous-domaine si ses parcours et
  contrats ne sont plus consommés comme rapports ou exports.

### `apps/web/src/components/sections/rubriques/feedback`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 29 fichiers directs / 29 récursifs, 50 imports internes / 32 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les familles `feedback` et `questionnaire`
  composent la rubrique de retour utilisateur; 50 liens internes connectent
  leurs vues et contrats. Les sorties vers les owners Web sont des services
  consommés par cette rubrique.
- **Classification** : `KEEP_FEEDBACK_RUBRIQUE` — composants et scénarios du
  même parcours de feedback.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer questionnaire ou feedback si l'un obtient
  un parcours public et un owner de navigation autonomes.

### `apps/web/src/components/sections/rubriques/gamification`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 64 fichiers directs / 64 récursifs, 90 imports internes / 82 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les fichiers de la rubrique présentent les
  contenus gamification dans le contexte des sections Web; 90 liens internes
  indiquent des collaborations locales, tandis que les sorties visent les
  services et composants partagés consommés par ces pages.
- **Classification** : `KEEP_GAMIFICATION_RUBRIQUE` — conserver le placement
  sous les rubriques, distinct des composants transversaux de gamification.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : déplacer un fichier seulement si son usage est
  transversal et non propre à une rubrique.

### `apps/web/src/components/sections/rubriques/route/components`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 24 fichiers directs / 24 récursifs, 18 imports internes / 52 sortants / 2 clusters; signaux `DIRECT_FILES_SURVEILLANCE, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 24 composants constituent la sous-vue de route
  de la rubrique; le dossier est déjà sous cette rubrique et ne franchit pas
  les frontières Web, Mobile ou backend partagé. Le signal de graphe décrit les
  contrats utilisés par ces composants, pas plusieurs owners démontrés.
- **Classification** : `KEEP_ROUTE_RUBRIQUE_COMPONENTS` — conserver la
  colocalisation de la sous-vue.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : revoir si un composant est partagé hors route ou
  possède un lifecycle indépendant.

### `apps/web/src/components/ui`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 93 fichiers directs / 96 récursifs, 90 imports internes / 73 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, DIRECT_CONCENTRATION, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 93 composants UI directs ont 903 relations
  entrantes de consommateurs Web, ce qui correspond à un owner de primitives
  partagées. Les 90 liens internes ne justifient pas de déplacer les composants
  vers leurs consommateurs.
- **Classification** : `KEEP_SHARED_WEB_UI` — primitives UI transversales
  conservées dans leur owner de présentation Web.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire uniquement un composant métier dont les
  consommateurs et le contrat sont limités à un domaine précis.

### `apps/web/src/lib`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 64 fichiers directs / 2526 récursifs, 5635 imports internes / 111 sortants / 3 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : la racine contient 64 fichiers directs et
  2 538 récursifs; 5 685 liens internes récursifs traversent les sous-domaines
  existants. Les imports entrants/ sortants élevés proviennent de la position
  de racine partagée et ne prouvent pas que les sous-domaines doivent être
  aplatis ou regroupés autrement.
- **Classification** : `KEEP_WEB_LIB_NAMESPACE` — namespace des contrats
  partagés Web, avec les owners spécialisés maintenus en sous-dossiers.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : réorganiser un fichier racine uniquement si un
  owner spécialisé et ses consommateurs sont établis.

### `apps/web/src/lib/actions`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 214 fichiers directs / 484 récursifs, 1019 imports internes / 314 sortants / 3 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 214 fichiers directs et 486 récursifs
  comprennent des sous-domaines et 1 023 liens internes récursifs. Les 1 497
  relations entrantes représentent les consommateurs des contrats d'action;
  ce graphe ne prouve pas une responsabilité concurrente à `actions`.
- **Classification** : `KEEP_WEB_ACTIONS_OWNER` — owner serveur et partagé du
  domaine actions, subdivisé par sous-dossiers spécialisés.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire une famille si elle possède un contrat,
  une persistance et des consommateurs indépendants.

### `apps/web/src/lib/actions/formalities`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 24 fichiers directs / 24 récursifs, 46 imports internes / 12 sortants / 2 clusters; signaux `DIRECT_FILES_SURVEILLANCE, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les fichiers portent sur le workflow et la
  qualification de formalités; 46 liens internes et 83 usages entrants
  attestent un owner consommé par l'application, déjà séparé de la racine
  `actions`.
- **Classification** : `KEEP_FORMALITIES_WORKFLOW` — sous-domaine explicite des
  formalités.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer seulement une famille de formalités avec
  modèle, persistance et lifecycle distincts.

### `apps/web/src/lib/admin`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 19 fichiers directs / 36 récursifs, 26 imports internes / 51 sortants / 2 clusters; signaux `DIRECT_FILES_SURVEILLANCE, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 19 fichiers directs et 36 récursifs couvrent
  les contrats d'administration et leurs sous-modules; les 100 usages entrants
  viennent de consommateurs administratifs, pas d'un mélange avec Mobile ou
  scripts.
- **Classification** : `KEEP_WEB_ADMIN_OWNER` — owner d'administration Web.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire uniquement une capacité d'administration
  dotée d'un lifecycle et d'un contrat indépendants.

### `apps/web/src/lib/analytics`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 19 fichiers directs / 19 récursifs, 14 imports internes / 16 sortants / 2 clusters; signaux `DIRECT_FILES_SURVEILLANCE, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 19 fichiers directs regroupent calculs,
  contrats et tests d'analytics; 14 liens internes et 20 usages entrants
  relient cet owner aux consommateurs Web.
- **Classification** : `KEEP_WEB_ANALYTICS_OWNER` — regroupement par
  responsabilité analytics.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : subdiviser si une famille de métriques acquiert
  son propre contrat et ses consommateurs.

### `apps/web/src/lib/auth`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 69 fichiers directs / 69 récursifs, 75 imports internes / 24 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 69 fichiers et 75 liens internes couvrent les
  contrats d'authentification consommés par les routes et services Web; 202
  relations entrantes sont des usages attendus et ne constituent pas une
  responsabilité concurrente.
- **Classification** : `KEEP_WEB_AUTH_OWNER` — préserver l'owner d'authentification
  Web et ses contrôles associés.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : déplacer seulement un contrat qui relève d'un
  owner de sécurité distinct, sans dupliquer l'autorisation.

### `apps/web/src/lib/geo`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 64 fichiers directs / 65 récursifs, 91 imports internes / 13 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, DIRECT_CONCENTRATION, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 64 fichiers et 91 liens internes couvrent les
  contrats géographiques, calculs, projections et tests; les 183 usages
  entrants viennent de fonctionnalités qui consomment ces capacités.
- **Classification** : `KEEP_WEB_GEO_OWNER` — sous-domaine géographique Web
  cohérent, avec séparation des fichiers guidée par les contrats existants.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire si un modèle géographique possède une
  API et des consommateurs autonomes.

### `apps/web/src/lib/notifications`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 20 fichiers directs / 20 récursifs, 21 imports internes / 9 sortants / 3 clusters; signaux `DIRECT_FILES_SURVEILLANCE, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les 20 fichiers directs couvrent livraison,
  identité, préférences et état de notification; 21 liens internes connectent
  ces contrats. Les sorties vers actions, chat, gamification et Supabase sont
  les intégrations nécessaires de ce domaine.
- **Classification** : `KEEP_WEB_NOTIFICATIONS_OWNER` — contrats de
  notification centralisés dans leur owner Web.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer une intégration si son contrat ou son
  lifecycle est indépendant de la notification.

### `apps/web/src/lib/pilotage`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 28 fichiers directs / 28 récursifs, 41 imports internes / 40 sortants / 4 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : overview, métriques, gouvernance et
  priorisation sont les modules de pilotage; les 41 liens internes relient ces
  vues et services. Les sorties analytics, rapports, communauté et météo
  fournissent leurs données, sans démontrer des owners runtime mélangés.
- **Classification** : `KEEP_WEB_PILOTAGE_OWNER` — capacité de pilotage
  transversale avec modules internes explicites.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer si une famille devient un service ou une
  surface produit autonome, avec son propre contrat.

### `apps/web/src/lib/spogomi`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 155 fichiers directs / 206 récursifs, 282 imports internes / 58 sortants / 3 clusters; signaux `DIRECT_FILES_REVIEW, DIRECT_CONCENTRATION, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les fichiers couvrent les contrats du domaine
  Spogomi, notamment inscription, équipes, événements, résultats et
  certifications; les 282 liens internes relient ces sous-domaines. Les
  services spécialisés et tests de contrats sont présents, les 217 usages
  entrants sont des consommateurs de ce domaine.
- **Classification** : `KEEP_SPOGOMI_DOMAIN` — conserver l'owner du domaine et
  ses sous-modules métier; le volume reste un signal de surveillance.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : déplacer un sous-domaine si son modèle, sa
  persistance et ses consommateurs peuvent être isolés sans façade dupliquée.

### `apps/web/src/lib/supabase`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 84 fichiers directs / 212 récursifs, 67 imports internes / 10 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : les fichiers regroupent adaptateurs,
  contrats RLS/migration et accès stockage; 67 liens internes relient les
  modules. Les 353 usages entrants consomment ces contrats d'infrastructure;
  ils n'impliquent pas de déplacement dans des composants ou des routes.
- **Classification** : `KEEP_WEB_SUPABASE_ADAPTERS` — owner Web des adaptateurs
  et contrats d'accès Supabase.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : déplacer seulement un contrat vers un owner
  d'infrastructure déjà canonique, en gardant AuthZ et RLS inchangés.

### `apps/web/src/lib/waste`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 24 fichiers directs / 24 récursifs, 34 imports internes / 11 sortants / 2 clusters; signaux `DIRECT_FILES_SURVEILLANCE, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : catalogue, caractérisation, mesure,
  pédagogie et recherche de déchets forment les modèles et services d'un même
  domaine; 34 liens internes connectent ses modules et tests. Les sorties vers
  actions, impact et partenaires sont des consommateurs métier de ces contrats.
- **Classification** : `KEEP_WEB_WASTE_DOMAIN` — responsabilité déchets Web
  regroupée par domaine.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : séparer si une famille de déchets obtient un
  modèle de domaine et un lifecycle indépendants.

### `scripts/audits`

- **Signal historique** : au SHA `3de79e97b78802669229e6e59a86b02b7bb65d83`, 54 fichiers directs / 54 récursifs, 74 imports internes / 94 sortants / 2 clusters; signaux `DIRECT_FILES_REVIEW, FUNCTIONAL_GROUPS, CROSS_FOLDER_IMPORTS`.
- **Justification observable** : 70 fichiers regroupent producteurs d'audits,
  contrats, exports et leurs tests. Les 117 liens internes réutilisent le
  socle; les sorties vers `checks`, `ci`, `reports` et `security` sont des
  dépendances des audits, pas des imports runtime Web ou Mobile.
- **Classification** : `KEEP_AUDIT_TOOLING_OWNER` — owner des audits et de leurs
  contrats, distinct des contrôles et runners par leurs dossiers voisins.
- **SHA de revue** : `9a9882fac5cf63df3b4356c949d9ebf453f25b77` (`all`).
- **Condition de réexamen** : extraire un outil uniquement si son lifecycle,
  son contrat et son usage sont indépendants du système d'audit.

## Portée et limites des décisions

Les 22 chemins ci-dessus sont les 22 dossiers `REVIEW_STRUCTURE` du rapport
`all` au SHA indiqué. Chaque décision conserve le signal et ses mesures dans le
rapport machine; elle justifie le maintien observé au SHA de revue et ne
constitue ni exclusion, ni suppression du finding, ni approbation permanente.
Un nouveau rapport doit être qualifié à son propre SHA si les fichiers,
consommateurs ou frontières évoluent.

Les autres dossiers signalés uniquement par des mesures descriptives restent
`NON_TRANCHÉS` si aucun finding `REVIEW_STRUCTURE` n'est présent pour eux.
Leur absence de cette liste ne confirme ni défaut ni cohésion et ne crée aucune
exclusion automatique.

## Relevé densité et qualification — base QUALITY-21

Le scan `all` sur la base `3275f456a21673d5cd2068722349667a84706b14`
mesure 685 dossiers. 75 atteignent le seuil descriptif de 15 fichiers directs;
22 présentent en plus la concordance indépendante `shape + graph` et exigent
une décision humaine. Les 53 autres restent des signaux descriptifs : ils ne
sont ni masqués par une baseline ni assimilés à une preuve de défaut ou à une
demande de découpage.

Le compteur de sous-dossiers désigne les sous-dossiers immédiats contenant au
moins une source retenue par `collectArchitectureRows()` dans l'inventaire
architectural. Un dossier présent dans Git mais contenant seulement des fichiers
exclus de cette collecte (assets, migrations, vendor et autres fichiers hors
extensions prises en charge) n'est pas compté. Pour le seuil de revue, la marge vaut
`fichiers directs - 25`; pour la surveillance seule, elle vaut
`fichiers directs - 15`. La colonne catégorie donne les signaux effectivement
mesurés; chaque classification ci-dessous renvoie à la justification détaillée
de la section correspondante plus haut.

| Dossier | Fichiers directs | Sous-dossiers directs avec source incluse | Fichiers récursifs | Seuil | Marge | Catégorie | Qualification |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `apps/mobile/tests` | 59 | 1 | 65 | 25 | +34 | forme + graphe | `KEEP_COLOCATED_TESTS` |
| `apps/web/src/components/accueil` | 26 | 0 | 26 | 25 | +1 | forme + graphe | `KEEP_COHESIVE_ACCUEIL_UI` |
| `apps/web/src/components/actions` | 141 | 5 | 497 | 25 | +116 | forme + graphe | `KEEP_ACTIONS_UI_DOMAIN` |
| `apps/web/src/components/gamification` | 30 | 1 | 43 | 25 | +5 | forme + graphe | `KEEP_GAMIFICATION_UI_DOMAIN` |
| `apps/web/src/components/reports` | 83 | 3 | 133 | 25 | +58 | forme + graphe | `KEEP_REPORTS_PRESENTATION` |
| `apps/web/src/components/sections/rubriques/feedback` | 29 | 0 | 29 | 25 | +4 | forme + graphe | `KEEP_FEEDBACK_RUBRIQUE` |
| `apps/web/src/components/sections/rubriques/gamification` | 64 | 0 | 64 | 25 | +39 | forme + graphe | `KEEP_GAMIFICATION_RUBRIQUE` |
| `apps/web/src/components/sections/rubriques/route/components` | 24 | 0 | 24 | 15 | +9 | forme + graphe | `KEEP_ROUTE_RUBRIQUE_COMPONENTS` |
| `apps/web/src/components/ui` | 93 | 1 | 96 | 25 | +68 | forme + graphe | `KEEP_SHARED_WEB_UI` |
| `apps/web/src/lib` | 64 | 63 | 2 538 | 25 | +39 | forme + graphe | `KEEP_WEB_LIB_NAMESPACE` |
| `apps/web/src/lib/actions` | 214 | 14 | 486 | 25 | +189 | forme + graphe | `KEEP_WEB_ACTIONS_OWNER` |
| `apps/web/src/lib/actions/formalities` | 24 | 0 | 24 | 15 | +9 | forme + graphe | `KEEP_FORMALITIES_WORKFLOW` |
| `apps/web/src/lib/admin` | 19 | 3 | 36 | 15 | +4 | forme + graphe | `KEEP_WEB_ADMIN_OWNER` |
| `apps/web/src/lib/analytics` | 19 | 0 | 19 | 15 | +4 | forme + graphe | `KEEP_WEB_ANALYTICS_OWNER` |
| `apps/web/src/lib/auth` | 69 | 0 | 69 | 25 | +44 | forme + graphe | `KEEP_WEB_AUTH_OWNER` |
| `apps/web/src/lib/geo` | 64 | 1 | 65 | 25 | +39 | forme + graphe | `KEEP_WEB_GEO_OWNER` |
| `apps/web/src/lib/notifications` | 20 | 0 | 20 | 15 | +5 | forme + graphe | `KEEP_WEB_NOTIFICATIONS_OWNER` |
| `apps/web/src/lib/pilotage` | 28 | 0 | 28 | 25 | +3 | forme + graphe | `KEEP_WEB_PILOTAGE_OWNER` |
| `apps/web/src/lib/spogomi` | 155 | 2 | 206 | 25 | +130 | forme + graphe | `KEEP_SPOGOMI_DOMAIN` |
| `apps/web/src/lib/supabase` | 84 | 1 | 212 | 25 | +59 | forme + graphe | `KEEP_WEB_SUPABASE_ADAPTERS` |
| `apps/web/src/lib/waste` | 24 | 0 | 24 | 15 | +9 | forme + graphe | `KEEP_WEB_WASTE_DOMAIN` |
| `scripts/audits` | 70 | 0 | 70 | 25 | +45 | forme + graphe | `KEEP_AUDIT_TOOLING_OWNER` |

Cette qualification conserve les dossiers sous leur owner observé : les mesures
seules n'établissent pas une frontière métier autonome, et les regroupements
déjà présents correspondent aux domaines, aux tests colocalisés ou aux
conventions d'outillage. Un prochain scan réévalue les mêmes compteurs et
réouvre toute décision dont le graphe, les consommateurs ou les responsabilités
ont changé.

## Décisions historiques hors du relevé courant

Les décisions suivantes avaient été prises au SHA
`d441602d7e9c210e4f6d6d456fed4fdb678f7570`; ces chemins ne figurent pas dans
les 22 revues du relevé `9a9882f` et ces éléments ne sont donc pas comptés comme
annotations du rapport courant :

- `apps/web/src/__tests__/support` — `KEEP_SHARED_TEST_SUPPORT` : helpers
  partagés par plusieurs familles; réexaminer si un helper absorbe de la
  logique runtime ou une préparation propre à un seul domaine.
- `apps/web/src/lib/security` — `KEEP_COHESIVE_SECURITY_OWNER` : contrats CSP,
  échappement, validation et tests associés; réexaminer si apparaît un owner de
  sécurité avec contrat et lifecycle autonomes.
- `apps/web/src/lib/rate-limit` — `KEEP_COHESIVE_RATE_LIMIT_OWNER` : adaptateur,
  middleware, store et observabilité d'une même responsabilité; réexaminer si
  politique, transport ou persistance acquièrent des contrats indépendants.

## Frontière avec les autres registres

Ce registre qualifie des **dossiers** signalés par `quality:structure`. Le
registre [`modularity-decisions.md`](../architecture/modularity-decisions.md)
conserve les décisions humaines par **fichier** du radar de modularisation.
Les deux documents ne se substituent pas, ne partagent pas de compteur manuel
et ne servent pas de mécanisme de filtrage du rapport machine.
