---
name: cleanmymap-reports
description: "Use for CleanMyMap PDF, AI Markdown brief, ZIP report packages, reference templates, CSV projections, historical report snapshots, and production footprint rules."
category: repository
risk: high
source: local
tags: "[reports, pdf, markdown, zip]"
---

# Rapports PDF, brief Markdown IA et paquets ZIP

## Déclenchement

Activer pour tout changement ou revue touchant `/reports`, `/api/reports/ai-export`, `/api/reports/generations`, les gabarits de référence, les exports Markdown/ZIP/CSV ou l'empreinte numérique de production.

## Owners canoniques

- Modèle et chapitres : `apps/web/src/lib/reports/report-pdf-data.ts`, `apps/web/src/lib/reports/report-detail-level.ts`.
- Projection et brief IA : `apps/web/src/lib/reports/report-ai-projection.ts`, `apps/web/src/lib/reports/ai-markdown-export.ts`, `apps/web/src/lib/reports/report-ai-package.ts`.
- Interface et confirmation : `apps/web/src/components/reports/reports-web-document.tsx`, `apps/web/src/components/reports/ai-markdown-export-confirmation.tsx`, `apps/web/src/components/reports/web-document/reports-web-document-export-controls.tsx`, `apps/web/src/components/actions/action-history-ai-report-export.tsx`.
- Gabarits de référence : `apps/web/scripts/render-report-reference-templates.mjs`, `documentation/features/reports/reference-templates/` et copie runtime `apps/web/public/report-reference-templates/`.
- Empreinte de production : `apps/web/src/lib/reports/report-production-footprint.ts`, `apps/web/src/lib/reports/report-production-observation-reference.ts`.
- Contrats documentaires : `documentation/features/reports/README.md`, `documentation/features/reports/ai-markdown-export.md`, `documentation/features/reports/ai-report-package-plan.md`, `documentation/features/reports/reports-generation-parameters.md`.

## Invariants obligatoires

1. **Aucune donnée inventée** : `null` reste `null`/cellule vide/`UNKNOWN` (jamais `0` implicite) ; distinguer `OBSERVED`, `DERIVED`, `DECLARED`, `PROXY`, `UNKNOWN`.
2. **Confidentialité et noms de fichiers** : aucun `actionId`, identifiant privé, email ou PII dans `fallbackFilename`, le brief, le CSV ou le manifeste.
3. **Sécurité CSV et ZIP** : neutraliser les formules tableur (`=+-@\t\r` en tête de chaîne, y compris après espaces) sans altérer les nombres négatifs ; valider les chemins ZIP relatifs, la borne taille/lignes/mémoire et l'auto-contrôle `unzipSync`.
4. **Intégrité binaire des PDF** : `.gitattributes` force `*.pdf binary`. Avant et après publication, vérifier `git cat-file -s` (taille réelle, jamais un dump texte `astextplain`), l'en-tête `%PDF-` et l'égalité octet pour octet entre `documentation/features/reports/reference-templates/pdf/` et `apps/web/public/report-reference-templates/pdf/`.
5. **Compatibilité historique** : préserver la lecture des anciens paramètres/snapshots (`rawData`, `calendrier-previsionnel`, `six_months` glissant UTC vs `first_half_year_v2` civil Europe/Paris) sans mutation rétroactive.
6. **Séparation empreinte numérique / dépollution** : ne jamais mélanger l'empreinte de génération du rapport et les impacts des actions terrain ; aucun appel à une IA externe depuis CleanMyMap.
7. **Téléchargement direct** : pas de nouvel onglet vide (`window.open` / `prepareReportWindow`) pour un export à télécharger ; conserver le lien manuel de secours et des textes FR/EN cohérents avec le conteneur produit.

## Validation ciblée

Exécuter depuis `apps/web` : `npx vitest run` sur les tests du sous-ensemble modifié (`src/lib/reports/ai-markdown-export.test.ts`, `src/app/api/reports/ai-export/route.test.ts`, `src/components/reports/ai-markdown-export-confirmation.test.tsx`, `src/app/(app)/reports/page.test.ts`, `src/components/actions/action-history-ai-report-export.test.tsx`), `npx eslint` sur les fichiers modifiés, et vérifier les blobs PDF sur `origin/main` après publication.
