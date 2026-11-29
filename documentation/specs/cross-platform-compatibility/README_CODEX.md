# Compatibilité Web, portabilité et sobriété

**Statut : CANDIDATE / PLAN.** Base : `534e530bfb893eccd29438c2b6353aa394e445b4`. Périmètre : Web et outils du monorepo, pas le runtime Expo natif.

## Décision

EXTEND_EXISTING : Playwright, scripts Node, documentation des tests et CI existants. Aucun nouveau framework, aucune détection d'OS client, aucun changement de permissions ou de données. Les modes exhaustif/minimaliste/sobre restent des préférences de présentation, sans retrait de fonctions. Cible : versions maintenues de Chrome/Edge, Firefox/ESR et Safari satisfaisant le plancher de la stack (Tailwind v4 : Chrome 111, Safari 16.4, Firefox 128). Voir https://tailwindcss.com/docs/compatibility et https://playwright.dev/docs/browsers. Chromium et WebKit Playwright ne prouvent pas chaque navigateur commercial ni Safari réel.

Le patch ajoute trois projets publics dans la configuration principale et réutilise six suites existantes (navigation, cookies, formulaires, carte, rapports, impression simulée, homepage). Le script npm habituel test:e2e reste inchangé ; une invocation Playwright sans sélection de projet inclurait aussi les nouveaux projets. Le patch rend dev:strict indépendant du shell et conserve DEV_STRICT_PORT pour les callers existants. Les tests Node ajoutent des assertions de refus du port occupé et d'ouverture macOS/Linux. Les suites publiques n'utilisent pas le setup Clerk ; garder la portée des fixtures existantes. Les tests de PDF avec print simulé ne prouvent pas l'impression native.

Preuves à la préparation : lecture des sources sur la base, comparaison des blobs lors de l'avancement de main, reconstruction ligne à ligne du diff, parsing JSON et SHA-256 des sources, patch et résultats attendus. Hooks locaux et exécution Playwright indisponibles dans l'environnement de préparation (pas de checkout réseau). Aucun résultat de performance ni incompatibilité runtime navigateur n'est affirmé. Exécuter la campagne et les tests Node sur le candidat avant intégration.

## Lot 01 : intégration du candidat et preuve navigateur

```text
Intègre 01-browser-and-dev-portability.patch après vérification du manifeste et des changements concurrents. Exécute node --test scripts/dev/dev-with-fallback-port.test.mjs, vérifie la configuration TypeScript et les projets Playwright, puis exécute npm run test:e2e:compat sur Chromium, Firefox et WebKit. Installer les moteurs avec Playwright existant. PUBLIC, AUTH_MODE NONE, URL locale réelle, PERSISTENCE NONE/REMOTE_READONLY selon les fixtures ; préserver les garde-fous. Corrige uniquement les incompatibilités reproduites. Ne pas affaiblir les tests ni publier d'artefacts sensibles. Conserve les preuves par moteur/OS/version/SHA, en distinguant fixture, mock et intégration. STOP : patch consommé, tests Node et campagne effectivement exécutés, résultats et blocages exacts établis, publication conforme. Si un résultat ne peut pas être produit, ne pas déclarer la compatibilité validée.
```

## Lot 02 : portabilité et CI

```text
Étends les owners existants de la sélection E2E et de la CI pour lancer la campagne ciblée sur les trois moteurs dans FULL/RELEASE, sans nouvelle CI persistante ni duplication de la suite complète. Installer uniquement les moteurs nécessaires aux projets sélectionnés ; conserver les permissions et l'export de preuves sûr. Vérifie les commandes npm powershell/pwsh, hooks, chemins, encodage, processus et dépendances natives sur Windows/macOS/Linux. Garde les .bat facultatifs, corrige les causes reproduites et ajoute une matrice OS légère de tests Node sans secrets, sur déclenchement proportionné. STOP : validation de la sélection CI, hooks et commandes prouvées sur les OS réellement testés, écarts restants explicites, documentation TESTING.md et owners concernés alignés. Ne pas modifier les protections ou contourner les hooks.
```

## Lot 03 : parcours authentifiés et performances

```text
Complète les preuves des parcours critiques authentifiés avec le harness Clerk Development canonique et la lane Supabase éphémère pour les mutations ; isoler sessions/fixtures par moteur si nécessaire, sans élévation ni export de storageState. Vérifie connexion, reprise de brouillon, permissions/refus, fichiers, géolocalisation accordée/refusée, carte et partage. Safari réel macOS/iOS, Chrome/Edge et Firefox ESR maintenus : validations manuelles ciblées selon accès. Un moteur WebKit émulé ne constitue pas un appareil réel. Mesure sur /actions/map, /actions/new, /reports et / : mêmes données, viewport, mode, cache froid/chaud séparés et répétitions documentées ; LCP, CLS, INP ou proxy explicitement nommé, octets, requêtes, mémoire/CPU si fiables, carte sans WebGL compatible. Le throttling n'est pas un PC physique. Corrige seulement les goulots et incompatibilités reproduits, sans suppression fonctionnelle. STOP : résultats par environnement, mesures avant/après justifiant les changements, défauts critiques résolus ou blocages démontrés, contrat et preuves durables intégrés aux owners ; retirer le candidat et sa ligne d'index seulement après réception.
```

Les trois lots sont ordonnés. Ne pas réappliquer un candidat consommé. Le contrat durable va dans TESTING.md et les owners de performance/architecture existants. Aucun statut CURRENT avant preuve appropriée.
