# R1 (ancien lot 3) : historique, budgets et révisions personnelles

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base lue `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. [Version historique](https://github.com/maxd4/CleanmyMap/blob/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/06_LOT_3_SUIVI_BUDGET.md).


**Owner :** `personal_ai_declarations`, routes `/api/personal-ai/declarations`, `/api/personal-ai/imports`, normalisation et estimateur existants. Périmètre Web et backend partagé uniquement si nécessaire. R0 qualifie le contrat privé et ses preuves ; ne pas réutiliser le SQL historique.

## Jalon 1 : historique et agrégats

Historique owner-scoped trié/filtré par période, fournisseur, modèle, éditeur, hébergeur, cloud/local, origine, modalité, statut actif/exclu/partiel. Montrer version de normalisation, méthode/facteurs, couverture et provenance. Mois UTC [début, fin[ : totals logiques dédupliqués, entrée/cache une fois, sortie/reasoning une fois, requêtes, coûts par devise, énergie, carbone/eau par frontières compatibles. Une période traversant deux mois sans ventilation fiable ne donne pas une attribution mensuelle fictive. Pas de somme de bucket et de détail qui le couvre, de mesures et proxy incompatibles, ou de scopes projet/personnel. Les usages rapides sans tokens restent une activité distincte. Afficher total connu minimal et données exclues/non couvertes. Une déclaration à zéro ne devient pas mesure.

Tableau Conflits : choisir la source prioritaire, exclure/réactiver, corriger, supprimer et réimporter idempotemment via owners actuels ; pas de fusion destructive. Rapprocher identités et recouvrements déjà gérés par l'import. Ne pas inventer des formats de fichiers supplémentaires ni demander une clé Admin fournisseur.

## Jalon 2 : budgets et recalcul

Budget mensuel facultatif en tokens logiques, positif ou nul si le contrat le permet explicitement, alerte configurable proposée à 80 % seulement sur activation. Budget absent distinct de zéro ; pour budget nul, pas de division et dépassement si usage connu positif. Totaux incomplets : valeur minimale et couverture, pas d'usage exhaustif ou quota fournisseur. Budget monétaire optionnel par devise et période, sans conversion coût/tokens/kWh ; taux de change seulement sourcé/date si fonctionnalité demandée. Seuil énergétique éventuel seulement scénario séparé des kWh mesurés. Aucun blocage fournisseur. Recalcul volontaire : conserver source d'origine, ancien résultat et nouvelle révision méthodologique (version, facteurs, entrées/hypothèses, date), avec delta seulement comparable. Ne pas recalculer PDF historique ni résultat tiers. Étendre l'owner actuel sans table concurrente de déclarations ; si persistance budget/révision manque, contrat minimal FK owner et écritures server-only, CAS/idempotence/transaction, suppression et RLS selon gouvernance.

## Jalon 3 : restitution et preuve

Dans Reports, synthèse, activité temps, répartition, budget, historique, conflits. Les objectifs V2 restent des scénarios volontaires non persistés à ce stade. Liens vers méthodologie et Actions sans double UI. Anonyme : uniquement fonctions publiques établies, jamais historique/budget. Aucune donnée privée dans les snapshots publics, admin projet, rapports publics ou Mobile sans consommateur autorisé. No-store, filtrage propriétaire avant pagination, validation serveur et concurrence.

Tests UTC, couverture partielle, doublons/recouvrement, cache/raisonnement, budget nul/absent/seuil, devises, révision non destructive, réimport et suppression. API A/B et SQL/transaction ciblés sur CI éphémère si mutation/persistance, E2E authentifié pertinent. Actualiser owners et fiches CURRENT, pas de migration distante implicite.

**STOP CONDITION** : historique cohérent, budgets indépendants, recalcul versionné sans fuite ni double comptage ; preuves des nouveaux contrats, versions et garde-fous qualifiées.
