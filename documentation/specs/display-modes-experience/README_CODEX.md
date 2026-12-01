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
   historique de 4e5ea3f0b3adcbccb129f638f11d5694bf80e05a compare 4 routes,
   3 modes et états cache froid/chaud, avec 5 répétitions. Les octets JS et le
   nombre de requêtes sont identiques par route entre modes; LCP, longues tâches
   et heap varient sans gain stable établi. Le navigateur n'était pas
   authentifié et Supabase n'était pas configuré. Le producteur existant a
   depuis été étendu pour observer les médias; produire cette mesure sur le
   candidat de clôture.
3. **Convergence visuelle — FAIL à diagnostiquer.** Le pilote exact
   `DYNAMIC_CANDIDATE` `cabd0c6162f7af37e6974dfb5a0ec34738dd3896` a fini avec
   14 PASS, 14 FAIL et 16 SKIP. Le diagnostic compact est
   `artifacts/ci/playwright-diagnostics/cabd0c6162f7af37e6974dfb5a0ec34738dd3896/local-6204-7340f897-9294-4819-bc11-0ae593c56000.json`.
   Les assertions de contraste ont échoué sur plusieurs surfaces et le
   symbole `✓` a été classé comme texte de contraste non mesurable. Les
   projets protégés n'étaient pas inclus. Accessibilité clavier/focus ciblée :
   8/8 PASS, avec résultat local non attesté par le runner dynamique.
4. **Documentation et publication — PARTIEL.** Les contrats et fiches
   `CURRENT` concernés ont été actualisés; l'audit de dérive Pages Site passe.
   Il reste à résoudre les échecs visuels, mesurer les médias sur le candidat
   final, revalider les scénarios nécessaires, publier et constater la
   convergence Git.

## Clôture requise

Conserver trois présentations avec parité de contenu, routes, CTA et permissions;
prouver la motion statique en mode sobre et les décors évitables; obtenir des
preuves navigateur et ressources comparables sur le candidat exact; mettre à
jour les owners CURRENT; publier sur `main` et vérifier `HEAD = origin/main`
avec avance/retard `0/0`. Après réussite, supprimer ce programme et sa ligne
dans l'index `documentation/specs/README.md`.
