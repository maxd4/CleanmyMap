# Arbitrages de migration et de cohérence post-V2

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base SHA: `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. référence historique au commit SHA: `82e2d434deb26091507fc0f6d303c4100329139c`.


Ce document remplace l'errata d'intégration de novembre. Les anciennes instructions de création de route, de noyau, de frontière énergétique et de stockage initial sont consommées ou supplantées : réutiliser les owners réellement présents.

1. Après réception V2, ne plus utiliser `RISQUE_CONVENTIONNEL` comme contrainte même dite symbolique. 500 L est une convention de risque potentiel non comparable à une consommation d'eau. Les seuils actifs séparés, données inconnues et statut final suivent V2. L'ancien ratio de cleanwalk 5 kg est abandonné, y compris dans les exemples de suivi et comparateur.
2. RTE 2024 par défaut historique, RTE 2025 consommation opt-in ; LBNL US historique ; un changement de référentiel doit avoir frontière, millésime et version. L'énergie de site comprend PUE ; local wall ne devient pas IT. Pas de +30 % sur l'ACV EcoLogits déjà incorporée. Pas d'agrégat traité comme une seule requête, de cache/reasoning double compté ou de prix converti en énergie.
3. La route cible est `/reports?tab=empreinte-ia`, avec liens/ancres existants ; l'ancienne URL est une redirection de compatibilité. Ne pas imposer l'ancienne palette Apprendre à Reports. Le solveur éphémère ne crée pas de preuve terrain, badge, défi persistant, crédit ou dette. R6 introduit éventuellement le défi privé, sans récompenses avant R8.
4. Le SQL historique `personal_ai_usage_records`/budgets/revisions n'est pas un schéma applicable : le domaine `personal_ai_declarations` et les RPC server-only sont déjà versionnés. Ne jamais réintroduire INSERT/UPDATE direct authenticated. Les futurs budgets/révisions utilisent l'owner actuel et la plus petite extension justifiée.
5. Les métadonnées déclarées `API`, `SUBSCRIPTION`, `LOCAL_OWNED` ne prouvent aucun tarif, quota, modèle, effort ou disponibilité. R5 les utilise seulement avec preuves indépendantes. Les scénarios IA et les coûts des salariés restent privés.
6. Ne pas ajouter de bénéfice climatique total à une contribution de recyclage déjà incluse dans l'ACV comparative. Pas de coefficient de toxicité universel, ni d'heures personnelles dérivées d'une durée collective. Les notes S/I/P restent confinées à la méthode scientifique.
7. Les preuves historiques et les valeurs V1 restent reproductibles via Git ; `01`, `19` et `23` ne sont pas des ordres d'activer des formules remplacées. Toute comparaison de valeurs anciennes et nouvelles indique version et frontière.
