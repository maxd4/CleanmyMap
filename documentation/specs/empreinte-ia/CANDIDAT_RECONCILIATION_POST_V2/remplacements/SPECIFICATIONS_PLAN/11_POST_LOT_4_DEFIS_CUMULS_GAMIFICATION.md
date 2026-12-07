# R6 puis R8 (ancien lot 11) : défi privé, parts personnelles, récompenses conditionnelles

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base lue `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. [Version historique](https://github.com/maxd4/CleanmyMap/blob/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/11_POST_LOT_4_DEFIS_CUMULS_GAMIFICATION.md).


R6 est séparé de R8. La politique `GAMIFICATION_REGISTRY` classe toujours les kg/mégots et leur progression directe `NON_GAMIFIED` au SHA de référence. R8 n'est pas un préalable aux attestations et rapports. Ne pas déduire une dérogation automatique de la présence du vieux prompt.

## R6, jalon A : défi persistant volontaire

Un seul défi actif par compte V1, date, statut, configuration/version V2, objectifs activés indépendants, préférence, mix, filières, disponibilité et plafond facultatif. Aucune copie des tokens, Actions, ou événements de progression. Recalcul depuis déclarations owner-scoped, actives et dédupliquées, correction/exclusion révise le résultat. Préserver version et hypothèses ; ne pas mélanger scénario et mesure. Eau ACV uniquement compatible, risque 500 L affiché à part, nombre de mégots indépendant. Sans cible comparable, afficher partielle/NA ; pas de dette ni obligation. CRUD privé, serveur seul pour mutations sensibles, CAS/idempotence, RLS/grants ; réutiliser l'owner existant ou extension minimale. L'anonyme conserve la simulation locale.

## R6, jalon B : preuve personnelle canonique

Owners Actions : `individual-impact.ts`, `allocateActionParticipantImpact`, `group-participation-impact-read.ts`, projections et snapshots existants. La lecture observée calcule une révision à partir des timestamps d'Action/participants, ce qui ne démontre pas à soi seul une preuve append-only durable. Identifier l'owner de révision effective et réutiliser s'il satisfait le contrat ; sinon extension minimale lors des mutations de finalisation/correction/présence autorisées, jamais sur GET. Identité stable action/participant/user Clerk/metric/sourceRevision, kg hors mégots, mégots entiers, provenance `individual|quote_part|unavailable`, méthode, version, visibilité et admissibilité. Une mesure convertie/estimée garde sa qualification, jamais une pesée individuelle fictive.

Présence finale confirmée et action réelle admissible selon les règles canonique Actions et scope de visibilité. Pour ce défi personnel, conserver le périmètre public finalisé/approuvé/publié/visible/non annulé/non test historique ; une extension à des actions internes/invite_link nécessite règle explicite et preuves de scope, pas de publication indirecte. Mesures individuelles revues d'abord, quote-part du reliquat connu uniquement si données complètes ; répartir entiers des mégots et résidus déterministement, masse à résolution appropriée, somme <= total collectif et reliquat expliqué. Zéro/NA distincts. Une lecture tronquée/contradictoire = unavailable, pas de répartition approximative. Révision effective unique et corrections append-only ; retrait présence, annulation et invalidation réconcilient. Backfill historique seulement explicite, idempotent, sourcé, `HISTORICAL_RECONSTRUCTION`, jamais réputé figé à date ancienne. Dédupliquer action/utilisateur/métrique/révision effective. Pas d'affectation organisationnelle réelle dans R6.

## R6, jalon C : progression personnelle

Sur Reports, afficher cible, part attribuée individuellement/estimée séparément, reste quantitatif, dates, source et incertitudes. Une quantité attribuée réelle ne prouve ni recyclage ni bénéfice ACV ; R7 relie uniquement les filières attestées. Ne pas produire de « tokens compensés ». Ne pas modifier les KPI publics, autres progressions, preuves de présence et badges existants. Tests allocation, arrondis, corrections, révision, concurrency/CAS, owner A/B, aucune création au GET, lecture complète, invariance vis-à-vis du bénéficiaire futur, imports/budgets, SQL/RLS CI et E2E connecté. Actualiser contrats Actions et confidentialité.

**STOP CONDITION R6 :** défi utilisable et part personnelle effectivement traçable, sans récompense nouvelle ni transfert.

## R8 : dérogation de gamification CONDITIONNELLE

Décision proposée à conserver en PLAN, pas à activer automatiquement : huit paliers personnels attribués, mégots 25/100/500/2000 et déchets 1/5/25/100 kg, chacun badge +1 XP, 8 XP maximum, indépendants de tout usage IA. Quote-part estimée durablement attribuée admise uniquement avec qualification et anti-farming démontrés. Aucune récompense linéaire par gramme, mégot, clic, inscription, estimation ou total collectif ; aucune incitation à collecte dangereuse, aucun leaderboard quantitatif. L'ancien badge « 1M/10M/100M tokens couverts » reste HISTORIQUE/CONDITIONAL : à reformuler avant activation en objectif volontaire atteint, sans seuil de consommation IA, sans allégation de compensation, privé, 0 XP ; ne pas activer sous son libellé ancien ou condition de double seuil V1.

Si décision produit explicite et intégrité R6/R7 démontrées : adapter uniquement le registre et ledger de progression existants, identifiants stables, règlesVersion, événements idempotents et réconciliation retrait/correction, jamais second journal. Préserver les récompenses participation/MOHS/SPOGOMI, aucune dépendance au bénéficiaire entreprise. Tests paliers sous/exact/sur, cumul multi-actions, quote-part, retrait/recrédit sans farming, zéro/NA, A/B, révision effective, invariant autres progressions/Mobile. Sinon documenter le verrou et conserver NON_GAMIFIED ; pas de code dormant.

**STOP CONDITION R8 :** soit dérogation explicitement décidée, preuves et mécanismes bornés reçus ; soit PLAN conditionnel conservé sans activation. Ne jamais bloquer R9-R11 sur R8.
