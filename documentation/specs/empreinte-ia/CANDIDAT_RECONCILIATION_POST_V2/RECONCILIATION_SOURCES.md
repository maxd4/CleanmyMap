# Carte des remplacements et préservation du patrimoine

**Statut : PLAN / candidat documentaire.** Les textes complets de remplacement sont sous `remplacements/`. Le répertoire parent est `documentation/specs/empreinte-ia/`. Base historique immuable : [arbre au SHA 82e2d434deb26091507fc0f6d303c4100329139c](https://github.com/maxd4/CleanmyMap/tree/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia). Ne pas overwriter une version plus récente ou un document local modifié. Réconcilier au niveau des hunks et conserver le contenu unique. Ce fichier ne constitue pas un nouveau protocole scientifique CURRENT.

## Fichiers à remplacer ou réconcilier

| Chemin relatif | Action |
|---|---|
| README_CODEX.md | Remplacer le manifeste obsolète par le candidat, en intégrant preuves effectives E/S et R0 |
| SPECIFICATIONS_PLAN/00_LIRE_EN_PREMIER.md | Nouveau guide post-fondations |
| SPECIFICATIONS_PLAN/ERRATA_CONTRATS_0_08.md | Nouveau contrat de cohérence |
| SPECIFICATIONS_PLAN/06,07,09,10,11,12,14,15,16,18,21 (noms complets présents dans remplacements) | Textes révisés, conserver seulement restes non reçus |
| PASSATIONS/PASSATION_CODEX_LOT21.md | Passation R5 actualisée |
| PREVALIDATIONS/LOT_21/smoke.mjs | Garder tant que R5 non reçu ; historique isolé, adapter seulement si utile |
| CANDIDATS_LOT_21/ | Garder quatre candidats, pas de copie runtime jusqu'à R5 |
| SQL_CANDIDATE_NOT_APPLIED/ | Obsolète en l'état ; appliquer la disposition de RECEPTION_PERSONAL_AI_SQL, pas le SQL |
| MANIFEST_SHA256.json | Régénérer après réconciliation réelle, ne pas recopier le hash historique ni le hash du ZIP |
| CANDIDAT_MIGRATION_ECOLOGITS et CANDIDAT_SOLVEUR_COLLECTE_V2 | Préserver les éléments non consommés ; ne pas extraire un ancien ZIP sur un candidat déjà intégré |

## Textes de recherche à garder et corrections ciblées

Les documents longs suivants contiennent des sources, calculs et décisions uniques. Une réécriture destructive les ferait perdre. Appliquer le paragraphe d'état ci-dessous en tête des documents conservés, puis corriger uniquement les contradictions opérationnelles identifiées. Conserver les références Git et les valeurs anciennes explicitement historiques.

> **Réception post-fondations (04/12/2026, PLAN).** Les décisions d'exécution actualisées figurent dans le README maître, le guide 00 et l'errata. Les résultats et paramètres de l'ancien solveur sont des références historiques, pas des oracles V2. Après intégration, les owners CURRENT et versions réellement publiées prévalent. Les contenus originaux de recherche restent utiles ; aucune instruction ancienne ne doit réintroduire un moteur redondant, la route redirigée ou un rapprochement entre risque de pollution et consommation d'eau.

| Document conservé | Correction ciblée / destination durable |
|---|---|
| 01_DECISIONS_SCIENTIFIQUES_ET_CALCULS.md | Préserver équations, décisions, preuves et hypothèses originales ; marquer les branches historiques 0+08/V1 et les exemples associés HISTORY ; lier le contrat V2 reçu dans owner scientifique, supprimer les directives de contrainte `RISQUE_CONVENTIONNEL` et ratio 5 kg des instructions d'exécution. §12 : R6/R8 séparés, ancienne récompense « tokens couverts » conditionnelle à reformulation. §14 : R3 indépendant de défi, intégrer E4 à l'owner durable et renvoyer ; préserver comparaisons entraînement. §15 : R9-R11 sur Organizations/Reports actuels ; §16 : trois familles non sommables R7/R11 ; §§17-19 : R5, mêmes preuves, V2, pas de recalcul sur V1. La route interactive est Reports. |
| 02_SOURCES_ET_FIXTURES_API.md | Conserver fixtures et règles de parsing ; requalifier liste CURRENT formats par owner, ne pas réintroduire ancien SQL, aucune clé Admin ni export de conversations non prouvé. |
| 04_LOT_1_SAISIE_PERSISTANCE.md et 05_LOT_2_IMPORTS_PREVISUALISATION.md | Ne pas exécuter à nouveau : état CODE_PRESENT, preuves R0. Conserver exigences uniques non intégrées dans R0/R1 ou sources de fixtures ; retirer instructions consommées après preuve. Pas de nouvelle route. |
| 13_SOURCES_ENTRAINEMENT_ET_EXEMPLES.md | Conserver sources, méthodes et frontières ; R3 seul consommateur de preuves d'entraînement, sans ajout au bilan individuel. |
| 17_CADRE_RSE_REGLEMENTATION_PILOTE.md | Référence de recherche datée, pas avis juridique actuel. R9-R11 doivent requalifier cadre et obligations au moment du pilote. Préserver minimisation, droits, absence de conformité ou fiscalité garantie. |
| 19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md | Conserver les calculs historiques et leurs hypothèses ; qualifier 15 Md tokens déclarés, proxy et régions hypothétiques. Les scénarios V1 9,9/380 et 500 L ne sont pas les résultats V2. Lier les fixtures V2 reçues, si nouveau calcul nécessaire l'exécuter réellement avec versions, ne pas inventer des valeurs. |
| 20_SOURCES_IA_ELECTRICITE_RECYCLAGE_ET_PREUVES.md | Conserver sources originales ; recevoir les ajouts E1-E4/V2 dans owner canonique, les références ADEME acier/textile et énergie fossile qualifiées. Comparaison des frontières et millésimes avant substitution. |
| 22_SOURCES_METHODO_ALTERNATIVES_IA.md | Conserver preuves de coût, qualité, offre/déploiement et région ; dates à revalider au lancement R5, ne pas transformer une offre ancienne en offre actuelle. |
| 23_FIXTURES_TRIPLETS_MODELE_HEBERGEUR_REGION.md | Conserver fixtures de prix/énergie/CO2e et tests de comparabilité ; cas V1 étiquetés historiques, ajouter cas de recalcul V2 seulement à l'intégration R5. |
| 24_ARBITRAGES_PREUVES_ET_PRIORITES.md | Garder SCI/PROD et preuves uniques ; remplacer seulement table d'ordre par R0-R11 du README ; SCI-07 : 500 L purement pédagogique, aucune contrainte. SCI-11 : scénarios V2 et valeurs historiques ; PROD-05 : R6/R8 distincts, seuils conditionnels ; PROD-08 : réutiliser Organizations CURRENT ; comparateur R5 avant B2B et indépendant ; ne pas modifier les seuils coût/qualité historiques sauf décision explicite. |

Pour les nouveaux contrats CURRENT, utiliser `documentation/product/SCIENTIFIC_PROTOCOL.md`, les owners `documentation/features/` et fiches route-first réellement concernées, sans copies de règles durables. Les notes S/I/P du V2 n'annulent pas le diagnostic déterministe du registre scientifique ; ce sont des évaluations méthodologiques locales, jamais une probabilité ni un score de profil.

La nouvelle roadmap R0-R11 est une décision de priorisation ; elle ne prouve aucun lot intégré. Conserver l'état historique dans Git, pas de dossier archive de code dormant. Après réception, les éléments PLAN non ouverts rejoignent les plans/owners durables et les candidats consommés sont retirés selon gouvernance.
