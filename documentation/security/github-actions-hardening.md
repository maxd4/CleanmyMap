# Durcissement GitHub Actions

Ce document distingue les protections versionnées des paramètres de dépôt
GitHub lus à distance. Il décrit le contrat courant sans exposer de secret.

## Protections versionnées

- `ci.yml` et `codeql.yml` ne se déclenchent que pour `main` et les pull requests
  ciblant `main`; les workflows Scorecard, ZAP et zizmor ont chacun leur
  déclenchement spécialisé documenté ci-dessous et ne modifient pas les règles
  de protection de `main`.
- Le workflow CodeQL versionné analyse `javascript-typescript`, le Python de
  maintenance (les fichiers suivis sous `maintenance/python`) et les workflows
  et métadonnées GitHub Actions (`actions`), avec les suites
  `security-extended,security-and-quality`. L’autobuild reste limité à la lane
  JavaScript/TypeScript ; Python et Actions sont analysés sans étape de build.
- CodeQL conserve son périmètre de fichiers suivis par les extracteurs ; aucune
  inclusion volontaire de caches, artefacts générés ou dépendances vendorisées
  n’est ajoutée.
- Les références `uses:` sont contrôlées par `npm run check:github-actions` et
  doivent être épinglées sur un commit SHA complet.
- Chaque workflow doit déclarer explicitement des permissions top-level,
  normalement `permissions: {}`, puis accorder uniquement les droits
  nécessaires au niveau du job. `pull_request_target` et les permissions
  globales `read-all`/`write-all` sont refusés par le contrôle local.
- Les valeurs de SHA utilisées par le script de détection de périmètre CI passent
  par des variables d'environnement plutôt que par interpolation directe dans le
  shell.
- Les jobs gardent des permissions minimales et la concurrence annule les runs
  obsolètes.
- La lane E2E persistante utilise Clerk Development réel et une instance
  Supabase éphémère; aucun credential de Production n'est injecté.
- Les artefacts Playwright authentifiés bruts ne sont jamais publiés. La lane
  construit `artifacts/ci/public-evidence/<githubRunId>/` sous réservation de
  quota à partir d'une allowlist, exécute
  `scripts/checks/check-public-e2e-artifact.mjs`, puis téléverse uniquement ce
  staging validé. Les `storageState`, cookies, sessions, traces, HAR, vidéos,
  dumps réseau, headers, logs sensibles et tokens sont exclus même lorsque les
  E2E ou leur teardown échouent.
