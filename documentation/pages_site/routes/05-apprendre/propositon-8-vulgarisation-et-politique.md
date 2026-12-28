# Cadre éditorial (8) — Vulgarisation scientifique, politiques publiques et archive présidentielle

> **Statut documentaire : `PLAN / CADRE ÉDITORIAL`.** Ce document conserve les règles éditoriales durables (méthodologie, sources, neutralité, traçabilité). Les capacités effectivement livrées sont documentées dans [`learn-comprendre-README.md`](./learn-comprendre/learn-comprendre-README.md) (`CURRENT`). Les travaux opérationnels et prompts associés sont gérés exclusivement dans le classeur Google Sheets référencé par [`AI_WORKFLOW.md`](../../../../AI_WORKFLOW.md#file-opérationnelle-de-prompts).

## 1. Distinction `CURRENT` / `PLAN` / historique

- **`CURRENT` (socle livré dans `/learn/comprendre`) :**
  - Onglets actifs : `Repères`, `Ordres de grandeur`, `Climat et planète`, `Objectifs mondiaux`, `Politiques publiques`, `Art et environnement`.
  - Registre [`environmental-policy-registry.ts`](../../../../apps/web/src/lib/learning/policies/environmental-policy-registry.ts) : vue `Monde` prioritaire (11 fiches internationales) puis filtre national `France` (5 fiches) ; territoires filtrables **sans volet Paris autonome ni privilège Paris** (les fiches initiales restent `in_review` tant qu'aucune revue humaine n'est enregistrée).
  - Archive présidentielle [`presidential-environmental-corpus.ts`](../../../../apps/web/src/lib/learning/policies/presidential-environmental-corpus.ts) et [`presidential-environmental-archive.tsx`](../../../../apps/web/src/components/learn/presidential-environmental-archive.tsx) : millésimes historiques **2012, 2017 et 2022** (listes officielles, résultats du second tour, proclamations Conseil constitutionnel), engagements préparatoires 2022 issus des PDF CNCCEP (7 candidatures structurées, 5 non dépouillées) et squelette vide **2027** ; vues `Par thème`, `Par candidature` et `Graphiques` sans classement global.
  - Publication conditionnée à `ContentValidationRecord` et `assertPublishedContent` : aucune fiche `draft` ou `in_review`, ni aucun engagement non validé, n'est exposé publiquement.
- **`PLAN / CONDITIONAL` :**
  - Bibliothèque éditoriale dédiée aux fiches scientifiques structurées (pionniers, références établies, recherche récente) au-delà des onglets actuels.
  - Alimentation du millésime **2027** après publication des candidatures et revue humaine, puis suivi longitudinal post-scrutin du programme de la majorité élue.
  - Extension territoriale éventuelle dans le registre commun, sans rubrique Paris autonome.
- **Constat historique :** les données 2012, 2017 et 2022 de l'archive présidentielle sont des références documentaires datées ; le suivi `realized` / `not_documented` y reste `non documenté` sans bilan publié.

---

## 2. Méthodologie de vulgarisation scientifique (`PLAN`)

### Trois catégories de contenus
1. **Travaux pionniers** (ex. Meadows et al. 1972, Rockström et al. 2009, fondements climat/ACV/biodiversité/pollution) : préciser ce que le travail a introduit, ce qui a résisté à l'épreuve du temps et ce qui a été révisé depuis.
2. **Références scientifiques établies** : sélection bornée de rapports faisant autorité (GIEC, IPBES, Citepa, ADEME, RTE, Haut Conseil pour le climat, OFB, revues académiques majeures).
3. **Recherche récente** : apports nouveaux (résultat expérimental, observation, méthode, réévaluation, méta-analyse), sans présenter une étude isolée comme un nouveau consensus.

### Structure canonique d'une fiche scientifique
- **Identification** : titre, auteurs/institution, année, type (`article`, `méta-analyse`, `rapport`, `inventaire`, `prospective`, `protocole`), revue/organisme, DOI ou URL primaire, date de dernière vérification.
- **« Pourquoi ce travail compte »** : problème étudié, état antérieur, apport scientifique ou historique.
- **« En 5 minutes »** : question de départ, méthode, résultat principal, interprétation correcte, exemple concret.
- **« Ce que l'étude montre réellement »** : séparer résultat mesuré, résultat calculé/modélisé, interprétation des auteurs et extrapolation ; ne jamais confondre association statistique et causalité.
- **« Ce qu'elle ne permet pas de conclure »** : échantillon, hypothèses, incertitudes, contexte géographique, période, limites méthodologiques, résultats contradictoires.
- **Niveau de preuve par affirmation** (jamais sur l'article entier) : `OBSERVED / MEASURED`, `DERIVED`, `HYPOTHESIS / PROXY`, `NA / UNKNOWN`.
- **Axes de classement** : par domaine (climat, biodiversité, eau, océans, pollution, déchets/économie circulaire, énergie, mobilité, agriculture/alimentation, artificialisation/sols, ressources/matières, numérique, adaptation), par époque et par type.

---

## 3. Politiques publiques et dossier Présidentielle (`CURRENT` / `PLAN`)

### Périmètre des candidatures et neutralité éditoriale
- **Avant liste officielle :** suivre uniquement les candidatures publiquement déclarées avec propositions identifiables, en qualifiant leur statut (`candidature déclarée`, `issue d'une primaire`, `potentielle`) sans l'assimiler à une candidature validée.
- **Après liste du Conseil constitutionnel :** couvrir l'ensemble des candidats officiels avec exactement la même structure, les mêmes catégories, la même exigence de source et la même profondeur maximale ; partis/coalitions indiqués séparément.
- **Neutralité stricte :** aucun classement, aucun « score écologique global », aucune recommandation de vote ni qualification partisane (« candidat le plus écologique », « score vert », etc.). Privilégier la comparaison par domaine. Une catégorie absente affiche explicitement l'absence de mesure documentée à la date de vérification, sans supposer la position du candidat.

### Classification des sources politiques
1. **Priorité 1 — source primaire :** programme officiel, site officiel de campagne, document programmatique du parti, communiqué officiel, profession de foi CNCCEP.
2. **Priorité 2 — document public vérifiable :** proposition de loi, amendement, texte voté, intervention parlementaire ou discours officiel précis.
3. **Priorité 3 — source journalistique :** uniquement pour dater une annonce, documenter une évolution, contextualiser un désaccord ou signaler un manque de détail ; ne remplace jamais une source primaire disponible.

### Décomposition environnementale et confrontation scientifique
- Chaîne d'analyse obligatoire : `proposition politique` → `mécanisme attendu` → `variable environnementale affectée` → `données disponibles` → `travaux scientifiques indépendants (HCC, ADEME, RTE, Citepa, OFB, recherche)` → `effet documenté` → `incertitude`.
- Ne jamais classer binaire (`pour` / `contre` l'environnement). Séparer effets directs, effets indirects (rebond, transfert, substitution, ressources), horizon temporel (court, moyen, long terme) et niveau d'incertitude (robuste, dépendant des hypothèses, données insuffisantes).
- En classification environnementale (`presidential-environmental-corpus.ts`), évaluer séparément les six domaines (`climate`, `biodiversity`, `water`, `pollution`, `resources`, `waste`) selon `favorable`, `unfavorable`, `mixed`, `neutral`, `undetermined`, sans convertir en note.

### Versionnement, traçabilité, exécution et archivage
- **Historique non destructif :** ne jamais réécrire silencieusement une ancienne mesure ; conserver `first_collected`, `substantive_amendment`, `withdrawn`, `rechecked`, ainsi que `source_published_at`, `source_checked_at`, `content_updated_at`, `status` et `evidence_level` (plus les états de collecte `not_collected`, `no_measure_identified_after_review`, `not_quantified`, `deadline_unspecified`, `source_insufficient`).
- **Séparation des états :** distinguer strictement l'engagement annoncé, l'adoption juridique, la mise en œuvre administrative/budgétaire (`realized`, `partially_realized`, `in_progress`, `modified`, `abandoned`, `not_documented`) et le résultat environnemental observé. Un texte adopté ne prouve pas un résultat atteint.
- **Revue humaine et archivage :** aucune publication sans validation humaine tracée ; après l'élection, le dossier électoral devient une archive datée, distincte d'un contenu politique actuel, et sert de référence factuelle au suivi longitudinal éventuel (`PLAN`).
- **Périmètre territorial :** `Monde` prioritaire puis filtre `France` ; les décisions territoriales françaises restent filtrables dans le registre commun, sans volet Paris autonome ni privilège Paris.
