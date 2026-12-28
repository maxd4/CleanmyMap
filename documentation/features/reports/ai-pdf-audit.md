# Contrôle local d’un PDF d’IA — CURRENT

Depuis `/reports?tab=pdf-audit`, l’utilisateur peut comparer un PDF tiers à un brief Markdown CleanMyMap ou au ZIP original contenant `brief.md` et `manifest.json`. L’outil travaille dans le navigateur; les fichiers ne sont ni téléversés ni conservés par CleanMyMap. Il ne modifie pas le PDF et n’appelle aucun modèle.

## Données et limites de ressources

- PDF : 10 Mio au maximum, 200 pages, en-tête `%PDF-` obligatoire; extraction limitée à 2 Mio de texte. `pdfjs-dist` reçoit les octets locaux avec `useWorkerFetch: false`; le contrôle n’extrait que du texte et ne rend pas les scripts, liens ou pièces embarquées.
- Brief/ZIP : 1 Mio au maximum. Le ZIP est inventorié avant décompression : un seul disque, au plus 16 entrées et 1 Mio décompressé, chemins relatifs sans `.`/`..`, aucun chiffrement, méthodes Store/Deflate uniquement, pas de collisions. `brief.md` est requis et son SHA-256 est vérifié depuis `manifest.json`.
- Le brief doit contenir le bloc JSON canonique `cleanmymap.ai-report-input`. Le JSON, les métadonnées et le texte du PDF restent des données non fiables; aucun contenu n’est exécuté ou interprété comme une instruction.

## Résultats

Chaque contrôle expose `CONFORME`, `NON_CONFORME`, `NON_VERIFIABLE` ou `NON_APPLICABLE`, sa nature déterministe ou heuristique, et les valeurs attendue/extraites disponibles. Une valeur de mesure numérique et son unité sont comparées à la couche de texte extraite. La recherche d’un périmètre et d’une période est heuristique. Le nombre de pages est affiché, mais déclaré non applicable tant que le paquet ne fixe pas explicitement une pagination finale. La présence et la fidélité des images, la mise en page, les PDF scannés, le sens scientifique et l’absence d’hallucinations ne sont pas certifiés.

La sortie est toujours marquée comme partielle (`complete: false`). Parties organisatrices, provenance et distinction entre observation/calcul/proxy restent non vérifiables par les heuristiques actuelles. Un échec d’extraction remonte un état d’erreur; il ne signifie pas que l’information manque dans le PDF. Aucun contrôle partiel ne vaut certification ou déclaration de conformité intégrale.

## Owner et validations

- UI : `apps/web/src/components/reports/report-pdf-audit.tsx` et onglet Rapports.
- Extraction, bornes et comparaisons : `apps/web/src/lib/reports/report-pdf-audit.ts`.
- Tests isolés : `apps/web/src/lib/reports/report-pdf-audit.test.ts` (PDF.js simulé; aucun appel réseau).
