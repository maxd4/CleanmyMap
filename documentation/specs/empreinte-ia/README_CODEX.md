# Réception des lots actifs Empreinte IA

**Statut : PLAN / candidat partiellement reçu.** Ce manifeste conserve uniquement les décisions et éléments nécessaires aux preuves encore manquantes et au lot 21 conditionnel. Les contrats scientifiques durables appartiennent aux sources `CURRENT` existantes ; aucun document de ce dossier ne les remplace.

La surface interactive actuellement reçue est `/reports?tab=empreinte-ia` ;
`/learn/empreinte-ia` redirige de façon permanente. Le déplacement concerne
la présentation seulement : API, modèles, normalisation, calculs,
persistance, RLS et contrats scientifiques restent dans leurs owners
canoniques. Les éléments conditionnels ci-dessous ne sont pas activés par ce
changement de navigation.

## Acquis à préserver

- Les lots 0, 08, 1 et 2 ont des implémentations intégrées. Ne pas réappliquer les candidats consommés ni refaire leurs créations initiales.
- L'API est l'unique propriétaire de la normalisation et de la validation des payloads persistés. Les imports ne doivent pas contourner cette frontière.
- Les tests PostgreSQL/RLS et le parcours E2E authentifié de la persistance/import restent distincts des preuves unitaires, isolées ou publiques. Requalifier l'état courant depuis le runtime et la lane autorisée avant toute correction.
- `NA` reste distinct de zéro ; les prix, émissions, énergie, eau, régions et hypothèses restent `PLAN` sans source et méthode vérifiées. Les exports personnels de conversations non qualifiés ne sont pas supportés.

## Éléments encore actifs

- Le dossier [`CANDIDATS_LOT_21`](CANDIDATS_LOT_21/) contient les seuls candidats de code conservés ici. Il reste `PLAN / CONDITIONAL` jusqu'à réception des dépendances et preuves produit/scientifiques ; ne pas l'activer depuis la seule présence du code candidat.
- [`SPECIFICATIONS_PLAN/`](SPECIFICATIONS_PLAN/) garde les décisions et plans encore utiles. Lire en priorité `00_LIRE_EN PREMIER.md`, `01_DECISIONS_SCIENTIFIQUES_ET_CALCULS.md`, `ERRATA_CONTRATS_0_08.md` et `24_ARBITRAGES_PREUVES_ET_PRIORITES.md` pour le lot concerné. Aucun plan ne transforme une proposition en capacité `CURRENT`.
- [`SQL_CANDIDATE_NOT_APPLIED`](SQL_CANDIDATE_NOT_APPLIED/) reste préparatoire et non appliqué. Ne pas déplacer son SQL vers les migrations sans réception complète du schéma, des rôles, des grants, de RLS et des preuves PostgreSQL.
- Les prévalidations isolées et passations historiques des lots reçus ont été supprimées ; leur historique est dans Git. Les preuves d'exécution nécessaires doivent être conservées dans les artefacts de validation.

Après réception des preuves restantes et retrait des dépendances conditionnelles, absorber seulement les décisions durables absentes des owners puis supprimer ce sous-dossier.
