# Réception I3 du design system Web

**Statut : `PARTIEL / BLOQUE` (campagne navigateur `SUSPENDED / NOT_RUN`).** I1/I2 sont intégrés et leurs candidats consommés. Le pilote navigateur couvre les 11 familles canoniques et les exceptions réellement retenues, avec les largeurs 390/768/1280/1440/1920, FR/EN, les trois modes et les thèmes disponibles (`mixed`, `dark`). La mesure compose les couleurs alpha sur les fonds DOM rendus et convertit les syntaxes CSS couleur via Canvas ; les gradients/images, filtres d'arrière-plan, pseudos peints, textes SVG, textes visuellement masqués et pictogrammes décoratifs sont qualifiés explicitement comme non mesurables.

### Lot I3 — État vérifié au 17 décembre 2026
- **Board dynamique** : régénéré via `npm run design-system:board` (`design-system-board.data.json`, `design-system-board.dynamic.html`) ; `generate-design-system-board.test.mjs` `11/11 PASS`.
- **Gouvernance design system et route-first** : `check:text-colors` `PASS`, `check-page-header-governance` `PASS` (exception QA `/preview/actions/new` alignée dans `UI_EXCEPTION_PAGES.md`), `check-disclosure-governance` `PASS`, `check-icons-governance` `PASS`, `check-motion-governance` `PASS` (marqueurs `progressive enhancement fail-open`, `requestAnimationFrame` et `remount` rétablis dans `MOTION_TRANSITIONS.md`), `check-indicators-governance` `PASS` (frontière `GamificationStatePill` et contrat 2 capsules `GeometryTooltipContent` alignés), `check-stack-doc-drift` `PASS`, `check:pages-site-drift` `PASS`.
- **Blocage E2E (`SUSPENDED / NOT_RUN`)** : conformément à `scripts/ci/e2e-campaign-policy.mjs` (fenêtre de suspension du `2026-12-13` au `2027-03-13` sans autorisation explicite E2E du propriétaire), `npm run test:e2e:visual-pilot` (`e2e/playwright.visual-pilot.config.ts`) est `SUSPENDED / NOT_RUN`. Les preuves navigateur exactes sur SHA publié (16 cellules publiques + 6 cellules protégées Clerk + couverture V8 ciblée sur candidat exact) ne peuvent donc pas être produites sans autorisation explicite E2E. Ce sous-dossier reste donc conservé en `PARTIEL / BLOQUE`.

Le board dynamique a été régénéré depuis les sources courantes ; son test de génération passe. `check:text-colors`, les contrôles ciblés et les cellules publiques de la matrice sont passés, mais les preuves restent liées au worktree et ne satisfont pas la réception sur un SHA publié. Deux exécutions du harness Clerk officiel ont échoué au setup authentifié (`main[data-display-mode]` non visible avant le délai de 30 s) : les six vues protégées correspondantes n'ont donc pas de preuve. Ne pas contourner l'authentification ni modifier son setup sans cause démontrée. Ce document conserve uniquement les preuves encore nécessaires à I3 ; les contrats durables appartiennent à `documentation/design-system/` et les comportements de page à leurs fiches route-first.

## Périmètre restant

- Vérifier les contrats existants du design system et leurs consommateurs réels après intégration des lots de pages ; corriger uniquement les écarts encore démontrés.
- Contrôler les exceptions documentées (homepage, explorer, Clerk, impression/export, admin, onboarding, légal et utilitaires) sans recopier les palettes, recettes ou contrats déjà présents dans les sources canoniques.
- Régénérer le board via `scripts/design/generate-design-system-board.mjs`. Ne jamais modifier les sorties générées à la main.
- Contrôler les exceptions de titres : les H1 privés de l'invitation sont désormais rendus par `PageHeader`, l'onglet Empreinte IA utilise un H2 sous le titre principal de Rapports ; les rendus documentaires, print, PDF/export, étapes internes et refus d'accès restent des exceptions de structure explicitement documentées.
- `audit:pages-site-drift` : PASS, aucune route, fiche, package, famille ni référence invalide. Les contrats de route et la réconciliation d'alias : 15/15 tests PASS. `/accueil` renvoie 404 et n'est pas une exception canonique ; le pilote ne le traite pas comme alias.
- `check:text-colors` : PASS après correction avec les tokens/classes sémantiques. Les tests UI ciblés : 4 fichiers, 14 tests PASS. La couverture V8 exacte des fichiers runtime touchés reste à produire.
- Première exécution des vues de familles : 16 cellules publiques PASS ; les captures du projet mobile sont sautées par la matrice déterministe. Les 6 cellules protégées n'ont pas démarré après l'échec du setup Clerk. Les preuves capturées ont `candidateSha: UNBOUND_WORKTREE` et ne sont pas recevables comme preuve du SHA final.
- Après la publication du candidat final, exécuter de nouveau le pilote complet sur son SHA : capturer chaque vue desktop/mobile nécessaire, vérifier les surfaces protégées par le setup Clerk officiel, et conserver les traces JSON/screenshot des mesures, focus clavier, reduced motion, débordements et contrastes réellement rendus.
- Préserver la matrice UI/UX gelée, la navigation, les CTA, les couleurs métier et les décisions déjà validées. Aucun changement Mobile, métier ou AuthZ sans dépendance démontrée.

