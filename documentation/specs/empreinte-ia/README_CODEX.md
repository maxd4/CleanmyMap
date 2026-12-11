# Réception des travaux actifs Mon empreinte IA

**Statut : R0 reçu sur le SHA candidat `4c4e4bc9837e30b88f6b88585cd53e1c62ede502`; implémentations des lots 0+08, 1 et 2 présentes ; preuves ciblées PostgreSQL/RLS, écritures server-only, import atomique, concurrence et E2E authentifié qualifiées PASS.** Les contrats scientifiques durables appartiennent aux sources `CURRENT` existantes ; aucun document de ce dossier ne les remplace. Le moteur de collecte V2 est désormais le successeur unique de 0+08. Sa méthode et ses facteurs sont documentés dans [`SCIENTIFIC_PROTOCOL.md`](../../product/SCIENTIFIC_PROTOCOL.md), et ses surfaces dans les fiches canoniques `/methodologie` et `/reports?tab=empreinte-ia`.

La surface interactive actuellement reçue est `/reports?tab=empreinte-ia` ;
`/learn/empreinte-ia` redirige de façon permanente. Le déplacement concerne
la présentation seulement : API, modèles, normalisation, calculs,
persistance, RLS et contrats scientifiques restent dans leurs owners
canoniques. Les éléments conditionnels ci-dessous ne sont pas activés par ce
changement de navigation.

## Acquis et preuves requalifiés au 11 décembre 2026

- Les lots 0, 08, 1 et 2 ont des implémentations intégrées. Le solveur collecte V2 remplace l'ancien 0+08 comme moteur actif unique ; les chiffres des scénarios `19` restent des fixtures historiques et non des résultats runtime V2. Ne pas réappliquer les candidats consommés ni refaire leurs créations initiales. L'ancienne route `/learn/empreinte-ia` redirige vers `/reports?tab=empreinte-ia`.
- L'API est l'unique propriétaire de la normalisation et de la validation des payloads persistés. Les imports ne doivent pas contourner cette frontière.
- **PostgreSQL/RLS, writes server-only, import atomique et concurrence : `PASS`, preuve d'intégration ciblée** dans le run [48705139393](https://github.com/maxd4/CleanmyMap/actions/runs/48705139393), candidat `4c4e4bc9837e30b88f6b88585cd53e1c62ede502`, provenance `COMMITTED_SNAPSHOT`. La lane éphémère a exécuté 106/106 assertions de `personal-ai-declarations-rls.pgtap.sql` et le scénario multi-session `personal-ai-write-concurrency.mjs` (ordre de verrouillage propriétaire, écritures concurrentes, rejet de chevauchement). Cette pgTAP couvre aussi le refus d'écriture directe authentifiée, l'accès isolé A/B/anonyme et le rollback d'import multi-ligne en cas d'échec.
- **E2E authentifié Personal AI : `PASS`, 7/7 scénarios** dans le run [48705139320](https://github.com/maxd4/CleanmyMap/actions/runs/48705139320), même candidat SHA, provenance `COMMITTED_SNAPSHOT`, test `e2e/personal-ai-authenticated.test.ts`. Les quatre scénarios métier ont vérifié sauvegarde/scénario privé, cycle CRUD/exclusion/réactivation, confirmation d'import normalisé et disparition de l'historique privé à la déconnexion ; les trois autres scénarios sont setup/authentification/teardown. Compte de test géré et supprimé par le workflow. Aucun artefact navigateur brut n'a été publié.
- Les runs historiques `46211910662`, `46223251754`, `44975700144` et `44975700101` ne sont pas la preuve de cette réception ; leurs limites et résultats restent des faits historiques.
- Les **8 fichiers / 87 tests unitaires** du 29 novembre restent des preuves de logique avec persistance simulée, complémentaires aux preuves d'intégration ci-dessus, et non leur substitut. Aucun fichier runtime n'a été modifié dans R0.
- `NA` reste distinct de zéro ; les prix, émissions, énergie, eau, régions et hypothèses restent `PLAN` sans source et méthode vérifiées. Les exports personnels de conversations non qualifiés ne sont pas supportés.

## Éléments encore actifs

- Le dossier [`CANDIDATS_LOT_21`](CANDIDATS_LOT_21/) contient les seuls candidats de code conservés ici. Il reste `PLAN / CONDITIONAL` jusqu'à réception des dépendances et preuves produit/scientifiques ; ne pas l'activer depuis la seule présence du code candidat.
- [`SPECIFICATIONS_PLAN/`](SPECIFICATIONS_PLAN/) garde les décisions et plans encore utiles. Lire en priorité [`00_LIRE_EN_PREMIER.md`](SPECIFICATIONS_PLAN/00_LIRE_EN_PREMIER.md), `01_DECISIONS_SCIENTIFIQUES_ET_CALCULS.md`, `ERRATA_CONTRATS_0_08.md` et `24_ARBITRAGES_PREUVES_ET_PRIORITES.md` pour le lot concerné. Aucun plan ne transforme une proposition en capacité `CURRENT`.
- La roadmap non intégrée reste `PLAN / CONDITIONAL` dans l'ordre R1–R11 indiqué ci-dessus. Aucun lot aval n'est déclaré intégré par cette réception.
- Le dossier `SQL_CANDIDATE_NOT_APPLIED/` a été retiré : son schéma SQL historique était incompatible et n'a pas été exécuté. Les exigences utiles de budgets mensuels, budgets monétaires et révisions non destructives sont préservées en R1 (`SPECIFICATIONS_PLAN/06_LOT_3_SUIVI_BUDGET.md`).
- Les candidats du solveur collecte V2 ont été consommés dans les owners runtime/tests et les décisions durables transférées aux contrats `CURRENT`. Le dossier de candidature a été retiré après réception. Les prévalidations isolées et passations historiques des autres lots reçus ont été supprimées ; leur historique est dans Git. Les preuves d'exécution nécessaires doivent être conservées dans les artefacts de validation.
- **R2 navigation et engagement volontaire : reçu**. Le solveur V2, ses états et la simulation locale non persistée étaient déjà intégrés dans Reports et Méthodologie ; les parcours Apprendre et Dashboard réutilisent leurs routes existantes. Les liens manquants vers le calculateur, la méthodologie et Actions sont maintenant dans les owners canoniques. Les plans R2 07 et 09 sont consommés ; aucun moteur, objectif persistant, récompense ou parcours hydrique V1 n'est ajouté.

R0 est reçu. Les décisions durables absentes des owners sont renvoyées vers leurs propriétaires ; la roadmap PLAN R1–R11 et les candidats non consommés restent disponibles pour leurs lots futurs.
