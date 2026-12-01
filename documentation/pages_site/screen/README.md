# Captures screen

> **Statut : `TOOLING`.** Ces scripts vérifient le rendu automatisé de pages ; leurs PNG sont des artefacts QA, pas des captures documentaires `SNAPSHOT`.

La politique des captures documentaires, leur provenance et leur emplacement canonique sont décrits dans [les conventions `pages_site`](../README.md). Le format des sorties Playwright est précisé dans [le contrat des sorties QA](./CAPTURES_SCREENSHOTS.md).

## Sélecteur de routes

`capture-routes.mjs` lit `documentation/pages_site/INDEX.md` avec le parseur partagé de dérive. Il retient les entrées ayant une fiche propriétaire et une route statique classée ; il écarte les alias et redirections, les entrées en attente de classification et les patterns dynamiques. La famille et le slug proviennent du dossier propriétaire de la fiche. Les onze clés documentaires de `PAGE_FAMILIES.md` sont conservées.

Ce sélecteur transitoire ne couvre pas toutes les surfaces. Son extension à toutes les surfaces relève de PAGES-SITE-3B ; un résultat de ce pipeline ne doit pas être présenté comme un inventaire exhaustif.

## Vérification ciblée

```bash
node --test documentation/pages_site/screen/capture-pages.test.mjs
```

Cette suite vérifie le sélecteur, les actions et le refus local du consentement avec un serveur de test. Elle ne lance pas `capture-pages.mjs` et ne produit pas une campagne d'images.

## Campagne QA automatisée

```bash
npm run screenshots:screen
```

La commande capture toutes les routes retenues par le sélecteur. Elle suppose une application disponible à `http://localhost:3000` ; `BASE_URL` permet de viser une autre instance. Son exécution est distincte de la suite ciblée ci-dessus.

Le runner utilise `e2e/browser-validation-consent.mjs`. Sur une instance locale, il installe le refus des cookies avant les scripts de page et préserve l'état de session fourni par `SCREENSHOT_STORAGE_STATE`. Il n'injecte pas cet état synthétique sur une URL distante. N'enregistre jamais un fichier de session dans Git ni dans les artefacts publiés.

Le paramètre `?cmmCapture=1` active le mode de capture déterministe : les éléments marqués `data-cmm-capture-sticky` restent dans le flux du document et les transitions marquées sont désactivées. En navigation normale, sans ce paramètre, le ruban conserve son comportement sticky.
