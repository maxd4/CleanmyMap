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
3. **Convergence visuelle — FAIL.** Le run local protégé du SHA
   `5206baaed036dd06eb24550bde1d04fca677743e` a terminé avec 4 PASS, 6 FAIL,
   0 SKIP. Diagnostic compact :
   `artifacts/ci/playwright-diagnostics/unverified/local-23764-f0582a6a-6cbe-4d30-9791-1d10a203209d.json`;
   portée `WORKTREE_LIVE`, non attestée comme `DYNAMIC_CANDIDATE`. Le compte
   E2E persistant existant avait déjà le rôle `admin`; aucune élévation n'a été
   faite. Le setup a atteint le tableau de bord authentifié et les tests ont
   rejoint les surfaces protégées. Les échecs portent sur contraste AA ou texte
   dégradé non mesurable dans Agir, Cartographie/impact, Administration,
   Impression, Reports et Partenaires. Le compte temporaire initial ne disposait
   pas du rôle requis pour l'administration; le run avec le compte persistant
   préautorisé a passé ce contrôle d'accès et échoué ensuite sur le contraste.
   Le setup temporaire initial a confirmé
   `CLERK_TEMPORARY_CLEANUP_MANAGED_USER=DELETE_CONFIRMED`.
   La campagne clavier/focus/reduced-motion distincte reste à 8/8 PASS, mais
   n'est pas une preuve globale d'accessibilité visuelle.
4. **Documentation et publication — PARTIEL.** Les contrats et fiches
   `CURRENT` concernés sont actualisés; l'audit de dérive Pages Site passe.
   Le producteur ressources a mesuré les transferts sur le SHA `430547e`, mais
   pas sur le candidat final. Il reste à corriger et revalider les échecs
   visuels sur un candidat attesté, mesurer les ressources sur ce candidat,
   publier et constater la convergence Git.

## Clôture requise

Conserver trois présentations avec parité de contenu, routes, CTA et permissions;
prouver la motion statique en mode sobre et les décors évitables; obtenir des
preuves navigateur et ressources comparables sur le candidat exact; mettre à
jour les owners CURRENT; publier sur `main` et vérifier `HEAD = origin/main`
avec avance/retard `0/0`. Après réussite, supprimer ce programme et sa ligne
dans l'index `documentation/specs/README.md`.
