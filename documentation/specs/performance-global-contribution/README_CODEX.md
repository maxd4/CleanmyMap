# Performance globale du cycle de contribution

> **Statut : `PARTIEL`.** Le retrait prématuré effectué par `60851b12` est corrigé : `SPEC-PERF-002` reste ouvert tant que `PERF-01`, `OPT-031` et `PERF-05` ne sont pas effectivement réceptionnés ou explicitement arbitrés par le propriétaire.
> - `PERF-01` : défaut résiduel de finalisation déjà démontré et correction demandée (travaux `SPEC-PERF-001` / finalisation à exploiter à réception sans les répéter).
> - `OPT-031` : réception ciblée de `scripts/ci/supabase-convergence-automation.mjs` mesurée à 493/547 statements et lignes (90,12 %), 27/30 fonctions (90 %) et 226/251 branches (90,03 %) par les suites `supabase-convergence-automation*.test.mjs`. La duplication ciblée de `scripts/ci/` ne présente aucun nouveau clone. La réception du reste du dossier et la CI du candidat publié restent à confirmer avant clôture globale et clôture de `SPEC-PERF-001`.
> - `PERF-02`–`PERF-04` : ne sont pas déclarés intégralement réceptionnés tant que les corrections et preuves déjà demandées restent ouvertes.
> - `PERF-05` : objectif global de réduction ≥ 50 % `NON_MESURÉ` / non démontré ; aucun arbitrage explicite du propriétaire n'autorise le transfert de `PERF-05` en `PLAN`.
> - Références diagnostiques SQL complémentaires (non comparables en avant/après apparié) : `50065286875` (`workflow_dispatch`, `PASS`, `499 s`), `50072464039` (`push`, `FAIL`, `487 s`), `50075417134` (`push`, `FAIL`, `502 s`).

## Objectif et état

Réduire d'au moins 50 % la durée des contributions ordinaires représentatives,
sans diminuer les contrôles de sécurité, d'intégrité, de comportement ou de
publication. L'objectif n'est pas encore démontré. Les mesures historiques
servent de référence et ne sont pas comparées à des campagnes différentes.

Le travail avance par lots cohérents. Les gains sont déclarés uniquement à
partir de candidats et protocoles comparables, en séparant durée murale, temps
des cas de test, attente, installation, initialisation, replay SQL et
publication.

## Matrice comportementale

| ID | Comportement attendu | Invariant | Scénario de validation | Preuve nécessaire |
|---|---|---|---|---|
| PERF-01 | Des preuves SQL provenant de campagnes distinctes sont réunies lorsque chacune est attestée et que les empreintes exactes concordent. | Chaque source passe provenance GitHub, stages, statut et intégrité; seuls les fichiers ayant l'empreinte attendue satisfont l'obligation. | Deux artefacts valides couvrent des preuves disjointes; source invalide, statut SKIPPED/FAIL, empreinte divergente ou fichier manquant bloque. | Tests unitaires du gate et préflight lié read-only avec les artefacts canoniques. |
| PERF-02 | Le préflight indique ensemble toutes les entrées de preuve manquantes. | Aucun manque ou échec n'est masqué; READY_TO_APPLY reste réservé à une couverture complète. | File sensible avec plusieurs migrations et tests requis absents. | Résultat précis du préflight et tests de contrat. |
| PERF-03 | Une modification locale ne déclenche que les validations dont les dépendances sont prouvées. | Imports locaux et ressources littérales consommées sont suivis; graphe incomplet, config Node, FULL et RELEASE conservent leurs fallbacks. | Modification de doc et de JSON lus via `readFileSync` sans import de ressource; consommateur sélectionné, suite sans lien laissée hors sélection. | Test ciblé du sélecteur Node et preuve sur candidat exact. |
| PERF-04 | Une correction utilise le diagnostic et la cause racine avant toute relance longue. | Après deux échecs de même signature, une hypothèse causale distincte et un indice sont requis. | Résultats multiples d'une campagne, échec répété, changement pertinent et contrôle indépendant. | Tests du registre anti-relance et preuve des relances exécutées. |
| PERF-05 | Les cycles ordinaires diminuent leur durée murale mesurée d'au moins 50 %. | Protocoles, bases, environnements et exigences de preuve restent comparables. | Comparer les séries déjà disponibles; accepter `NON_MESURÉ` si aucune comparaison équivalente n'existe. | Mesures avant/après comparables, ou limite explicitement qualifiée. |