- Le build CI reçoit uniquement les variables publiques de build
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` et `CONTACT_EMAIL`;
  aucune `service_role` n’est injectée.
- La lane `e2e-supabase.yml` échoue explicitement pour une Pull Request issue
  d'un dépôt externe avant l'étape qui consomme les secrets Clerk Development;
  elle ne transforme pas l'absence de secrets d'un fork en succès silencieux.
- `npm run release:check -- --sha=<sha> --target=production` exige une preuve
  FULL version 2 liée au SHA exact, la présence de tous les contrôles FULL,
  l'absence de contrôles échoués, bloqués, non lancés ou classés `preexisting`,
  ainsi que la provenance `maxd4/CleanmyMap` sur `main` avec un SHA
  `origin/main` égal au candidat. La cible Vercel attendue `production` doit
  être explicitement égale à la cible réellement fournie au contrôle pour le
  projet `web`/`apps/web`. `git.deploymentEnabled: false` reste requis.

## Contrôles planifiés et audit de couverture

- [`scorecard.yml`](../../.github/workflows/scorecard.yml) exécute OpenSSF
  Scorecard chaque semaine et sur demande. Il produit un JSON informatif dans
  un artefact à courte rétention, sans `publish_results`, sans `id-token`, sans
  `security-events: write` et sans statut de merge.
- [`zizmor.yml`](../../.github/workflows/zizmor.yml) s'exécute seulement lorsque
  les workflows changent, sur `main`, ou sur demande. L'action est épinglée,
  utilise la version `1.30.1`, désactive les audits en ligne et reste en mode
  console informatif (`advanced-security: false`). L'étape zizmor porte seule
  `continue-on-error: true` : ses findings restent visibles dans les logs sans
  rendre le workflow rouge, tandis que le checkout et la configuration du
  workflow restent bloquants. Aucun finding n'est ignoré ni filtré.
- L'exécution ponctuelle de `zizmor 1.30.1` sur les workflows actuels a trouvé
  `adhoc-packages` sur l'installation globale `gitnexus@1.6.12` de `ci.yml`.
  Cette classe signale l'installation hors manifeste verrouillé et la résolution
  transitive non contrôlée ; elle n'est pas couverte par
  `scripts/checks/check-github-actions-security.mjs`, qui contrôle les SHA,
  permissions, secrets et credentials de checkout. Les alertes CodeQL ouvertes
  ne couvrent actuellement pas ce cas sur les workflows. Le contrôle zizmor est
  donc conservé comme détection ciblée, sans allowlist et sans gate de merge.

Ce lot n'ajoute ni SBOM permanent ni workflow SLSA.

## Paramètres GitHub observés

Lecture GitHub effectuée le 14/10/2026 :

- Actions activées ;
- actions autorisées : `all` ;
- obligation de SHA côté dépôt : désactivée ;
- permissions par défaut des workflows : `read` ;
- approbation des Pull Requests de contributeurs externes : `first_time_contributors` ;
- secret scanning et push protection activés ;
- mises à jour de sécurité Dependabot activées ;
- 0 alerte Dependabot ouverte, 11 alertes CodeQL ouvertes et 0 alerte Secret
  Scanning ouverte au moment de la lecture ; ces compteurs sont un snapshot et
  ne remplacent pas le triage courant ;
- workflow CodeQL versionné conservé ; le `default setup` CodeQL est distinct
  et reste `not-configured` ;
- ruleset actif `Protect main history` ciblant `refs/heads/main`, avec
  suppression et mise à jour non-fast-forward interdites ;
- ruleset actif `main — owner-only updates` ciblant la branche par défaut, avec
  mise à jour réservée au rôle propriétaire ;
- suppression de `main` interdite ;
- push fast-forward direct autorisé ; aucune Pull Request, approbation ou
  required status check n'est imposée par ces rulesets ; l'API de protection de
  branche classique ne déclare pas `main` comme branche protégée.

Lecture Vercel effectuée le 14/10/2026 :

- projet lié `web` dans l'équipe attendue, `rootDirectory: apps/web` ;
- `git.deploymentEnabled: false` côté dépôt ;
- `createDeployments: disabled`, `requireVerifiedCommits: true` et
  `gitForkProtection: true` côté projet distant ;
- l'environnement de release attendu reste `production`; les environnements
  Preview et Development ne sont pas des cibles de promotion par défaut.

Ces réglages vivent dans GitHub et doivent être relus via l'API avant toute
conclusion sur leur état. Les checks locaux ne prétendent pas vérifier le
ruleset distant. Les contrôles versionnés ne peuvent pas activer ou modifier ces
réglages.

Durcissements nécessitant une décision GitHub/Vercel séparée :

- limiter `allowed_actions` aux actions approuvées et activer l'exigence
  distante de SHA complet ;
- ajouter un required status check et, si le modèle de publication évolue,
  imposer Pull Request et approbation avant mise à jour de `main` ;
- confirmer opérationnellement la séparation des secrets Preview/Production et
  l'identité du projet Vercel avant toute promotion.

## Dépendances

L’override du workspace mobile pour `tar` est passé de `7.5.16` à `7.5.22`, ce qui
supprime localement l’alerte critique `tar`. Le reste de l’audit npm implique
notamment des mises à niveau majeures d’Expo/React Native et doit faire l’objet
d’un lot séparé avec validation mobile.

## Validation locale

```bash
npm run check:github-actions
npm run check:public-e2e-artifact
npm run check:devcontainer
npm run security:secrets
npm run test:security
npm run typecheck -w apps/mobile
```

Les alertes CodeQL ouvertes doivent être revalidées par une future analyse
autorisée. Aucun run GitHub n’est déclenché par ce document.
