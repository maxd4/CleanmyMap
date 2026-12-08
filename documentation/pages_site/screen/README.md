# Captures screen

> **Statut : `TOOLING`.** Le runner vérifie le rendu Playwright; ses WebP temporaires ne remplacent pas les captures documentaires `SNAPSHOT` conservées par les fiches propriétaires.

La politique des captures documentaires, leur provenance et leur emplacement canonique sont décrits dans [les conventions `pages_site`](../README.md). Le format des sorties QA est précisé dans [le contrat des sorties](./CAPTURES_SCREENSHOTS.md).

## Manifeste canonique

`generate-capture-manifest.mjs` produit `capture-manifest.json`, projection de `documentation/pages_site/INDEX.md`, des fiches propriétaires et des sources runtime. Il conserve la projection de `getNavigationSommaireSpacesForProfile(profile, "exhaustif", "fr")` comme métadonnée de navigation uniquement. L'appartenance au Sommaire n'exclut jamais une fiche propriétaire de la capture. Les redirections pures restent inventoriées mais ne produisent pas de captures ; les patterns génériques sans fiche restent visibles comme non exécutables.

Le parseur canonique d'INDEX reste l'unique registre de routes. Chaque fiche propriétaire génère une surface `AUTOMATED` dotée d'un `surface_id` stable ; ses états ont un `capture_id` stable indépendant de l'ordre des lignes et du SHA. Les vues sont typées `PAGE`, `SUBVIEW`, `COMPATIBILITY_RENDER` ou `QA`, portent un titre fonctionnel dérivé de la fiche et des assertions de vue, et chaque cible ajoute le viewport à son `capture_id`. Les blocs `capture-plan` décrivent les onglets, filtres, sélecteurs, états locaux, ancres, variantes de rôles et préconditions métier constatés. Une URL ne suffit pas à valider un onglet : le runner vérifie le contrôle actif et son contenu observable. Les paramètres dynamiques, fixtures et harness non disponibles portent `required-before-capture` et sont exposés dans `captureGaps`, sans disparition silencieuse. `capture-routes.mjs` n'exécute que les vues dont les préconditions autorisées sont satisfaites.

La route `/preview/actions/new` est réservée à l'aperçu QA local. Utiliser `npm run qa:preview` ou `npm run qa:preview:start` depuis `apps/web`; ces lanceurs activent explicitement `CMM_QA_PREVIEWS=1` et lient Next à `127.0.0.1`. L'aperçu refuse les marqueurs de déploiement et les en-têtes de proxy. Le formulaire réel est rendu avec fixtures synthétiques et ses effets distants, télémétrie, géolocalisation et persistance sont neutralisés.

Les paramètres dynamiques et les préconditions métier de test se résolvent localement depuis `artifacts/validation/pages-site-capture-fixtures.local.json` (ou `CMM_PAGES_SITE_FIXTURES_FILE` pointant sous `artifacts/validation/`). Ce fichier doit être ignoré par Git, est limité à 64 KiB, ne peut pas être un lien symbolique et ne doit contenir que des valeurs synthétiques ou autorisées. Les identifiants, jetons et autres valeurs sensibles ne sont jamais inscrits dans INDEX, les fiches ou le manifeste généré. Les vues dont les préconditions métier ne sont pas déclarées disponibles restent absentes du plan exécutable et leur exigence demeure visible dans le manifeste.

Régénérer et comparer le manifeste avec :

```bash
node documentation/pages_site/screen/generate-capture-manifest.mjs
node --test documentation/pages_site/screen/capture-pages.test.mjs
```

## Runner unique

```bash
npm run screenshots:screen -- --help
npm run screenshots:screen -- --dry-run --family 09-admin-superadmin --role admin --viewport desktop
```

`capture-pages.mjs` est le seul runner documentaire. Il consomme le manifeste publié, utilise Chromium par défaut ou Chrome installé via `--browser=chrome`, et n'accepte que `localhost` ou `127.0.0.1` en HTTP, sur le port local du candidat. Une campagne réelle exige les variables du mécanisme canonique `DYNAMIC_CANDIDATE`; la preuve du checkout propre doit identifier le même SHA que `git rev-parse HEAD`. Le runner compare ensuite le `BUILD_ID` et le SHA-256 du `_buildManifest.js` local au fichier servi par cette origine. Il refuse toute source ou build non attesté et consigne séparément le SHA du checkout et celui du runtime.

Les options `--family`, `--route`, `--role`, `--subview` et `--type` composent des filtres sur les cibles du manifeste ; `--viewport both` conserve la paire. Pour `/preview/actions/new`, démarrer le serveur avec `npm run qa:preview` ou `npm run qa:preview:start`, puis utiliser `--base-url http://127.0.0.1:<port>`. Cette surface est capturée uniquement quand le vrai écran QA rendu est présent (marqueurs `Outil QA` et `Aperçu local`) ; la route reste refusée par le runtime si le lanceur local 3B n'a pas activé l'opt-in.

