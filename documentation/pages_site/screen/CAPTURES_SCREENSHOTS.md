# Sorties de la QA d'écran

> **Statut : `TOOLING`.** Ces fichiers sont des artefacts temporaires Playwright. Ils ne remplacent pas les captures documentaires `SNAPSHOT` conservées dans les fiches propriétaires.

## Sortie automatisée

Le runner unique écrit une capture intégrale WebP lossless par route/vue et viewport sélectionnés :

```text
artifacts/validation/pages-site-captures/<run-id>/captures/<capture-key>-<viewport>-<view>-attempt-<n>.webp
```

Chaque image possède un sidecar `.provenance.json` et une entrée dans `run-manifest.json` avec le SHA-256 de l'image réellement rendue, de l'outil, du manifeste canonique et de la source runtime, le commit, le rôle, la vue, le `surface_id`, le `capture_id` (avec viewport), le type et le titre fonctionnel, l'onglet, la langue, le mode, le thème, le viewport CSS, les dimensions encodées, le navigateur et la date. Les URL sont expurgées des valeurs sensibles, segments dynamiques et paramètres non déclarés dans le sidecar, le manifeste de run et les erreurs. L'encodage ne redimensionne pas l'image; l'échelle et le zoom restent à 100 %.

Chaque run est isolé et non destructif. Le runner ne supprime pas les résultats et ne remplace jamais un fichier existant. Une reprise vérifie l'empreinte des succès et relance les captures en échec ou incomplètes avec un nouveau suffixe de tentative.

La revue visuelle reste une décision humaine distincte de la validité technique. La galerie permet une décision par image (`accepted` ou `rejected`), une observation facultative, et une action explicite qui accepte les deux images après leur chargement. Les brouillons et la progression sont enregistrés dans le stockage local du navigateur et survivent à son rechargement; l'export produit un unique JSON `human-review-draft`, explicitement non canonique, où chaque décision relie `runId`, `capture_id`, SHA runtime et SHA-256 exact de l'image. Une décision ne devient canonique qu'après import.

Importer le fichier transmis par la personne qui a examiné les captures :

```bash
node documentation/pages_site/screen/capture-gallery.mjs --import-reviews <fichier-json> --reviewer "human gallery review"
```

L'import valide l'ensemble avant la première écriture, puis réutilise les contrôles de `recordVisualReview()` sous verrou de run. Les runs actifs, identités/SHA périmés, images changées, provenances invalides et captures confidentielles sont refusés. Une revue existante n'est jamais remplacée; la réimportation strictement identique est sans effet. Après import effectif, la galerie est régénérée pour le SHA du JSON et affiche les statuts canoniques enregistrés. Une capture modifiée ou retentée doit recevoir une nouvelle revue. Les labels de revue et observations restent locaux et ne doivent pas contenir de données personnelles.

La prévalidation du lot ne sert pas de preuve d'écriture : sous le verrou du run, les octets de l'image et du sidecar de provenance sont relus et leurs empreintes, attestations et règles de confidentialité revalidées pour chaque décision. Le contrôle est répété immédiatement avant le remplacement atomique du manifeste; un changement intervenu depuis la prévalidation empêche l'enregistrement.

Le manifeste, les sélections et les sessions sont documentés dans [`screen/README.md`](./README.md). Ces sorties QA ne sont pas ajoutées aux fiches propriétaires sans revue humaine distincte.
