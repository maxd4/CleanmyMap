# Réception des modes d’affichage Web

**État : `PARTIEL / BLOQUE` (jalon 3 bloqué par la suspension E2E `SUSPENDED / NOT_RUN` ; les 19 candidats de code sont consommés et retirés).**
Les contrats durables sont dans [DISPLAY_MODES_CANONICAL](../../design-system/DISPLAY_MODES_CANONICAL.md),
[MOTION_TRANSITIONS](../../design-system/MOTION_TRANSITIONS.md) et les fiches
`/reglages` et `/sections/gamification`.

### Vérification au 17 décembre 2026
- **Jalon 1 (parité fonctionnelle, initialisation sans flash et persistance)** : `PASS` ciblé (`7` fichiers Vitest, `49/49` tests passés sur `HEAD` pour `display-mode-initializer`, `navigation.display-mode`, `site-preferences-controls`, `site-preferences-locale-sync`, `site-preferences.behavior`, `server-preferences` et `preferences`).
- **Gouvernance motion/couleurs/titres/indicateurs** : `check:motion`, `check:text-colors`, `check:page-header`, `check:indicators`, `check-documentation-governance` et `check:path-integrity` `PASS`.
- **Blocage E2E (`SUSPENDED / NOT_RUN`)** : la réception du jalon 3 (convergence visuelle des trois modes avec `SPEC-DS-001` via `npm run test:e2e:visual-pilot`) est suspendue du `2026-12-13` au `2027-03-13` inclus par `scripts/ci/e2e-campaign-policy.mjs` sans autorisation explicite E2E du propriétaire. Ce dossier reste donc conservé en `PARTIEL / BLOQUE`.

## État des quatre jalons

1. **Parité fonctionnelle — PASS ciblé.** Navigation/actions et préférences
   couvrent les trois modes. Les tests consommateurs passent : 14 fichiers,
   93 tests; typecheck Web PASS.
2. **Motion et ressources — PARTIEL.** Les tests GSAP, célébration, export et
   fond conditionnel sont inclus dans la suite comportementale. Le rapport
   `artifacts/performance/2026-12-01T03-55-01.626Z/route-performance.json` est
   attesté `DYNAMIC_CANDIDATE` au SHA
   `430547e8444f8ad8039d570b864bf34b64d05237`; il contient 24 groupes (4
   routes × 3 modes × cache froid/chaud), 5 répétitions par groupe et aucune
   exclusion. En cache froid, les transferts JS et les nombres de requêtes
   sont identiques entre modes : `/` 920467 octets / 63 requêtes,
   `/actions/map` 1019683 / 93, `/actions/new` 1130634 / 51, `/reports`
   1038661 / 67. Les compteurs et octets médias observés sont également
   identiques entre modes; les transferts mesurés sont 4773 octets par route,
   mais 12 ressources de `/` et 30 de `/actions/map` ont une taille de
   transfert ambiguë. En cache chaud, zéro octet transféré est lui aussi une
   observation de cache ambiguë, pas une économie. LCP, longues tâches et heap
   varient sans gain stable établi. Chromium ne disposait pas d'une session
   Clerk ni d'un endpoint Supabase; la carte utilisait 200 éléments
   synthétiques. Le rapport n'établit ni comportement authentifié ni
   équivalence avec la production.
3. **Convergence visuelle — FAIL.** Le pilote desktop public sur le
   `DYNAMIC_CANDIDATE` attesté `8352ce94fcb3633cf4b3d64f7575a52da36f6a73`
   (`treeSha dad5b106f050b9f60ce34cdac2a05c8c9cfc131a`) a terminé avec 7
   PASS, 15 FAIL, 0 SKIP sur 22 cas. Diagnostic compact :
   `artifacts/ci/playwright-diagnostics/8352ce94fcb3633cf4b3d64f7575a52da36f6a73/local-24064-c1f1d248-8601-4615-aa66-aa7c651ea565.json`.
   Les assertions montrent des contrastes AA insuffisants dans les familles
   publiques, du texte dégradé non mesurable, et un débordement horizontal du
   scénario explorateur à 390 px (5 éléments, contenu à 415 px). La tentative
   complète précédente `4f4d91b` a terminé à 13 PASS, 15 FAIL et 16 SKIP sur
   desktop/mobile. Les deux serveurs n'avaient pas de configuration Supabase;
   les routes ont affiché leurs états de repli, donc les données métier ne
   représentent pas un environnement branché.

   Le run protégé local sur `5206baaed036dd06eb24550bde1d04fca677743e` a
   terminé avec 4 PASS, 6 FAIL, 0 SKIP; il n'est pas attesté comme candidat
   dynamique. Le compte E2E persistant déjà autorisé avait le rôle `admin`;
   aucune élévation n'a été faite. Setup authentifié et accès d'administration
   réussis; les échecs concernent les contrastes AA d'Agir,
   Cartographie/impact, Administration, Impression, Reports et Partenaires.
   Le premier setup Clerk temporaire a confirmé
   `CLERK_TEMPORARY_CLEANUP_MANAGED_USER=DELETE_CONFIRMED`. Le pilote clavier,
   focus et reduced-motion ciblé reste à 8/8 PASS sur le checkout; il ne
   remplace pas l'échec de contraste visuel.
