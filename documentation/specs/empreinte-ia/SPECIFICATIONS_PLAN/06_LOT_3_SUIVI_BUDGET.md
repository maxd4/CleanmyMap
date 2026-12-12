# R1 (ancien lot 3) : historique, budgets et révisions personnelles

**Réception R1 : noyau historique, budgets et révisions publié dans `b47d765a2e09ef9ee84a642515a4b611cd1f1645`.** Cette fiche reste `PLAN / CONDITIONAL` pour les exigences non déclarées reçues par ce commit ; elle ne prouve pas leur implémentation complète. Base historique de révision : `82e2d434deb26091507fc0f6d303c4100329139c`.


**Owner :** `personal_ai_declarations`, routes `/api/personal-ai/declarations`, `/api/personal-ai/imports`, normalisation et estimateur existants. Périmètre Web et backend partagé uniquement si nécessaire. R0 qualifie le contrat privé et ses preuves ; ne pas réutiliser le SQL historique.

## Jalon 1 : historique et agrégats

Historique owner-scoped trié/filtré par période, fournisseur, modèle, éditeur, hébergeur, cloud/local, origine, modalité, statut actif/exclu/partiel. Montrer version de normalisation, méthode/facteurs, couverture et provenance. Mois UTC [début, fin[ : totals logiques dédupliqués, entrée/cache une fois, sortie/reasoning une fois, requêtes, coûts par devise, énergie, carbone/eau par frontières compatibles. Une période traversant deux mois sans ventilation fiable ne donne pas une attribution mensuelle fictive. Pas de somme de bucket et de détail qui le couvre, de mesures et proxy incompatibles, ou de scopes projet/personnel. Les usages rapides sans tokens restent une activité distincte. Afficher total connu minimal et données exclues/non couvertes. Une déclaration à zéro ne devient pas mesure.

Tableau Conflits : choisir la source prioritaire, exclure/réactiver, corriger, supprimer et réimporter idempotemment via owners actuels ; pas de fusion destructive. Rapprocher identités et recouvrements déjà gérés par l'import. Ne pas inventer des formats de fichiers supplémentaires ni demander une clé Admin fournisseur.

## Jalon 2 : budgets et recalcul

Budget mensuel facultatif en tokens logiques, positif ou nul si le contrat le permet explicitement, alerte configurable proposée à 80 % seulement sur activation. Budget absent distinct de zéro ; pour budget nul, pas de division et dépassement si usage connu positif. Totaux incomplets : valeur minimale et couverture, pas d'usage exhaustif ou quota fournisseur. Budget monétaire optionnel par devise et période, sans conversion coût/tokens/kWh ; taux de change seulement sourcé/date si fonctionnalité demandée. Seuil énergétique éventuel seulement scénario séparé des kWh mesurés. Aucun blocage fournisseur. Recalcul volontaire : conserver source d'origine, ancien résultat et nouvelle révision méthodologique (version, facteurs, entrées/hypothèses, date), avec delta seulement comparable. Ne pas recalculer PDF historique ni résultat tiers. Étendre l'owner actuel sans table concurrente de déclarations ; si persistance budget/révision manque, contrat minimal FK owner et écritures server-only, CAS/idempotence/transaction, suppression et RLS selon gouvernance.

## Jalon 3 : restitution et preuve

Dans Reports, synthèse, activité temps, répartition, budget, historique, conflits. Les objectifs V2 restent des scénarios volontaires non persistés à ce stade. Liens vers méthodologie et Actions sans double UI. Anonyme : uniquement fonctions publiques établies, jamais historique/budget. Aucune donnée privée dans les snapshots publics, admin projet, rapports publics ou Mobile sans consommateur autorisé. No-store, filtrage propriétaire avant pagination, validation serveur et concurrence.

Tests UTC, couverture partielle, doublons/recouvrement, cache/raisonnement, budget nul/absent/seuil, devises, révision non destructive, réimport et suppression. API A/B et SQL/transaction ciblés sur CI éphémère si mutation/persistance, E2E authentifié pertinent. Actualiser owners et fiches CURRENT, pas de migration distante implicite.

## Contrat d’implémentation R1 (candidat, 11/12/2026)

- `personal_ai_declarations` reste l’unique source des déclarations et conserve ses RPC d’écriture owner-explicites existantes. Aucun SQL de `SQL_CANDIDATE_NOT_APPLIED` n’est réintroduit.
- Les synthèses mensuelles sont des projections des déclarations actives déjà dédupliquées par identité d'import (sinon par identifiant de déclaration). Les périodes UTC traversant plusieurs mois sans ventilation sont signalées dans chaque mois concerné et ne sont attribuées à aucun total mensuel. Les soldes de budget restent inconnus pendant un chargement, après une erreur, sur un historique partiel, en présence d'un usage token/coût inconnu ou d'une période traversant plusieurs mois.
- Les tokens logiques, l’activité rapide sans tokens, le coût par devise et l’énergie par frontière restent des axes distincts. CO₂e/eau sont regroupés par version de méthode et de facteurs. Les valeurs inconnues restent `NA`; les totaux de l’interface sont explicitement partiels tant que la pagination de l’historique n’est pas complète.
- Le stockage complémentaire minimal est limité à `personal_ai_monthly_budgets` (metric `TOKENS` ou `COST`, devise uniquement pour le coût, CAS de révision) et `personal_ai_scientific_revisions` (FK owner/déclaration, snapshots et versions précédentes/nouvelles, append-only, idempotence). RLS expose uniquement la lecture du propriétaire; écritures par RPC `service_role` avec owner fourni après authentification Clerk. La suppression efface la cible et conserve uniquement un tombstone de révision; une recréation continue cette séquence CAS et refuse les anciennes révisions.
- Le recalcul est côté serveur et refuse les sources importées ou les scénarios rapides séparés. Il ne modifie ni la déclaration ni son snapshot historique; deux tentatives vers les mêmes versions scientifiques ne créent pas un deuxième résultat.
- Statut de réception : **PARTIEL** tant que les validations PostgreSQL/RLS, courses concurrentes, E2E authentifiés et contrôles Vercel requis ne sont pas tous réussis sur le correctif publié. Les preuves historiques R0 restent rattachées à leur SHA d'origine; elles ne sont pas relancées pour changer leur attribution documentaire.

**STOP CONDITION** : historique cohérent, budgets indépendants, recalcul versionné sans fuite ni double comptage ; preuves des nouveaux contrats, versions et garde-fous qualifiées.
