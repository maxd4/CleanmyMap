# R3 (ancien lot 12) : entraînement, modèles et limites

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base lue `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. [Version historique](https://github.com/maxd4/CleanmyMap/blob/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/12_POST_LOT_11_ENTRAINEMENT_MODELES_IMPACTS.md).


R3 dépend des fondations EcoLogits et de la réception E4, non de la gamification. Utiliser `01` §14 et `13` pour les recherches historiques ; les contenus humains préparés dans E4 rejoignent leur owner durable, sans réécriture parallèle.

## Jalon 1 : preuves et calculs

Registre facultatif de preuves attachées au modèle/version/phase dans l'owner canonique (pas de deuxième catalogue). `phase`, source et date, énergie GPU_ONLY/IT_FULL/FACILITY/peak_capacity_estimate/unknown, PUE, CO2e location-based/market-based, eau consommée/prélevée, tokens avec sémantique, filiation, benchmark, provenance, statut, couverture. GPU-heures × puissance de pointe = estimation nominale, pas mesure. Pas de coût de famille imputé à un modèle spécifique. Pas de paramètres d'architecture propriétaire inventés comme observation.

Comparer `R_E=E_train/E_user` en kWh uniquement pour même version/phase et frontières comparables, E_user>0 ; sinon NA. Les ratios de volumes de tokens ne sont pas des rapports d'énergie ou de pollution. Simulateur éphémère `E_train/U`, `E_train/(U*D)`, `E_train/(U*E_inference_personne_jour)` et `E_train/E_inference_personne_jour` avec U et D hypothétiques positifs, distinguer flotte/personne ; la dilution comptable n'efface pas l'énergie. `N_amortissement=E_dev_incremental/(E_ancien_par_tache-E_nouveau_par_tache)` seulement si économie positive, tâches/qualité/périmètre compatibles et coût incrémental qualifié ; effet rebond séparé. Chat/document/agent = composition d'opérations, aucun multiplicateur fixe. Aucun entraînement ajouté au bilan, aux objectifs ou au défi.

## Jalon 2 : restitution pédagogique

Onglet/bloc « Comprendre les modèles » dans Reports, accès méthodologie et Apprendre, pas de page concurrente. Fiches BLOOM, Llama 3/3.1, Llama 3.2 post-traitement et Gemini inférence avec sources et limites `13` effectivement qualifiées. Comparaisons seulement si compatibles ; sinon exemple synthétique et NA. Ajouter les neuf dimensions de « Au-delà de l'empreinte environnementale mesurable » à partir de E4 : annotation, robotisation, emploi, artistes, géopolitique, gouvernance, sol, ressources/e-déchets, cognition/société. Indiquer faits, risques, incertitudes et attribution individuelle non démontrée. Aucun score social/territorial ni conversion en collecte.

Tests calculs positif/zéro/NA, même version, frontière incompatible, allocation, amortissement, aucune mutation ni ajout au total, confidentialité, UI responsive/accessibilité. Actualiser owners et fiches. R4 consomme ces contenus, pas un autre moteur.

**STOP CONDITION** : enseignement sourcé et comparaisons strictement pédagogiques, sans impact sur le calcul individuel ou les récompenses.