## Référence mesurée disponible

Le run SQL `46519856326` sur `a3b9f9dc` a duré environ 237 secondes entre la
planification et la fin. La tâche de démarrage Supabase éphémère a pris 116 s,
le replay migrations/seed 41 s, et la preuve PostgreSQL/concurrence 5 s. Le
cache Node a été restauré et `npm ci` était SKIPPED. La durée du run ne peut
donc pas être attribuée aux assertions seules. Ce cas précis est une référence
SQL; il ne représente pas encore un gain après optimisation.

Le run `46521385903` a exécuté 66 obligations SQL/concurrence en 5 min 41 s sur
le même SHA. Son périmètre est différent et ne constitue pas un avant/après
comparable. Il atteste que la planification consolidée a couvert les entrées
sensibles requises sans FULL.

## Bilan consolidé de réception — 2026-12-01

| Surface | Mesure disponible | Conclusion |
|---|---|---|
| SQL | 241 s → 69 s, soit −71,4 % (mesures de workflows publiés communiquées pour ce lot) | Gain confirmé selon la comparaison du workflow; ne pas relancer la référence. |
| Node | 313 s → 61 s pour les jobs comparés | Gain confirmé pour ces jobs; les périmètres diffèrent, donc ce n'est pas une comparaison stricte du coût total Node. Le run `46519486622` confirme un ancien job Node à 314 s, mais son scope n'est pas assimilé à celui du job à 61 s. Le CI du premier correctif de sélection (`46548027747`) a passé en 323 s, mais sélectionné les 218 suites après que le scanner a traité `--script=...` comme un chemin absent; ce fallback complet n'est pas un gain mesuré. Le correctif de cette ambiguïté suit dans ce lot. |
| Web | Les jobs `web-tests` des runs `46507747305`, `46509937217`, `46511100462` et `46516535469` ont duré respectivement 63, 56, 46 et 46 s. Les jobs `web-static` correspondants ont duré 240, 209, 223 et 243 s. | Mesures de coût, sans baseline appariée avant/après ni identité de scope commune : aucun gain Web global démontré. |
| Mobile | `mobile-validation` a duré 58 s sur `46509937217` et réussi. Sur les runs récents `46474510226` et `46544057647`, la lane est `SKIPPED`. | Coût ponctuel connu, mais aucune comparaison équivalente avant/après; aucun gain Mobile démontré. `SKIPPED` ne vaut pas PASS. |
| Publication concurrente | Aucun chronométrage comparable du publisher ou de la phase de finalisation Git n'a été retrouvé dans les rapports consultés. | Gain non mesuré; les durées globales CI ne sont pas un substitut à la durée du publisher. |

Les runs Web/Mobile sont des historiques de jobs de CI consultés après la
publication; leurs durées couvrent les jobs, pas nécessairement le chemin
critique d'une contribution ni les coûts de publication. Les téléchargements
de cache et installations sont distincts et ne sont pas additionnés aux durées
murales concurrentes. Les validations d'installation répétées entre jobs sont
visibles dans le workflow, mais chaque job s'exécute dans un runner isolé; aucun
bénéfice net démontré ne justifie de les fusionner ou de supprimer une étape.

Le résidu documenté reste surtout le coût d'initialisation/validation Web
(`web-static` autour de 209–243 s dans ces quatre runs), sans mesure comparable
permettant d'en attribuer une fraction à une redondance supprimable. Aucune
campagne Web, Mobile ou publication supplémentaire n'a été lancée pour compléter
la matrice.

## Lots et réception

1. Réutiliser sans affaiblissement les artefacts SQL exacts déjà produits et
   présenter tous les manques en une fois.
2. Mesurer les owners de validation, sélection, hooks et publisher avant de
   toucher à leur orchestration.
3. Corriger les surcoûts démontrés par ordre de gain attendu, réutiliser les
   sélecteurs/registre existants et préserver les fallbacks.
4. Comparer les six scénarios représentatifs avec le même protocole.

Les objectifs de durée par taille restent indicatifs; la criticité et la
STOP CONDITION priment. Aucun lot ne réduit les assertions, seuils, protections
AuthN/AuthZ/RLS, contrôles FULL/RELEASE, ni les exigences de publication.
