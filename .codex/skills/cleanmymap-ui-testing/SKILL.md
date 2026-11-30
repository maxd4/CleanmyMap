---
name: cleanmymap-ui-testing
description: "Utiliser quand une tâche CleanMyMap exige une vérification navigateur, Playwright, capture, comparaison visuelle, parcours protégé ou reproduction UI locale."
category: repository
risk: safe
source: local
tags: "[ui, browser, playwright, screenshots, clerk, regression]"
---

# CleanMyMap — validation UI et navigateur

## Procédure canonique de revue

Pour une revue UX CleanMyMap, appliquer la méthode commune de
[`documentation/design-system/Design-system.md`](../../../documentation/design-system/Design-system.md), section 12, et distinguer les niveaux de preuve définis dans
[`documentation/development/TESTING.md`](../../../documentation/development/TESTING.md).
Ce skill conserve son routage de harness et ses exigences de preuve ; il ne
crée pas de seconde charte. Les références Apple servent de méthode lorsqu'elles
sont effectivement consultées, sans imposer de composant ou de capacité Apple
absente de la surface Web ou React Native revue.

## But

Choisir le bon harness d'authentification et produire une preuve visuelle/comportementale correspondant réellement à la surface testée.

## Classifier la surface avant le test

```text
PUBLIC
PROTECTED_SERVER_ONLY
PROTECTED_CLERK_CLIENT
PROD_SMOKE
E2E_MUTABLE_SUPABASE
```

### PUBLIC

Aucune AuthN. Utiliser le navigateur ou Playwright sans bypass.

### PROTECTED_SERVER_ONLY

AuthN/AuthZ côté serveur uniquement. Utiliser le lanceur local canonique avec le bypass de développement et le **rôle minimal** requis.

### PROTECTED_CLERK_CLIENT

La surface dépend de `useUser`, `useAuth`, `SignedIn/SignedOut`, UI Clerk ou d'une vraie session navigateur. Le bypass serveur ne suffit pas. Utiliser le harness Clerk Development prévu par le dépôt, sur `localhost:3000` lorsque le contrat l'impose.

### PROD_SMOKE

Utiliser uniquement le protocole production documenté ; aucun bypass local.

### E2E_MUTABLE_SUPABASE

Uniquement dans la lane CI éphémère prévue. Ne pas installer ni démarrer un Supabase local/Docker pour contourner cette frontière.

## Annonce minimale

Avant une validation navigateur, expliciter :

```text
AUTH_SURFACE: PUBLIC | PROTECTED_SERVER_ONLY | PROTECTED_CLERK_CLIENT | PROD_SMOKE | E2E_MUTABLE_SUPABASE
BROWSER_HARNESS: integrated browser | Playwright | Clerk Development
AUTH_MODE: NONE | DEV_BYPASS | CLERK_DEVELOPMENT
HOST_URL: actual URL used
ROLE: actual or simulated role
PERSISTENCE: NONE | REMOTE_READONLY | CI_EPHEMERAL
```

## Règles

- Pour les tests/captures locaux, initialiser avant la première navigation le
  contrat réel via `e2e/browser-validation-consent.mjs` et les fixtures/configs
  Playwright existants : `choice: rejected`, `timestamp: Date.now()`,
  `analytics: false`, `ageBand: unknown`, avec cookies synchronisés. Le helper
  n'émet cet état que pour `localhost`/`127.0.0.1`. Les validations navigateur
  interactives doivent créer un contexte local neuf et appliquer ce même état
  avant `newPage()` ou toute navigation. Pour les tests dédiés au consentement
  ou à la première visite, appeler `startWithoutCookieConsent(page)` avant le
  premier `goto` et vérifier le parcours sans choix préenregistré. Ne jamais
  masquer la bannière par CSS ni cliquer systématiquement dessus après le
  chargement pour simuler cette initialisation.

- Ne jamais injecter de clés Clerk Production dans localhost.
- Pour la lane Clerk officielle, utiliser `CMM_DISABLE_DEV_AUTH_BYPASS=1`.
- Le bypass ne doit modifier ni les permissions métier ni les contrôles centraux AuthN/AuthZ.
- Distinguer problème de session, boot Clerk, AuthZ, permission navigateur et environnement hôte.
- Tester les états pertinents : chargement, vide, erreur, accès refusé, succès et responsive selon le changement.
- Pour une régression navigateur reproductible ou une évolution critique d'un
  parcours/contrat API, écrire le scénario BDD et son résultat attendu avant le
  changement, puis suivre RED/GREEN/REFACTOR selon
  [`TESTING.md`](../../../documentation/development/TESTING.md). Un échec RED
  prouve le défaut visé ; ne pas en fabriquer pour un invariant déjà présent.
  Les changements purement visuels ne requièrent pas un TDD strict ; leur
  preuve reste visuelle lorsque c'est ce que le contrat demande.
- Pour un runtime UI instrumentable créé ou modifié, écrire des tests comportementaux utiles. Tant que `COVERAGE_ENFORCEMENT_SUSPENDED` vaut `true`, la mesure V8 ciblée reste informative et le minimum nominal de 70 % par métrique et fichier n'est pas bloquant. Si le switch est passé à `false`, appliquer l'incrémentalité du gate ciblé et l'exemption des petits lots selon `documentation/development/testing-quality-coverage.md` ; ne jamais qualifier `EXEMPT_SMALL_DIFF` de PASS V8. La suspension ne dispense pas des invariants critiques.
- Pour un chantier consacré aux tests, commencer par sélectionner une zone du quality index (`npm run report:quality-index -- --zones --index=<index.json> --runtime=web|mobile --domain=<domaine> --json`), lire ses contrats, déficits, localisations et tests consommateurs, puis ajouter les scénarios métier manquants et comparer une mesure volontaire avant/après. La consultation du catalogue est offline ; une mesure Web demande `--measure --base-ref=<SHA>` sur une zone unique. Ne jamais grouper des fichiers sans responsabilité commune pour augmenter un taux.
- Pour une cible UI fournie, comparer réellement le rendu aux largeurs pertinentes ; ne pas substituer une interprétation libre à la référence visuelle.
- Une capture est une preuve visuelle, pas une preuve d'AuthZ ou de persistence.

Le harness Clerk (`e2e/global.setup.ts`) charge `apps/web/.env.local`, utilise
`clerkSetup` puis `clerk.signIn({ page, emailAddress })` sans mot de passe
(`E2E_CLERK_USER_PASSWORD` n'est jamais requis) et dérive son cycle de vie de
`E2E_CLERK_USER_EMAIL` : absence = `TEMPORARY` supprimable seulement après
vérification du marqueur distant et de l'adresse de test ; présence =
`PERSISTENT_DEVELOPMENT` réutilisé et jamais supprimé automatiquement. Aucun
rôle privilégié n'est ajouté implicitement. Les sessions humaines restent un
repli manuel sans secret copié ou journalisé.

Il est interdit de déclarer `AUTH_SESSION / BLOCKED` sur l'absence de mot de
passe, sur l'absence de `E2E_CLERK_USER_EMAIL` pour un scénario compatible
`TEMPORARY`, ou sur la simple inspection des variables du terminal avant
chargement effectif de `apps/web/.env.local` et exécution réelle du harness
(`npx playwright test --project=...`, jamais `--list` seul).

## Validation finale

Rapporter ce qui a été réellement vérifié, l'URL/harness utilisé et les éventuels écarts restants. Ne jamais présenter un bypass serveur comme preuve d'une session Clerk client réelle.