## Preuves manquantes et clôture

### Diagnostic Clerk commun — 1 décembre 2026

Sur le candidat `2b14f08f3110116715ca319ccbc9fd2b1b74745c`, le test dynamique
`reuse` résout `next/package.json` depuis `apps/web` vers le paquet du checkout
canonique ; aucun défaut de lien Next n'y est reproduit. Le processus candidat
n'hérite d'aucune variable Clerk dans l'environnement local observé.
`apps/web/.env.local` est ignoré par Git : il existe dans le checkout canonique
mais pas dans l'arbre candidat. Le serveur Next et le setup Clerk résolvaient
donc un fichier absent depuis le candidat. Le helper partagé
`e2e/clerk-environment.mjs` charge désormais en mémoire le fichier canonique
uniquement pour un `DYNAMIC_CANDIDATE` dont les chemins concordent et refuse une
paire Clerk partiellement héritée. Ses tests unitaires passent 4/4 ; la reprise
du flux browser public et authentifié sur le nouveau SHA reste requise. Les
préfixes test ne prouvent pas l'appartenance à la même instance ; cette preuve
viendra du parcours Clerk officiel atteignant une route rendue par Auth serveur.

Réception actualisée au candidat `121dbbd30544166ba3e180d549110fe77e534038` :
le helper charge le `.env.local` canonique en mémoire dans `DYNAMIC_CANDIDATE`;
les tests du helper passent 4/4. Le test public homepage ciblé passe sur
Chromium, Firefox et WebKit avec dépendances `isolated`. Le harness officiel
Clerk termine et reçoit `/dashboard` avec HTTP 200 et surface authentifiée
côté serveur. Sur `fce248f228d96a0577ffe056455ad7d4bcfbcad1`, le client Clerk
était chargé, avec un utilisateur et une session active ; le test
Administration/Partenaires réutilisant l'état Clerk échouait d'abord sur son
ancien chemin de fichier ; `resolveClerkRunArtifacts()` l'a corrigé. Sa
réexécution a ensuite échoué sur la persistance du thème, avant les assertions
Admin/Partenaires. Ces assertions restent présentes et sont désormais un test
indépendant. Sur le candidat exact `e644815f`,
le scénario Clerk officiel atteint `/dashboard` et le scénario autonome valide
les accès Administration et Partenaires avec l'identité persistante autorisée
(`4/4 PASS`, setup et teardown inclus). Le smoke public homepage passe également
sur Chromium, Firefox et WebKit (`3/3 PASS`). La campagne Web commune de
compatibilité reste `101/129 PASS`, `28 FAIL` sur son candidat
`121dbbd30544166ba3e180d549110fe77e534038` ; elle n'est pas une preuve de
réception I3 et ses échecs UI sont consignés dans
`documentation/specs/cross-platform-compatibility/README_CODEX.md`.

La réception finale reste ouverte tant que la couverture V8 ciblée, les preuves des six scénarios authentifiés, les captures représentatives de chaque famille et exception, et les mesures AA rendues ne sont pas obtenues sur un SHA candidat exact. L'exécution Clerk échouée reste une preuve `FAIL`, pas un succès ni une autorisation de contourner AuthN. Le board a été régénéré et son test de génération passe. Ne pas rejouer les candidats I1/I2 ou leurs patches documentaires consommés. Mettre à jour leurs owners canoniques dans le lot qui corrige un comportement durable.

**STOP CONDITION :** consommateurs concernés cohérents avec les contrats canoniques, validations comportementales et couverture ciblée satisfaites pour les fichiers modifiés, preuves navigateur réelles et board régénéré, références documentaires contrôlées, publication vérifiée. Après réception complète, supprimer ce sous-dossier.
