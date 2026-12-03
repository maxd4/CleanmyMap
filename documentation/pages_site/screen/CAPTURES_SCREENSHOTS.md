# Sorties de la QA d'écran

> **Statut : `TOOLING`.** Ce document ne définit pas la campagne documentaire. Les règles de capture manuelle, de provenance et de conservation des `SNAPSHOT` appartiennent à [`pages_site/README.md`](../README.md).

## Sortie automatisée

Le runner Playwright écrit une image PNG pleine page par route retenue, au viewport desktop `1440 × 1200`, sous :

```text
artifacts/screenshots/pages-site/<family>/<slug>/desktop.png
```

Sharp ré-encode le PNG avant l'écriture finale. Ces fichiers restent des artefacts QA générés ; ils ne remplacent pas les images documentaires conservées dans le dossier `screenshots/` de chaque fiche propriétaire et ne sont pas ajoutés au dépôt.

Le manifeste exhaustif dérivé et ses règles de classification sont décrits dans [`screen/README.md`](./README.md). Le runner consomme ses surfaces automatisées prêtes et conserve les onze familles documentaires; les redirections pures sont exclues, les rendus de compatibilité sont conservés et les fixtures dynamiques manquantes restent explicitement en attente.
