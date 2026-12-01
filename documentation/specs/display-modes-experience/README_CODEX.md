# Réception des modes d’affichage Web

**État : réception ouverte; les 19 candidats de code sont consommés et retirés.**
Les contrats durables sont dans [DISPLAY_MODES_CANONICAL](../../design-system/DISPLAY_MODES_CANONICAL.md),
[MOTION_TRANSITIONS](../../design-system/MOTION_TRANSITIONS.md) et les fiches
`/reglages` et `/sections/gamification`.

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

## Clôture requise

Conserver trois présentations avec parité de contenu, routes, CTA et permissions;
prouver la motion statique en mode sobre et les décors évitables; obtenir des
preuves navigateur et ressources comparables sur le candidat exact; mettre à
jour les owners CURRENT; publier sur `main` et vérifier `HEAD = origin/main`
avec avance/retard `0/0`. Après réussite, supprimer ce programme et sa ligne
dans l'index `documentation/specs/README.md`.
