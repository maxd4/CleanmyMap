# Captures screen

> **Statut : `TOOLING`.** Ces scripts vérifient le rendu automatisé de pages ; leurs PNG sont des artefacts QA, pas des captures documentaires `SNAPSHOT`.

La politique des captures documentaires, leur provenance et leur emplacement canonique sont décrits dans [les conventions `pages_site`](../README.md). Le format des sorties Playwright est précisé dans [le contrat des sorties QA](./CAPTURES_SCREENSHOTS.md).

## Sélecteur de routes

`generate-capture-manifest.mjs` produit `capture-manifest.json`, une projection dérivée de `documentation/pages_site/INDEX.md`, des fiches propriétaires et des sources runtime. Il appelle `getNavigationSpacesForProfile(profile, "exhaustif", "fr")`, puis applique le filtre exact du Sommaire (`item.href !== "/explorer"`) avant de classer comme `MANUAL_OWNER` uniquement les destinations effectivement affichées. Aucune exclusion par préfixe n'est appliquée : `/explorer`, `/profil`, ses vues détaillées, Feedback et les routes secondaires admin restent classifiables indépendamment.

Le parseur canonique d'INDEX reste l'unique registre de routes. Chaque entrée garde sa classification (`AUTOMATED`, `MANUAL_OWNER`, `PURE_REDIRECT` ou `PATTERN_ONLY`), sa fiche, sa source runtime, ses paramètres, les vues URL documentées et son contexte d'accès. Les rendus `COMPATIBILITY_RENDER` distincts restent inventoriés. Les paramètres dynamiques sans fixture autorisée sont consignés comme `required-before-capture` et ne sont pas envoyés au runner. `capture-routes.mjs` adapte les seules entrées automatisées prêtes au format consommé par `capture-pages.mjs`.

Régénérer la projection avec `node documentation/pages_site/screen/generate-capture-manifest.mjs`. La suite compare le manifeste commité à une génération actuelle et vérifie exhaustivité, classification runtime et absence d'exclusions transitives.

## Vérification ciblée

```bash
node --test documentation/pages_site/screen/capture-pages.test.mjs
```

Cette suite vérifie le manifeste, le sélecteur, les actions et le refus local du consentement avec un serveur de test. Elle ne lance pas `capture-pages.mjs` et ne produit pas une campagne d'images.

## Campagne QA automatisée

```bash
npm run screenshots:screen
```

La commande capture les routes automatisées prêtes et retenues par le manifeste. Les contextes de session et autorisations attendus sont attachés à chaque entrée; les fixtures d'identifiants ou invitations manquantes doivent être provisionnées explicitement avant qu'une entrée dynamique devienne capturable. Elle suppose une application disponible à `http://localhost:3000` ; `BASE_URL` permet de viser une autre instance. Son exécution est distincte de la suite ciblée ci-dessus.

Le runner utilise `e2e/browser-validation-consent.mjs`. Il sélectionne l'état de session par `sessionProfile` : `SCREENSHOT_STORAGE_STATE_BENEVOLE` (ou les anciens alias `SCREENSHOT_STORAGE_STATE`, `CAPTURE_STORAGE_STATE`, `PLAYWRIGHT_STORAGE_STATE`), puis `SCREENSHOT_STORAGE_STATE_ADMIN`, `_MAX`, `_ELU`, `_ENTREPRISE`, `_COORDINATEUR` ou `_PARTNER`. Une route authentifiée sans fixture de son profil échoue explicitement; les vues `anonymous` démarrent sans état de session. Sur une instance locale, le refus synthétique des cookies est installé avant les scripts de page. N'enregistre jamais un fichier de session dans Git ni dans les artefacts publiés.

Le paramètre `?cmmCapture=1` active le mode de capture déterministe : les éléments marqués `data-cmm-capture-sticky` restent dans le flux du document et les transitions marquées sont désactivées. En navigation normale, sans ce paramètre, le ruban conserve son comportement sticky.
