> **Statut : `AUDIT` — 2026-12-30**. Cette évaluation et son prototype ne
> constituent ni un pipeline de production, ni une source approuvée de données
> scientifiques.

# MarkItDown et LangExtract hors runtime

## Décisions

- **MarkItDown : `DIFFÉRER` comme dépendance du projet; utiliser seulement le
  prototype isolé pour évaluer la conversion locale.** Il prend en charge les
  formats texte et bureautiques utiles, y compris PDF, DOCX et XLSX, et vise une
  représentation Markdown exploitable par un traitement textuel, pas une
  reproduction visuelle fidèle. L'édition auditée est MIT et déclare Python
  3.10–3.14. Sa résolution Python 3.14 a trouvé des wheels pour les extras
  `pdf`, `docx`, `xlsx`; le paquet de base ajoute déjà Magika et ONNX Runtime.
  Dans l'environnement d'évaluation Windows, l'installation du cœur 0.1.10 a
  résolu 18 distributions dont Magika 1.0.3, ONNX Runtime 1.32.0 et NumPy
  2.6.0; les téléchargements ONNX Runtime, NumPy et Magika représentaient
  respectivement 16,3, 13,6 et 12,5 MiB. L'extra OCR ajoute encore une
  extension séparée et peut utiliser un client LLM vision; il est exclu du
  profil local sans appel externe. `pip-audit==2.10.1 --strict` a signalé
  `Pillow 13.0.0 / CVE-2026-137940` dans la résolution des extras
  PDF/XLSX/DOCX, sans version corrigée publiée par l'avis examiné; le même
  avis touche déjà le verrou actuel de maintenance. Cette pile ne doit pas
  être ajoutée au verrou avant une résolution auditable qui élimine ou
  justifie ce finding.
- **LangExtract : `DIFFÉRER`.** Son ancrage d'entités vers le texte source est
  utile pour une file de revue, mais il dépend d'un modèle pour extraire.
  L'édition 1.7.3 déclare Python >=3.10 et une licence Apache-2.0; la résolution
  Python 3.14 a trouvé des wheels et entraîne notamment `google-genai`,
  `google-cloud-storage`, NumPy, pandas et leurs dépendances. Aucun appel de
  modèle, aucune clé et aucune dépense n'ont été utilisés. Un provider local
  Ollama ne rendrait pas les sorties déterministes et imposerait une capacité
  machine ainsi qu'un modèle à évaluer. Il n'est donc pas intégré au prototype.
  L'audit strict isolé de LangExtract 1.7.3 a trouvé zéro avis connu dans sa
  résolution courante; ce résultat ne constitue pas un lock stable ni une
  autorisation de l'ajouter aux dépendances de maintenance.

Sources éditeur : [MarkItDown README et compatibilité](https://github.com/microsoft/markitdown),
[métadonnées et extras MarkItDown](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/pyproject.toml),
[LangExtract README](https://github.com/google/langextract),
[métadonnées LangExtract](https://github.com/google/langextract/blob/main/pyproject.toml).
Le contrôle de résolution a été effectué le 2026-12-30 avec Python 3.14.3,
`pip install --dry-run --ignore-installed "markitdown[pdf,xlsx,docx]" langextract`.
Les audits stricts séparés ont utilisé `pip-audit==2.10.1` le même jour :
MarkItDown avec extras PDF/XLSX/DOCX = 1 avis (Pillow); LangExtract seul =
0 avis connu. Une résolution de wheels disponibles ne remplace ni un audit
`pip-audit` sur un lock exact ni une mesure des ressources à l'exécution.

## Prototype local

Le prototype `maintenance/python/src/document_ingest_prototype.py` expose
MarkItDown uniquement par import paresseux. Il accepte un fichier local borné
à 5 MiB sous une racine d'autorisation, désactive les plugins et n'accepte
aucune URL. Le parseur de simulation ne lit que les lignes structurées du
fixture fictif; le texte d'instruction dans le document ne devient jamais une
commande. Cette simulation vérifie la plomberie, le schéma et les frontières;
elle ne prétend pas simuler la robustesse d'un LLM ni l'exactitude de
LangExtract.

Chaque candidate conserve :

- un identifiant de source fourni par l'opérateur, le SHA-256 du document et
  celui du texte Markdown converti;
- les offsets de caractères et l'extrait exact dans le Markdown converti;
  une page reste `null` puisque le prototype ne prouve pas une correspondance
  fiable avec la pagination du document original;
- métrique, valeur ou absence, unité, date d'observation et méthode;
- un statut `MESURÉ`, `ESTIMÉ`, `ABSENT`, `AMBIGU` ou `CONTRADICTOIRE`;
- une clé de dédoublonnage qui groupe les valeurs identiques sans supprimer
  aucune candidate;
- une étape obligatoire `PENDING_HUMAN_REVIEW`.

Les lignes contradictoires pour même métrique, date et unité restent toutes
présentes et passent à `CONTRADICTOIRE`. Les valeurs manquantes ne deviennent
jamais zéro. Un humain doit vérifier document, extrait, unité, frontière,
méthode et source avant tout transfert vers un owner métier; le prototype
n'écrit ni fichier de sortie durable, ni Supabase, ni autre système de
production. Un document externe peut contenir des instructions adversariales:
il reste une donnée à citer, jamais une autorité de workflow. Si une future
étape LLM est autorisée, la conversion et l'extraction restent des étapes
distinctes; l'extracteur reçoit un schéma fermé et le candidat est revalidé
contre la source, sans exécuter le texte du document.

## Limites de conversion et critères de réévaluation

La conversion de PDF numérisés et de tableaux dépend du contenu, de la
structure du fichier et des plugins. Une conversion Markdown peut perdre
layout, cellules fusionnées, unités dans en-têtes ou relation entre notes et
valeurs; les offsets du Markdown converti ne sont pas des offsets PDF natifs.
La qualité doit être mesurée sur un corpus public/fictif avec vérité terrain
manuelle par format avant tout usage d'extraction. L'OCR et le captioning
hébergés sont désactivés dans cette évaluation. MarkItDown ne valide pas le
schéma métier et LangExtract ne prouve ni la véracité de l'affirmation, ni sa
méthode, ni son applicabilité scientifique.

Réévaluer seulement avec un corpus d'essai autorisé représentant les formats
et tableaux à traiter, une vérité terrain doublement relue, des critères de
fidélité par champ et source, une mesure CPU/mémoire/durée, une revue de
licences et un `pip-audit` sur une résolution figée Python 3.14. Toute
utilisation d'un provider LangExtract exige aussi l'autorisation de budget,
une revue des transferts de données et un test d'injection et de falsification
des citations. Aucun candidat n'alimente automatiquement les imports ou les
tables décrits dans [le pipeline historique](./pipeline-import.md).
