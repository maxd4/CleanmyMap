# Réception des lots actifs Empreinte IA

**Statut : lots 0+08 / solveur collecte V2 reçus ; PostgreSQL/RLS Personal AI et E2E authentifié restent `PENDING`, et lot 21 reste `PLAN / CONDITIONAL`.** Ce manifeste conserve uniquement les décisions et éléments nécessaires aux preuves encore manquantes et au lot 21 conditionnel. Les contrats scientifiques durables appartiennent aux sources `CURRENT` existantes ; aucun document de ce dossier ne les remplace. Le moteur de collecte V2 est désormais le successeur unique de 0+08. Sa méthode et ses facteurs sont documentés dans [`SCIENTIFIC_PROTOCOL.md`](../../product/SCIENTIFIC_PROTOCOL.md), et ses surfaces dans les fiches canoniques `/methodologie` et `/reports?tab=empreinte-ia`.

La surface interactive actuellement reçue est `/reports?tab=empreinte-ia` ;
`/learn/empreinte-ia` redirige de façon permanente. Le déplacement concerne
la présentation seulement : API, modèles, normalisation, calculs,
persistance, RLS et contrats scientifiques restent dans leurs owners
canoniques. Les éléments conditionnels ci-dessous ne sont pas activés par ce
changement de navigation.

## Acquis et preuves requalifiés au 29 novembre 2026

- Les lots 0, 08, 1 et 2 ont des implémentations intégrées. Le solveur collecte V2 remplace l'ancien 0+08 comme moteur actif unique ; les chiffres des scénarios `19` restent des fixtures historiques et non des résultats runtime V2. Ne pas réappliquer les candidats consommés ni refaire leurs créations initiales. L'ancienne route `/learn/empreinte-ia` redirige vers `/reports?tab=empreinte-ia`.
- L'API est l'unique propriétaire de la normalisation et de la validation des payloads persistés. Les imports ne doivent pas contourner cette frontière.
- **PostgreSQL/RLS Personal AI : `PENDING` / `DB_SEMANTICS_NOT_EXECUTED` pour le scope demandé.** Le run SQL `46211910662` (`81f969c3601a9ff7e6bdc6671744705c501be2a3`) a démarré Supabase éphémère, appliqué migrations/seed et réussi, mais son `CMM_SUPABASE_SQL_TARGETS` ne contenait que `apps/web/supabase/tests/enterprise-action-lifecycle-behavior.pgtap.sql` ; il ne prouve donc pas les contrats Personal AI. Le run historique `44975700144` a échoué au démarrage avant migration et pgTAP : diagnostic `SUPABASE_START_UNCLASSIFIED`, service `db`, événement Docker `die` avec `exit_code=0` ; aucun signal classifiable n'établit la cause racine.
- **E2E authentifié CRUD/import Personal AI : `PENDING`.** Le run `46223251754` sur `d205aff9f34c99a10969ee64fff5e7fcff47e098` (29 novembre) a démarré Supabase et exécuté la campagne E2E, mais celle-ci a échoué au total (`22 failed`) sur des scénarios sans rapport avec ces contrats. Quatre cas anonymes de `e2e/personal-ai-public.test.ts` apparaissent dans le journal sans échec individuel associé ; leur résultat individuel n'est pas consultable ici et ils ne couvrent ni l'authentification, ni CRUD/import owner-scoped. Le run historique `44975700101` avait échoué au démarrage de Supabase avant les tests persistants.
- Aucun lancement manuel de workflow n'a été fait pour cette réception. Les succès de lanes sur des scopes différents ne remplacent pas les preuves ciblées Personal AI.
- Tests locaux ciblés exécutés le 29 novembre : **8 fichiers / 87 tests PASS** (API collections et item, imports, formulaires, normalisation, scénario rapide et estimateur). Ce sont des preuves comportementales unitaires avec persistance simulée ; elles ne valent ni test Clerk réel, ni PostgreSQL/RLS, ni E2E authentifié. Couverture V8 exacte du runtime : `NOT_MEASURED` pour cette réception, aucun fichier runtime n'ayant été modifié.
- `NA` reste distinct de zéro ; les prix, émissions, énergie, eau, régions et hypothèses restent `PLAN` sans source et méthode vérifiées. Les exports personnels de conversations non qualifiés ne sont pas supportés.

## Éléments encore actifs

- Le dossier [`CANDIDATS_LOT_21`](CANDIDATS_LOT_21/) contient les seuls candidats de code conservés ici. Il reste `PLAN / CONDITIONAL` jusqu'à réception des dépendances et preuves produit/scientifiques ; ne pas l'activer depuis la seule présence du code candidat.
- [`SPECIFICATIONS_PLAN/`](SPECIFICATIONS_PLAN/) garde les décisions et plans encore utiles. Lire en priorité `00_LIRE_EN PREMIER.md`, `01_DECISIONS_SCIENTIFIQUES_ET_CALCULS.md`, `ERRATA_CONTRATS_0_08.md` et `24_ARBITRAGES_PREUVES_ET_PRIORITES.md` pour le lot concerné. Aucun plan ne transforme une proposition en capacité `CURRENT`.
- La roadmap non intégrée reste `PLAN / CONDITIONAL`, dans l'ordre technique demandé : `3 → 4+09 → 11 → 12 → 10 → 14 → 15 → 16 → 18 → 21`. Aucun de ces lots n'est déclaré intégré par cette réception.
- [`SQL_CANDIDATE_NOT_APPLIED`](SQL_CANDIDATE_NOT_APPLIED/) reste préparatoire et non appliqué. Ne pas déplacer son SQL vers les migrations sans réception complète du schéma, des rôles, des grants, de RLS et des preuves PostgreSQL.
- Les candidats du solveur collecte V2 ont été consommés dans les owners runtime/tests et les décisions durables transférées aux contrats `CURRENT`. Le dossier de candidature a été retiré après réception. Les prévalidations isolées et passations historiques des autres lots reçus ont été supprimées ; leur historique est dans Git. Les preuves d'exécution nécessaires doivent être conservées dans les artefacts de validation.

Après réception des preuves restantes et retrait des dépendances conditionnelles, absorber seulement les décisions durables absentes des owners puis supprimer ce sous-dossier.
