# Sorties de la QA d'écran

> **Statut : `TOOLING`.** Ces fichiers sont des artefacts temporaires Playwright. Ils ne remplacent pas les captures documentaires `SNAPSHOT` conservées dans les fiches propriétaires.

## Sortie automatisée

Le runner unique écrit une capture intégrale WebP lossless par route/vue et viewport sélectionnés :

```text
artifacts/validation/pages-site-captures/<run-id>/captures/<capture-key>-<viewport>-<view>-attempt-<n>.webp
```

Chaque image possède un sidecar `.provenance.json` et une entrée dans `run-manifest.json` avec le SHA-256 de l'image réellement rendue, de l'outil, du manifeste canonique et de la source runtime, le commit, le rôle, la vue, le `surface_id`, le `capture_id` (avec viewport), le type et le titre fonctionnel, l'onglet, la langue, le mode, le thème, le viewport CSS, les dimensions encodées, le navigateur et la date. Les URL sont expurgées des valeurs sensibles, segments dynamiques et paramètres non déclarés dans le sidecar, le manifeste de run et les erreurs. L'encodage ne redimensionne pas l'image; l'échelle et le zoom restent à 100 %.

Chaque run est isolé et non destructif. Le runner ne supprime pas les résultats et ne remplace jamais un fichier existant. Une reprise vérifie l'empreinte des succès et relance les captures en échec ou incomplètes avec un nouveau suffixe de tentative.

La revue visuelle reste une décision humaine distincte de la validité technique. Après examen de l'image, `capture-gallery.mjs --record-review <run-id> --capture-id <capture-id> --reviewer <label-local> --decision accepted|rejected --image-sha256 <sha256-de-l-image-examinee> --runtime-sha <sha-commit>` ajoute un enregistrement à `visualReviews` dans le manifeste du run. Cet enregistrement est lié au runtime et au SHA exact de l'image examinée; une revue existante n'est jamais remplacée, et un run en cours d'écriture est refusé. Une capture modifiée ou retentée doit recevoir une nouvelle revue. Les labels de revue restent locaux et ne doivent pas contenir de données personnelles.

Le manifeste, les sélections et les sessions sont documentés dans [`screen/README.md`](./README.md). Ces sorties QA ne sont pas ajoutées aux fiches propriétaires sans revue humaine distincte.
