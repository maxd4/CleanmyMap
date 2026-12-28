# Compatibilité Web, portabilité et sobriété

**Statut : CANDIDATE / PLAN actif pour les parcours authentifiés et les performances uniquement.** Base documentaire initiale : `534e530bfb893eccd29438c2b6353aa394e445b4`. Le patch `01-browser-and-dev-portability.patch` et le lot de compatibilité publique sont consommés ; leurs correctifs et preuves ciblées sont portés par les owners runtime et tests. La fiche reste active pour les lots authentifiés et performance. Périmètre : Web et outils du monorepo, pas le runtime Expo natif.

## Décision

EXTEND_EXISTING : Playwright, scripts Node, documentation des tests et CI existants. Aucun nouveau framework, aucune détection d'OS client, aucun changement de permissions ou de données. Les modes exhaustif/minimaliste/sobre restent des préférences de présentation, sans retrait de fonctions. Cible : versions maintenues de Chrome/Edge, Firefox/ESR et Safari satisfaisant le plancher de la stack (Tailwind v4 : Chrome 111, Safari 16.4, Firefox 128). Voir https://tailwindcss.com/docs/compatibility et https://playwright.dev/docs/browsers. Chromium et WebKit Playwright ne prouvent pas chaque navigateur commercial ni Safari réel.

La proposition initiale combinait une campagne de navigateurs et des correctifs de portabilité. Les changements utiles de portabilité sont maintenant portés par `scripts/dev`, `scripts/ci`, `package.json` et leurs tests. La campagne de compatibilité proposée n'a pas été intégrée à Playwright dans cette tranche ; aucune sélection E2E ne doit être déduite de ce candidat. Les suites publiques n'utilisent pas le setup Clerk ; les tests de PDF avec print simulé ne prouvent pas l'impression native.

Preuves à la préparation : lecture des sources sur la base, comparaison des blobs lors de l'avancement de main, reconstruction ligne à ligne du diff, parsing JSON et SHA-256 des sources, patch et résultats attendus. Ces éléments historiques ne qualifient pas le runtime courant. Aucun résultat de performance ni compatibilité navigateur publique ou authentifiée complète n'est affirmé.

## Lots 01/02 : portabilité et sélection CI — intégrés

Réception de portabilité : les changements utiles du patch sont consommés dans les owners actifs. `dev:strict` passe par un argument Node indépendant du shell ; les contrats Node couvrent ports, ouverture de navigateur, hooks, processus, chemins, arguments Unicode/espaces et sélection CI. Le test portable vérifie la sélection FULL/RELEASE et la suspension actuelle sans lancer E2E. Les différences historiques de campagne navigateur restent au registre d'anomalies ci-dessous et ne sont pas une preuve de compatibilité globale.

## Qualification des OS et limites de campagne

Une branche `win32`, `darwin` ou `linux` injectée dans un test est une simulation. Un OS n'est qualifié comme exécuté que par son runner natif observé. Sur Windows, `npm run test:portable:scripts` a passé 82/82 tests et `check:github-actions` a validé 14 workflows. Les jobs Linux et Windows de cette matrice ont été annulés avant `Set up Node` et n’ont pas exécuté les tests. Un rerun macOS observé ensuite a passé, mais il provenait du workflow E2E et n’est pas retenu comme preuve admissible pour cette tranche. Un ancien succès de matrice sur les trois OS existe, mais les fichiers de sélection et les scripts ont changé depuis et cette preuve n’est pas réutilisée pour le candidat courant.

La campagne historique de compatibilité navigateur reste partielle et liée à des SHA antérieurs. Les échecs de sélecteurs, chargements et infrastructure ne démontrent pas tous un défaut runtime. Une réception publique complète par moteur n'est donc pas établie. Les parcours authentifiés ont eu des validations ciblées, mais la compatibilité authentifiée complète par moteur et par OS n'est pas établie. Les détails et limites documentés plus bas restent historiques ; le présent lot n'a lancé aucune campagne navigateur.

Preuves historiques au 29 novembre 2026 (Windows ; les exécutions complètes et
ciblées ne sont pas toutes sur le même snapshot ; aucun SHA publié ne contient
alors ces corrections) :