4. **Documentation et publication — PARTIEL.** Les contrats et fiches
   `CURRENT` concernés sont actualisés; l'audit de dérive Pages Site passe.
   Le rapport ressources du SHA `430547e` avait 24 groupes (4 routes × 3 modes
   × deux contextes, cinq répétitions), mais n'atteste pas le SHA final. La
   tentative de mesure sur `4f4d91b0f` a bien construit Web, puis s'est arrêtée
   avant les échantillons, car le lancement local n'avait pas le profil serveur
   requis `next-start-candidate-build`. Il reste à relancer avec le serveur
   candidate correspondant, corriger et revalider les échecs visuels, publier
   puis constater la convergence Git.

## Réduction des ressources — lot du 3 décembre 2026

Le chrome conserve l'initialiseur de palette partagé et les hôtes fonctionnels.
Le chunk de fond vibrant n'est désormais demandé qu'en mode `exhaustif`, après
restauration de préférence et au premier temps de repos. Le chunk de reveal de
la homepage et son montage client sont supprimés; la revalidation d'activité
métier, déclenchée près du viewport, est conservée. Les liens ciblés de la
homepage vers des destinations à faible usage n'ont plus de prefetch
spéculatif.

Le benchmark candidat est attesté `DYNAMIC_CANDIDATE` au SHA
`e039a55131674b7d327b8ea9aacd4fc206b26845` (tree
`ee5ddfb7a3c2998402f9102b699105cd8d29088f`) dans
`artifacts/performance/2026-12-03T19-38-08.579Z/route-performance.json`.
Chromium desktop (1440 × 900) a mesuré 24 groupes (4 routes × 3 modes × cache
froid/chaud), 5 répétitions par groupe et aucune exclusion. En cache froid,
`minimaliste` et `sobre` ont chacun 1 015 octets de scripts et une requête de
moins qu'`exhaustif` sur chacune des quatre routes : `/` 926 835 / 63 contre
927 850 / 64; `/actions/map` 929 917 / 87 contre 930 932 / 88;
`/actions/new` 1 138 775 / 52 contre 1 139 790 / 53; `/reports` 1 057 655 / 67
contre 1 058 670 / 68. Le même écart de ressources apparaît en cache chaud.
Ces observations mesurent l'effet de ce candidat dans ce protocole; elles ne
représentent pas une économie globale de chargement.

Le transfert média mesuré est identique entre modes sur chaque route :
4 773 octets, pour respectivement 13, 31, 1 et 1 ressources média. Les tailles
de transfert restent ambiguës pour 12 ressources de `/`, 30 de `/actions/map`
et les ressources média rechargées depuis le cache; le zéro du transfert chaud
ne constitue donc pas une économie. `/actions/map` utilise 200 actions
synthétiques et l'interception Playwright désactive son cache HTTP : ses
échantillons froids/chauds ne sont pas comparables comme états de cache. Le
serveur n'avait pas de clés Clerk ni d'URL Supabase; les routes ont fourni leurs
états de repli, pas des données authentifiées ou une mesure représentative de
production. L'interaction de carte « ouvrir les filtres et saisir Paris » a
été exécutée pour les trois modes : le temps aller-retour Playwright médian
froid/chaud est 215,5/182,2 ms en `exhaustif`, 228,6/325,8 ms en
`minimaliste` et 227,2/187,1 ms en `sobre`. Ces durées incluent le transport de
l'automatisation; les entrées Event Timing ne sont pas de l'INP et les valeurs
ne montrent pas d'amélioration stable.

Le script ne mesure pas le CPU du navigateur. La mémoire disponible est le
heap JS approximatif de Chromium : les médianes sont identiques entre modes,
sauf la carte en `sobre` (+1,1 Mo par rapport aux deux autres modes). Les
longues tâches et LCP varient entre répétitions et ne montrent pas de gain
cohérent. Aucun gain énergétique n'est mesuré ni revendiqué. L'ancien rapport
du 1 décembre reste propre à son SHA et à son protocole. Vitest `4.1.12`, jsdom
`26.1.0`, Playwright et `@playwright/test` `1.65.2` sont présents conformément
au lockfile; aucune installation n'a été requise dans le checkout. La
mesure utilise un temps de stabilisation de 1,5 s mais aucun échantillonnage
CPU dédié au repos; l'activité facultative au repos reste donc à vérifier. La
réception reste ouverte : les échecs de convergence visuelle documentés plus
haut et les preuves navigateur restantes ne sont pas résolus par ce benchmark.

## Clôture requise

Conserver trois présentations avec parité de contenu, routes, CTA et permissions;
prouver la motion statique en mode sobre et les décors évitables; obtenir des
preuves navigateur et ressources comparables sur le candidat exact; mettre à
jour les owners CURRENT; publier sur `main` et vérifier `HEAD = origin/main`
avec avance/retard `0/0`. Après réussite, supprimer ce programme et sa ligne
dans l'index `documentation/specs/README.md`.