La configuration fixe le français, le mode de capture `exhaustif`, le mode d'affichage canonique `exhaustif`, le thème applicatif `mixed`, zoom/échelle 100 %, captures pleine page desktop `1440 × 960` et mobile `390 × 844` avec émulation tactile. Les préférences `cleanmymap.locale`, `cleanmymap.display_mode` et `cleanmymap.theme` sont amorcées dans le contexte Playwright local, sans synchronisation au compte distant; leur stockage et les attributs DOM effectivement rendus sont vérifiés avant et après le défilement.

Il refuse les redirections, les URL ou onglets inattendus, les erreurs, les écrans de connexion inattendus et les refus d'accès. Avant capture, il attend les polices, images, graphiques et états occupés; le défilement progressif passe par des événements souris/tactiles réels. Les animations, le sticky et les préférences runtime ne sont pas neutralisés; aucun paramètre `cmmCapture` ni CSS artificiel n'est injecté.

Les options sélectionnent famille, route, rôle ou viewport; la concurrence est bornée à quatre workers. `--run-id` crée un run nommable et `--resume <id>` reprend les échecs après vérification des empreintes. `--retries` borne les tentatives. Chaque run a un dossier isolé et non destructif sous `artifacts/validation/pages-site-captures/<run-id>/`; les fichiers réussis ne sont jamais remplacés.

Les sessions sont distinctes par profil. Le compte Clerk E2E officiel de l'exécution courante peut servir au rôle `benevole`; les autres rôles exigent leurs états autorisés dédiés (`SCREENSHOT_STORAGE_STATE_ADMIN`, `_MAX`, `_ELU`, `_ENTREPRISE`, `_COORDINATEUR`, `_PARTNER`). Les vues anonymes démarrent sans état. Le helper partagé `e2e/browser-validation-consent.mjs` installe le refus des cookies avant les scripts; les sessions ne sont jamais copiées dans la provenance. Les attentes de page sont vérifiées par un titre `h1`, le rôle actif et le contrôle de sous-vue réellement marqué `aria-current`/`aria-selected`. Les assertions de page et de rendu différé sont répétées immédiatement avant la capture.

Les images WebP sont encodées sans perte ni redimensionnement. Le sidecar de provenance contient le SHA-256 de l'image réellement rendue et du sidecar, de l'outil, du manifeste et de la source runtime, les SHA distincts du checkout et du runtime attesté, la preuve de build servi, la date, le navigateur, le viewport CSS et les dimensions capturées, la langue, le rôle, l'onglet, les deux modes et le thème. La reprise vérifie l'existence, l'empreinte et la cohérence de l'image et du sidecar; une preuve ancienne, absente ou invalide est retentée dans des noms uniques sans écraser les artefacts antérieurs. L'URL est expurgée : les paramètres inattendus ou sensibles, les segments dynamiques et les ancres non déclarées ne sont pas conservés en clair, y compris dans le manifeste du run et les messages d'échec. Le runner n'écrit pas dans les dossiers `screenshots/` des fiches propriétaires.

## Galerie locale de réception

Après une campagne, générer la galerie locale en donnant le SHA du runtime attendu : `node documentation/pages_site/screen/capture-gallery.mjs --runtime-sha <sha-commit>`. La galerie accepte aussi `CMM_CAPTURE_EXPECTED_RUNTIME_SHA`. Elle calcule les empreintes présentes du manifeste, du runner et des sources runtime depuis le checkout, puis vérifie qu'elles concordent avec celles du run et des sidecars. Elle inspecte le vrai format WebP et ses dimensions et exige que le SHA du runtime attendu corresponde au run, au checkout et à l'attestation. Les captures d'autres runtimes ne peuvent pas être mélangées dans cette campagne. Les clés des captures encodent sans collision l'identifiant stable avec la route, la vue, le rôle et le viewport, tout en conservant le pattern canonique des routes dynamiques.

La galerie regroupe chaque cible en paire desktop/mobile et filtre par famille, route, sous-vue, rôle, type et statut. Elle distingue les captures manquantes, fixtures manquantes, échecs, provenance invalide, revue visuelle requise et validation visuelle effective. Les redirections pures et patterns restent dans l'inventaire, mais ne comptent pas dans la progression de capture. Une validation effective s'enregistre dans le `run-manifest.json` local après examen humain de l'image : `node documentation/pages_site/screen/capture-gallery.mjs --record-review <run-id> --capture-id <capture-id> --reviewer <label-local> --decision accepted --image-sha256 <sha256-de-l-image-examinee> --runtime-sha <sha-commit>`. La commande n'accepte qu'une capture techniquement valide de ce runtime, exige le SHA-256 exact de l'image examinée et refuse un run en cours ou une revue concurrente ; une revue existante n'est jamais écrasée. Employer un label local qui ne révèle pas de donnée personnelle. Un refus explicite utilise `--decision rejected`. La provenance technique seule reste `Provenance valide · revue visuelle requise` et la réception humaine dans les fiches propriétaires demeure séparée. La sortie locale reste `artifacts/validation/pages-site-captures/gallery.html`; elle n'est pas une nouvelle source d'inventaire.
