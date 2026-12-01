# Sorties de la QA d'écran

> **Statut : `TOOLING`.** Ce document ne définit pas la campagne documentaire. Les règles de capture manuelle, de provenance et de conservation des `SNAPSHOT` appartiennent à [`pages_site/README.md`](../README.md).

## Sortie automatisée

Le runner Playwright écrit une image PNG pleine page par route retenue, au viewport desktop `1440 × 1200`, sous :

```text
artifacts/screenshots/pages-site/<family>/<slug>/desktop.png
```

Sharp ré-encode le PNG avant l'écriture finale. Ces fichiers restent des artefacts QA générés ; ils ne remplacent pas les images documentaires conservées dans le dossier `screenshots/` de chaque fiche propriétaire et ne sont pas ajoutés au dépôt.

Le sélecteur et ses exclusions sont décrits dans [`screen/README.md`](./README.md). Son état courant couvre les routes statiques éligibles de l'index et conserve les onze familles documentaires. L'extension du sélecteur à toutes les surfaces est réservée à PAGES-SITE-3B.
