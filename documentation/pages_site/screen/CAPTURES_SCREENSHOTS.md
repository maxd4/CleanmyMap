# Sorties de la QA d'écran

> **Statut : `TOOLING`.** Ces fichiers sont des artefacts temporaires Playwright. Ils ne remplacent pas les captures documentaires `SNAPSHOT` conservées dans les fiches propriétaires.

## Sortie automatisée

Le runner unique écrit une capture intégrale WebP lossless par route/vue et viewport sélectionnés :

```text
artifacts/validation/pages-site-captures/<run-id>/captures/<capture-key>-<viewport>-<view>-attempt-<n>.webp
```

Chaque image possède un sidecar `.provenance.json` et une entrée dans `run-manifest.json` avec les SHA-256 de l'image, du manifeste canonique et de la source runtime, le commit du checkout, le rôle, la vue, le viewport, les dimensions encodées, le navigateur et la date. L'encodage ne redimensionne pas l'image; l'échelle et le zoom restent à 100 %.

Chaque run est isolé et non destructif. Le runner ne supprime pas les résultats et ne remplace jamais un fichier existant. Une reprise vérifie l'empreinte des succès et relance les captures en échec ou incomplètes avec un nouveau suffixe de tentative.

Le manifeste, les sélections et les sessions sont documentés dans [`screen/README.md`](./README.md). Ces sorties QA ne sont pas ajoutées aux fiches propriétaires sans revue humaine distincte.