- `npm run test:portable:scripts` : PASS, 45/45 tests Node ; couvre la
  sélection FULL/RELEASE, les entrées PowerShell, les hooks et les commandes
  de processus Linux/macOS simulées.
- `npm run check:github-actions` : PASS, 12 workflows.
- `npm run audit:repository-tree:self-test` : PASS ; contrôle PowerShell
  Unicode/espaces : PASS ; parsing des owners PowerShell : PASS ; `bash -n` des
  trois hooks : PASS.
- `playwright test --list --project="compat chromium" --project="compat firefox"
  --project="compat webkit"` : PASS, 120 cas listés. FULL/RELEASE/schedule
  ajoutent Firefox/WebKit seulement ; Chromium est déjà dans la liste CI.
- `npm run test:e2e:compat` : 33 min 20 s, 88/120 réussis, 32 échecs sur le
  snapshot antérieur à la correction finale du renderer PDF et aux adaptations
  E2E clavier. L'assertion carte filtres/réinitialisation de ce snapshot ne
  prouve pas les interactions : le test pouvait retourner avant les assertions
  si les contrôles étaient absents. Les erreurs
  restantes observées se répartissent entre : contenu/contrôles dont le DOM ne
  correspond pas aux sélecteurs E2E (annuaire, formulaire d'action, rapports),
  requêtes/chargements absents ou interrompus (homepage, carte Firefox, chunks
  chat Firefox), et délais Playwright/Next en navigation ou évaluation WebKit.
  Les échecs E2E de consentement/menus restent à revalider après adaptation de
  l'ouverture clavier. Le test d'export WebKit a ouvert le menu au clavier et
  téléchargé CSV/GeoJSON, mais a expiré en attendant le PNG ; sa cause précise
  reste à établir.
  Le rapport complet initial 78/120 n'avait pas d'artefact JSON conservé ; les
  42 échecs de cette exécution initiale ne peuvent donc pas être reliés un à un
  aux résultats courants.
- Réception ciblée, 1 décembre 2026 : le scénario carte utilise maintenant une
  réponse API synthétique et exige filtres, réinitialisation et sélection ; le
  scénario carte vide reste distinct. Sur le checkout local propre observé au
  SHA `535280fb81fb279237052728672421b611f487c0`, Chromium et WebKit passent.
  Firefox n'atteint pas l'interception API : le processus Next dev quitte après
  readiness et le diagnostic compact relève aussi des traces Playwright absentes
  (`ENOENT`). C'est un échec d'infrastructure, pas une preuve d'échec métier.
  La télémétrie compacte de cette exécution reste `WORKTREE_LIVE`, non attestée
  par le runner dynamique ; aucun résultat publié n'est revendiqué.
- Navigation ciblée : la recherche clavier globale passe localement sous
  Chromium. Le test des libellés de compte localisés attend maintenant leur
  présence après reload et passe en français/anglais, y compris au viewport
  390 px et au zoom testé. Ces résultats locaux ne remplacent pas la campagne
  publiée sur trois moteurs.
- Réception ciblée additionnelle, 1 décembre 2026, candidat immuable
  `436242e03a6269fee9c72d55ad75630382c285c2` : le runner dynamique en mode
  `reuse` n'a pas résolu `next/package.json` depuis l'arbre candidat et a émis
  des `ENOENT` sur des manifestes Next générés ; ce résultat est
  `BLOCKED`/infrastructure. Le même ciblage en mode `isolated` a installé les
  dépendances puis démarré les projets, mais Next a rejeté la configuration
  Clerk locale : les clés détectées sont des clés Development, toutefois
  l'application ne les reconnaît pas comme provenant de la même instance. Le
  rendu sur `/` échoue alors avant l'exécution des tests. La matrice carte et
  navigation Chromium/Firefox/WebKit reste donc `NOT_RUN`; aucune
  incompatibilité navigateur n'est établie par ces essais. Aucun processus
  préexistant n'écoutait sur les ports 3000–3002 et aucun processus Next ou
  Playwright préexistant correspondant n'a été trouvé avant le lancement.
  Aucun processus étranger n'a été arrêté.
- Les diagnostics compacts antérieurs `lot13-map-three-browsers.json` et
  `lot13-map-three-browsers-retry.json` sont classés `unverified` et n'ont pas
  de SHA candidat. Le premier rapporte que le port 3000 était déjà utilisé,
  sans PID propriétaire enregistré. Le retry rapporte que Firefox n'a émis
  aucune requête interceptée (`mapRequestCount = 0`), puis Playwright a échoué
  avec `ENOENT` en copiant/ouvrant ses fichiers `.network` et `.trace`. Le
  diagnostic ne permet pas de trancher si ces fichiers ont été retirés par un
  arrêt du serveur, une fermeture de contexte ou le cycle de vie des artefacts;
  la cause du `ENOENT` reste `UNKNOWN`. Il ne permet pas non plus de prouver
  pourquoi le serveur s'est arrêté dans ce run antérieur. L'erreur Clerk du
  candidat courant est une cause distinctement reproduite de l'échec local de
  démarrage/rendu, pas une explication rétroactive démontrée de ce run Firefox.
- Réponse de l'API cartographique réelle, requête anonyme de lecture seule vers
  `https://cleanmymap.fr/api/actions/map`, 1 décembre 2026 : HTTP 200,
  `application/json`, champs de premier niveau `status`, `count`,
  `daysWindow`, `items`, `sourceHealth`, `isTruncated` et `partialSource` ;
  `status=ok`, `count=0`, `daysWindow=30`, aucune troncature ni source partielle,
  sources disponibles `actions` et `spots`, aucun avertissement. Cette réponse
  confirme la forme de l'API déployée indépendamment de la fixture UI, mais le
  tableau vide ne valide aucun DTO d'élément ni lecture de lignes PostgreSQL.
  Le SHA du déploiement n'a pas été relié à ce checkout : preuve limitée au
  contrat observé sur le domaine public.
- Les nouveaux diagnostics vérifiés ne contiennent pas de preuve exploitable
  pour le chunk Annuaire, `ECONNRESET`, SPOGOMI ou l'avertissement
  d'hydratation. Les anciens fichiers locaux retrouvés sont classés
  `unverified` ou portent sur d'autres suites; ils ne permettent pas d'attribuer
  la cause de ces quatre signaux. Ces causes restent `UNKNOWN`.
- Administration et Partenaires avec comptes authentifiés adaptés :
  `BLOCKED` avant exécution. Le harness local ne peut pas démarrer ses routes
  avec la paire Clerk Development actuellement configurée; aucune identité de
  rôle vérifiée n'a été utilisée et aucun rôle n'a été élevé.
- Diagnostic commun repris sur le candidat `2b14f08f3110116715ca319ccbc9fd2b1b74745c` :
  `require.resolve("next/package.json", { paths: [<candidate>/apps/web] })`
  réussit avec `--dependency-mode=reuse` et résout vers le `node_modules/next`
  canonique. Le défaut de liens Next n'est donc pas reproduit sur ce SHA ; le
  signal antérieur reste limité au candidat `436242e03a6269fee9c72d55ad75630382c285c2`.
  Le runner transmet l'environnement hérité, mais ce processus n'a aucune des
  variables Clerk attendues. `apps/web/.env.local` est ignoré par Git et absent
  de l'arbre candidat ; le serveur Next et le global setup cherchaient donc le
  fichier sous le candidat, tandis que le fichier canonique est présent. La
  paire configurée n'est pas considérée appariée sur la seule base de ses
  préfixes ; seul le flux officiel jusqu'à la lecture serveur authentifiée le
  confirmera. Le helper partagé de chargement mémoire est ajouté, mais les
  navigateurs et identités autorisées restent `NOT_RUN` jusqu'à l'exécution
  ciblée sur son SHA publié.
- Le run CI `46686960927` reste `failure` avant les scénarios persistants et
  son issue de coordination #204 reste `OPEN` au 1 décembre 2026. Aucune
  nouvelle campagne CI ou persistance n'a été lancée.
- Déblocage Clerk repris sur le candidat `121dbbd30544166ba3e180d549110fe77e534038`
  : `next/package.json` se résout en Node depuis `apps/web` avec `reuse`, mais
  le serveur Turbopack échoue avec `Could not find the Next.js package` et des
  `ENOENT` de build manifest. Le même scénario public ciblé passe 3/3 moteurs
  avec `isolated` ; les dépendances isolées sont donc requises pour ces preuves
  navigateur actuelles. La variable `apps/web/.env.local`, absente de l'arbre
  candidat et absente de l'environnement hérité, est chargée en mémoire depuis
  le checkout canonique par le helper partagé. Le global setup Clerk officiel
  atteint `/dashboard` avec HTTP 200 et surface serveur authentifiée sur ce
  candidat. La paire clé/config fonctionne donc pour cette session, sans que
  les préfixes des clés servent de preuve.
- La campagne `npm run test:e2e:compat` a été exécutée sur le même SHA en mode
  `isolated` : `101/129 PASS`, `28 FAIL` (Chromium 6, Firefox 14, WebKit 8).
  Les échecs reproduits comprennent les sélecteurs Annuaire/Partenaires et
  formulaire Terrain absents dans les tests publics, les interactions Feedback
  et préférences, des navigations/consentements qui expirent, une comparaison
  d'ordre de paramètres URL, un écart géométrique Firefox inférieur à
  `0,00002 px`, trois chargements de chunk chat Firefox en MIME `text/plain`,
  ainsi qu'une interaction de calque et consentement WebKit. Aucun défaut de
  navigateur ne se déduit des seuls sélecteurs ou de la comparaison d'ordre ;
  ces causes n'ont pas été corrigées dans ce lot. Aucun diagnostic compact
  n'a été produit par le reporter local ; traces et captures restent des
  artefacts locaux non publiés.
- L'identité Development configurée est `admin` selon ses métadonnées publiques
  lues sans afficher son adresse. La validation ciblée Administration/
  Partenaires a ensuite échoué avant les assertions métier : le test
  `dashboard-clerk-validation.test.ts` cherchait l'état dans l'ancien chemin
  `artifacts/playwright/clerk/user.json`, alors que le global setup l'écrit
  sous `artifacts/playwright/clerk/runs/<campaign-id>/user.json`. Le test a été
  corrigé pour appeler `resolveClerkRunArtifacts()`. Une tentative composite
  ultérieure a échoué sur la persistance du thème (`data-theme=dark`, observé
  `mixed`) avant d'atteindre les assertions Admin/Partenaires. Les assertions
  originales ont été conservées dans un test autonome. Sur le candidat exact
  `e644815f`, le projet officiel authentifié
  passe 4/4 (setup, sign-in, accès Admin/Partenaires, teardown) avec
  l'identité persistante `admin`; le scénario passe les titres Admin et
  Partenaires et ne montre aucun panneau de refus. Le smoke public homepage
  passe aussi 3/3 moteurs sur ce SHA. Le diagnostic Clerk commun est donc levé
  pour ces parcours; la persistance du thème demeure un défaut distinct observé.
- PDF : le vrai binaire `%PDF-` reste testé uniquement sous Chromium. HTML,
  CSS A4, sécurité et impression simulée sont communs ; aucune preuve
  d'impression système/native n'est revendiquée. Une incompatibilité WebKit
  reproduite dans l'attente du document Blob a été corrigée en attendant
  `Document.URL` + `readyState` plutôt que l'identité du wrapper `Document` ;
  tests unitaires 12/12, le scénario popup ciblé et les 9 tests PDF de la suite
  sur les trois moteurs passent après ce correctif. Le PDF binaire n'est
  exécuté que sous Chromium. La campagne complète n'a pas été relancée après
  ce correctif.
- Couverture V8 ciblée après les tests comportementaux cartographiques :
  `actions-map-feed.tsx` 84,90/83,01/88,23/90,69 % et
  `immersive-layout-sections.tsx` 100/71,42/100/100 % (statements/branches/
  fonctions/lignes), au-dessus des planchers UI. Le test valide la transition
  données → chargement → zéro résultat → nouvelles données, l'absence de
  données périmées, la conservation du panneau/viewport, le reset et le
  rechargement du canvas.
- Couverture V8 du renderer PDF : `report-window-renderer.ts` 78,88/78,94/
  81,25/81,81 % (statements/branches/fonctions/lignes), au-dessus des
  planchers UI.
- Le serveur Next lancé par Playwright a expiré à 120 s. Une campagne V8
  complète d'un autre writer tournait alors et utilisait environ 2,2 Go ; mon
  serveur ponctuel a aussi mis 53 s à démarrer sous cette charge. Un démarrage
  manuel antérieur avait pris 2,8 s. La stabilité doit être revalidée hors
  contention.
- Parcours authentifiés Clerk Development + Supabase éphémère : NOT_RUN ; aucun
  workflow distant n'a validé le candidat. Le runner reproductible
  `scripts/performance/measure-browser-routes.mjs` a parcouru `/`,
  `/actions/map`, `/actions/new` et `/reports`, dans les trois modes et moteurs,
  une répétition par combinaison, sur le build Next optimisé, rapport généré avec le SHA candidat local
  `6de69eeca64e9550500c49dc5ab44010d784632e`, hôte Windows 12 CPU/16,5 Go
  déclarés (virtualisation non vérifiée), viewport 1440 × 900. LCP/CLS, requêtes,
  octets JS, tâches longues et heap JavaScript Chromium sont conservés dans
  `artifacts/performance/2026-11-29T21-06-31.541Z/` ; ce sont des artefacts
  locaux, pas une preuve publiée. LCP observé, non médian : Chromium 484–2464 ms,
  Firefox 587–3109 ms, WebKit 512–3076 ms ; CLS observé 0. JS transféré :
  Chromium 0,92–1,27 MB, Firefox 0,95–1,27 MB, WebKit 0,76–1,13 MB. Les
  requêtes totales allaient de 55 à 103, 52 à 104 et 36 à 102 respectivement.
  Les trois modes ont bien été appliqués ; froid désigne un contexte navigateur
  neuf, chaud un rechargement dans le même contexte, sans vider cache système ni
  serveur. Le contenu reste anonyme et ne prouve aucune session Clerk. La carte
  renvoie cinq actions dans ce jeu local ; quatre lectures API sont observées,
  dont trois `limit=300` bornées avec des recouvrements de 1, 5 et 5 actions.
  Les URL sont distinctes : le recouvrement sur ce petit jeu ne prouve pas que
  les lectures sont évitables pour d'autres emprises ou cardinalités.
  INP n'est pas mesuré faute d'interaction métier ; CPU n'est pas échantillonné,
  et la mémoire n'est pas comparable entre moteurs. Aucune optimisation runtime
  n'a donc été justifiée par ce profil seul, et aucune comparaison avant/après
  n'est disponible. Le typecheck du build, d'abord bloqué par `NODE_ENV` readonly
  dans `apps/web/src/lib/env.test.ts`, a été corrigé sans changement de contrat :
  10 tests env passent et le build optimisé termine. Les parcours authentifiés,
  les répétitions statistiques et les vérifications Safari/macOS/iOS réels
  restent à faire. Aucun commit ni push : la STOP CONDITION n'est pas satisfaite.
- Vérifications ciblées post-campagne : le scénario WebKit de persistance du
  mode d'affichage passe lors du rerun avec assertion explicite du radio coché.
  Le parcours WebKit de méthodologie demeure historiquement FAIL : la fixture
  efface la préférence locale, puis le composant de consentement chargé
  dynamiquement n'est pas monté avant le délai observé. La campagne n'a pas été
  rejouée. Une cause runtime distincte et démontrée depuis est corrigée : le
  premier rendu client du bandeau ne correspondait pas au HTML SSR. Le test de
  composant hydrate maintenant le HTML SSR sans erreur récupérable ; cela ne
  prouve pas le chargement dynamique ni le parcours WebKit. L'export PNG reste
  un FAIL historique WebKit de cause renderer inconnue. Un test de composant
  vérifie la cible `html-to-image` et le téléchargement d'une data URL simulée,
  sans valider la sérialisation WebKit. Ces résultats ne prouvent donc pas une
  compatibilité complète par moteur.
- Les exécutions historiques détaillées ci-dessus précèdent la réception de
  portabilité. Seul Windows a été exécuté localement pour les contrats Node ;
  voir la qualification actuelle Windows/macOS/Linux en tête de cette section.
  Les parcours authentifiés Clerk Development + Supabase éphémère du lot 03 ne
  sont pas couverts par la campagne publique.

## Lot compatibilité publique — reçu en DEVELOPMENT ciblé

Le défaut SSR/hydratation du bandeau de consentement a été reproduit par une
erreur React récupérable lors d'une vraie hydratation de composant, puis corrigé
en rendant le premier état client identique au rendu serveur. Les tests de
composant vérifient l'hydratation sans erreur, le consentement visible après
montage, et l'export PNG via data URL simulée. La fixture de reset carte vérifie
que l'état vidé restaure les résultats et ne disparaît pas avant les assertions ;
elle reste séparée du contrat handler/API carte. Les tests API ciblés couvrent
filtrage public, frontière de persistance, résultats bornés et confidentialité.

Exécutés sur ce worktree Windows, sans navigateur ni E2E :

- 11 fichiers / 78 tests PASS : bandeau consentement, cycle de vie carte,
  export carte, route métier carte, renderer PDF, HTML PDF, popup PDF,
  contrats homepage, formulaire contact et API contact/PDF.
- 7 fichiers / 53 tests PASS : API carte, contrat UI de carte publique,
  registre de navigation, recherche globale, consentement analytics et tests
  PDF DOM. Le renderer PDF est commun aux deux commandes.

Ces tests prouvent des invariants ciblés du candidat local. Ils ne constituent
pas une réception visuelle, ne comparent pas Chromium/Firefox/WebKit et ne
qualifient pas un OS Apple ou Linux. Les tests UI de carte utilisent des données
synthétiques ; l'API est couverte par ses tests de handler, sans lecture de
PostgreSQL ni preuve de déploiement. La réponse publique observée historiquement
reste limitée à une collection vide et un déploiement sans SHA relié.

Requalification : `88/120` et `101/129` restent des résultats E2E historiques
liés à leurs candidats respectifs. Ils ne sont ni un score de compatibilité
courant ni la preuve d'une cause runtime pour chaque échec. Les écarts de
sélecteurs, ordre d'URL, navigation/délais et géométrie Firefox sont distincts
des défauts runtime ; les erreurs Next/Clerk et les `ENOENT` cités plus haut
sont des blocages d'infrastructure/candidat, sans attribution rétroactive aux
résultats navigateur. Le fix PDF de `Document.URL + readyState` demeure reçu
par ses tests ciblés historiques ; le binaire `%PDF-` a été prouvé Chromium
seulement. Impression simulée et PDF Chromium ne prouvent pas Safari natif.
Les écarts PNG WebKit, chunks Firefox `text/plain`, layout, navigation et
mesures propres aux moteurs restent historiques ou non prouvés et différés.
Les campagnes E2E restent SUSPENDED / NOT_RUN ; aucune n'a été créée ou lancée
pour cette réception.

## Lot 03 : parcours authentifiés et performances

```text
Complète les preuves des parcours critiques authentifiés avec le harness Clerk Development canonique et la lane Supabase éphémère pour les mutations ; isoler sessions/fixtures par moteur si nécessaire, sans élévation ni export de storageState. Vérifie connexion, reprise de brouillon, permissions/refus, fichiers, géolocalisation accordée/refusée, carte et partage. Safari réel macOS/iOS, Chrome/Edge et Firefox ESR maintenus : validations manuelles ciblées selon accès. Un moteur WebKit émulé ne constitue pas un appareil réel. Mesure sur /actions/map, /actions/new, /reports et / : mêmes données, viewport, mode, cache froid/chaud séparés et répétitions documentées ; LCP, CLS, INP ou proxy explicitement nommé, octets, requêtes, mémoire/CPU si fiables, carte sans WebGL compatible. Le throttling n'est pas un PC physique. Corrige seulement les goulots et incompatibilités reproduits, sans suppression fonctionnelle. STOP : résultats par environnement, mesures avant/après justifiant les changements, défauts critiques résolus ou blocages démontrés, contrat et preuves durables intégrés aux owners ; retirer le candidat et sa ligne d'index seulement après réception.
```

Les trois lots sont ordonnés. Ne pas réappliquer un candidat consommé. Le contrat durable va dans TESTING.md et les owners de performance/architecture existants. Aucun statut CURRENT avant preuve appropriée.
