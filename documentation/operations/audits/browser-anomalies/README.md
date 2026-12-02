# Anomalies navigateur

Registre généré depuis les diagnostics Playwright compacts attestés et les anomalies conservées. Ne pas modifier ce fichier directement ; utiliser la commande de génération documentée.

Total : **21** — OPEN 15 · INVESTIGATING 5 · BLOCKED 1 · FIXED 0 · VERIFIED 0.

## Campagnes historiques importées

- compatibility-2026-12-01-121dbbd — 101/129 PASS, 28 FAIL (Chromium 6, Firefox 14, WebKit 8).
  - Source : documentation/specs/cross-platform-compatibility/README_CODEX.md. Le résumé documenté existe, mais aucun diagnostic compact exploitable ni détail par cas n’a été conservé.

## Anomalies ouvertes et suivies

### BA-03A574E0954F — OPEN · P2 · test

- Page / fonctionnalité : family-legal / family-legal
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-legal WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-legal › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-233818533D70 — OPEN · P3 · test

- Page / fonctionnalité : desktop-chromium / desktop-chromium
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : [32m"rendered"[39m
- Observé : [31mundefined[39m
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › contrast instrument matches calibrated WCAG 2.2 fixtures › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-3D54A738FD78 — INVESTIGATING · P3 · test

- Page / fonctionnalité : Navigation et géométrie / comparaison d’URL et mesure de géométrie
- Domaine / composant : browser-assertions / assertions E2E (fichiers exacts non conservés)
- Navigateurs : firefox
- Attendu : Les assertions comparent les paramètres URL selon le contrat et tolèrent les écarts géométriques compatibles avec la précision mesurée.
- Observé : Une comparaison d’ordre de paramètres URL et un écart géométrique inférieur à 0,00002 px ont échoué.
- Diagnostic : hypothèse non prouvée — Ces échecs sont compatibles avec une assertion trop stricte ; aucun défaut navigateur n’est démontré.
- Preuves : npm run test:e2e:compat — campagne isolée, documentation/specs/cross-platform-compatibility/README_CODEX.md
- Correction envisagée : Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.

### BA-4B6E627EDC67 — OPEN · P2 · test

- Page / fonctionnalité : family-reseau-discussions / family-reseau-discussions
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-reseau-discussions WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-reseau-discussions › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-587FCA9B18D8 — OPEN · P2 · test

- Page / fonctionnalité : family-homepage / family-homepage
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-homepage WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-homepage › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-6F6AEC2527CC — INVESTIGATING · P2 · runtime

- Page / fonctionnalité : Chat / chargement des chunks JavaScript
- Domaine / composant : chat-loading / chargement des chunks chat (fichier runtime non identifié)
- Navigateurs : firefox
- Attendu : Les chunks JavaScript du chat sont servis avec un type MIME exécutable.
- Observé : Trois chargements de chunk chat Firefox ont été observés en MIME `text/plain`.
- Diagnostic : hypothèse non prouvée — Le symptôme HTTP est rapporté, mais sa cause et son rattachement au runtime applicatif ou au serveur candidat ne sont pas établis.
- Preuves : npm run test:e2e:compat — campagne isolée, documentation/specs/cross-platform-compatibility/README_CODEX.md
- Correction envisagée : Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.

### BA-883741C7A015 — INVESTIGATING · P2 · test

- Page / fonctionnalité : Annuaire, Partenaires et formulaire Terrain / sélecteurs et données de test navigateur
- Domaine / composant : public-e2e-tests / scénarios E2E publics (fichiers exacts non conservés)
- Navigateurs : chromium, firefox, webkit
- Attendu : Les parcours ciblés utilisent des sélecteurs présents et des fixtures correspondant à l’état affiché.
- Observé : Des sélecteurs Annuaire/Partenaires et du formulaire Terrain étaient absents dans les tests publics.
- Diagnostic : hypothèse non prouvée — Le rapport historique ne permet pas de trancher entre dérive du test, fixture et contrat de surface.
- Preuves : npm run test:e2e:compat — campagne isolée, documentation/specs/cross-platform-compatibility/README_CODEX.md
- Correction envisagée : Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.

### BA-8A138724BD03 — INVESTIGATING · P2 · infrastructure

- Page / fonctionnalité : Navigation et consentement / chargement de pages et contrôle de consentement
- Domaine / composant : browser-navigation / scénarios E2E multi-navigateurs (fichiers exacts non conservés)
- Navigateurs : chromium, firefox, webkit
- Attendu : La navigation et les interactions de consentement terminent dans les délais du scénario.
- Observé : Des navigations et interactions de consentement ont expiré dans la campagne.
- Diagnostic : hypothèse non prouvée — Un timeout est observé, mais les diagnostics disponibles ne permettent pas de distinguer lenteur du test, runner ou défaut runtime.
- Preuves : npm run test:e2e:compat — campagne isolée, documentation/specs/cross-platform-compatibility/README_CODEX.md
- Correction envisagée : Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.

### BA-8E3F08BBD7D8 — OPEN · P2 · test

- Page / fonctionnalité : exception-explorer-sommaire / exception-explorer-sommaire
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: exception-explorer-sommaire WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · exception-explorer-sommaire › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-8FB364B61546 — OPEN · P2 · test

- Page / fonctionnalité : desktop-chromium / desktop-chromium
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : [32m1.91[39m
- Observé : [31m4.0041069566148515[39m
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › contrast instrument matches calibrated WCAG 2.2 fixtures › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json; desktop-chromium › visual-regression-primitives.spec.ts › contrast instrument matches calibrated WCAG 2.2 fixtures › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json; desktop-chromium › visual-regression-primitives.spec.ts › contrast instrument matches calibrated WCAG 2.2 fixtures › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-A4B34B8E5FBD — BLOCKED · P2 · infrastructure

- Page / fonctionnalité : Playwright runner / Playwright runner
- Domaine / composant : browser-infrastructure / inconnu
- Navigateurs : inconnu
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: http://localhost:3000/ is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.
- Diagnostic : hypothèse non prouvée — Un conflit local de ressource/runner est indiqué par le diagnostic ; la cause et son propriétaire ne sont pas établis.
- Preuves : Playwright runner, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-B88CBBF6EB22 — OPEN · P2 · test

- Page / fonctionnalité : exception-reports-impact / exception-reports-impact
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: exception-reports-impact WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium-authenticated › visual-regression-primitives.spec.ts › visual family evidence · exception-reports-impact @protected › desktop-chromium-authenticated, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-C018C404153B — OPEN · P2 · test

- Page / fonctionnalité : clerk-setup / clerk-setup
- Domaine / composant : browser-tests / global.setup.ts
- Navigateurs : inconnu
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: apps/web/.env.local is required for the official Clerk E2E harness.
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : clerk-setup › global.setup.ts › global setup › clerk-setup, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-C6708B6CC555 — OPEN · P2 · test

- Page / fonctionnalité : family-auth-onboarding / family-auth-onboarding
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-auth-onboarding WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-auth-onboarding › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-D2869814D896 — OPEN · P2 · test

- Page / fonctionnalité : family-apprendre / family-apprendre
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-apprendre WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-apprendre › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-DBFDB0FC8BF7 — OPEN · P2 · test

- Page / fonctionnalité : family-administration / family-administration
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-administration WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium-authenticated › visual-regression-primitives.spec.ts › visual family evidence · family-administration @protected › desktop-chromium-authenticated, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-EEC40F53EFFA — OPEN · P2 · test

- Page / fonctionnalité : family-systeme / family-systeme
- Domaine / composant : browser-tests / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Respecter le contrat du scénario Playwright.
- Observé : Error: family-systeme WCAG AA contrast failures
- Diagnostic : hypothèse non prouvée — Le diagnostic établit un échec de scénario, mais pas une régression runtime.
- Preuves : desktop-chromium › visual-regression-primitives.spec.ts › visual family evidence · family-systeme › desktop-chromium, artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json
- Correction envisagée : Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.

### BA-F01000000001 — OPEN · P2 · accessibility

- Page / fonctionnalité : Administration / mesure de contraste des textes
- Domaine / composant : accessibility / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Mesurer le contraste des textes visibles ou démontrer leur occultation.
- Observé : 15 candidats signalés MEASUREMENT_UNAVAILABLE (visible-glyph-mask-not-detected); la conformité AA n'est pas établie.
- Diagnostic : hypothèse non prouvée — L'instrument n'a pas détecté le masque de glyphes; l'occultation n'est pas démontrée.
- Preuves : family-administration · mesure de contraste, UNBOUND_WORKTREE · run local 24380 · /admin · 1920px
- Correction envisagée : Fiabiliser la mesure puis réévaluer les textes concernés; ne pas les exempter sans preuve d'occultation.

### BA-F01000000002 — OPEN · P2 · accessibility

- Page / fonctionnalité : Rapports / mesure de contraste des textes
- Domaine / composant : accessibility / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Mesurer le contraste des textes visibles ou démontrer leur occultation.
- Observé : 3 candidats signalés MEASUREMENT_UNAVAILABLE (visible-glyph-mask-not-detected); la conformité AA n'est pas établie.
- Diagnostic : hypothèse non prouvée — L'instrument n'a pas détecté le masque de glyphes; l'occultation n'est pas démontrée.
- Preuves : exception-reports-impact · mesure de contraste, UNBOUND_WORKTREE · run local 24380 · /reports · 1280px
- Correction envisagée : Fiabiliser la mesure puis réévaluer les textes concernés; ne pas les exempter sans preuve d'occultation.

### BA-F01000000003 — OPEN · P2 · accessibility

- Page / fonctionnalité : Explorer / mesure de contraste des textes
- Domaine / composant : accessibility / visual-regression-primitives.spec.ts
- Navigateurs : chromium
- Attendu : Mesurer le contraste des textes visibles ou démontrer leur occultation.
- Observé : 6 candidats signalés MEASUREMENT_UNAVAILABLE (visible-glyph-mask-not-detected); la conformité AA n'est pas établie.
- Diagnostic : hypothèse non prouvée — L'instrument n'a pas détecté le masque de glyphes; l'occultation n'est pas démontrée.
- Preuves : exception-explorer-sommaire · mesure de contraste, UNBOUND_WORKTREE · run local 27028 · /explorer · 390px
- Correction envisagée : Fiabiliser la mesure puis réévaluer les textes concernés; ne pas les exempter sans preuve d'occultation.

### BA-FCE11BC7C28D — INVESTIGATING · P2 · compatibility

- Page / fonctionnalité : Feedback et préférences / interactions Feedback, préférences et calques
- Domaine / composant : cross-browser-interactions / scénarios E2E (fichiers exacts non conservés)
- Navigateurs : chromium, firefox, webkit
- Attendu : Les interactions ciblées restent fonctionnelles dans chaque projet navigateur.
- Observé : Des interactions Feedback et préférences, ainsi qu’une interaction de calque WebKit, figurent parmi les échecs rapportés.
- Diagnostic : hypothèse non prouvée — Le résumé historique ne contient pas les assertions ni les traces nécessaires pour attribuer ces échecs au runtime, aux tests ou à l’infrastructure.
- Preuves : npm run test:e2e:compat — campagne isolée, documentation/specs/cross-platform-compatibility/README_CODEX.md
- Correction envisagée : Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.

## Actualisation et sélection

Le reporter enregistre toutes les signatures attestées avant la troncature du diagnostic compact et avant la rétention. Les anciennes anomalies et les incertitudes historiques sont conservées.

```bash
npm run browser:anomalies:generate
```

Le JSON conserve les anomalies absentes des campagnes récentes. Les environnements absents des diagnostics restent `null`. Les statuts se changent avec `node scripts/ci/browser-anomaly-registry.mjs status <ID> <STATUT>` ; le passage à `VERIFIED` exige `sha=… scenario=… reference=… corrected=true behavioral=true`.

Sélectionner un futur chantier sans campagne globale : `node scripts/ci/browser-anomaly-registry.mjs select <champ> <valeur>`, avec `page`, `domain`, `priority`, `browser` ou `cause`.
