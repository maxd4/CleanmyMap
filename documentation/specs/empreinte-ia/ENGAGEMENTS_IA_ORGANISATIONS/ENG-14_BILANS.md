# ENG-14 — Bilans personnels et organisationnels

**Contrat intégré au code.** Les preuves de réception PostgreSQL et CI restent à vérifier sur le SHA publié. Les lots ENG-15 et ENG-16 conservent leurs extensions opérationnelles. Le contrat des objectifs repose sur les snapshots scientifiques enregistrés par le moteur IA.

## Sources et bénéficiaires

Les déclarations `personal_ai_declarations` restent la source de consommation. Le propriétaire de la source, le bénéficiaire comptable et les droits de lecture sont distincts. Un bénéficiaire effectif est soit le compte personnel, soit une organisation vérifiée explicitement choisie. Les liens multiples historiques exigent une résolution explicite. Un calcul non enregistré ne contribue à aucun bilan.

La réaffectation appartient à l’auteur de la déclaration. Le serveur vérifie le bénéficiaire attendu, l’adhésion active et le mandat de destination. La transaction conserve la source et son snapshot, journalise le changement et retire l’objectif devenu inéligible de la publication. Une nouvelle adoption reste volontaire. Le retrait d’adhésion ferme l’accès à l’organisation. Le retrait du partage par l’auteur reste possible.

Les périodes de consommation sont conservées sous la forme UTC [début, fin[. Les versions scientifiques et les versions de plans restent historiques. Les périodes chevauchantes ne sont pas réparties arbitrairement. Les sources ambiguës ou incompatibles ne sont pas additionnées au bilan commun. La comparaison réutilise le contrat de chevauchement des déclarations et leurs périmètres de source. Des comptes indépendants établis peuvent contribuer séparément.

## Lecture organisationnelle

Les responsables habilités à l’organisation entière accèdent aux agrégats contrôlés. Les membres déclarent leur propre usage professionnel avec consentement. Les lectures organisationnelles ne renvoient ni identifiant de déclaration individuelle, ni fournisseur, modèle, coût, facture ou identité personnelle. Les versions collectives exigent au moins trois auteurs distincts, des méthodes compatibles et l’absence de conflit détecté. Une nouvelle version différentiable sur un ou deux auteurs est refusée. Les rapports historiques sans preuve de cohorte sont conservés et masqués lorsque leur confidentialité ne peut être établie.

Les mandats limités à un établissement ne donnent aucun accès au bilan de l’organisation entière. Le schéma actuel des déclarations ne porte pas de rattachement d’établissement vérifié. Une lecture ou écriture propre à un établissement exige donc une extension explicite de ce contrat avant activation. Les droits ne se déduisent jamais d’un nom ou d’un domaine d’adresse.

## Objectifs volontaires

Une adoption choisit explicitement le périmètre opérationnel ou ACV partielle du snapshot. La cible carbone reprend les kg CO₂e de ce périmètre. L’équivalence hydrique reprend les litres du snapshot opérationnel lorsqu’ils existent. Une valeur inconnue reste NA. L’eau opérationnelle ne devient pas une mesure d’eau ACV. Les bilans organisationnels qualifiés exposent actuellement le périmètre opérationnel.

Un auteur peut sélectionner une révision scientifique enregistrée de sa déclaration
personnelle. Le serveur vérifie son appartenance à la déclaration et conserve
son identité dans la version du plan. Le bilan collectif conserve le snapshot
de déclaration partagé. Une révision personnelle ne change pas automatiquement
un agrégat déjà publié.

Les quantités de déchets, mégots et heures calculées par le solveur V2 sont des scénarios prévisionnels conditionnels. Leur composition, disponibilité locale et traitement ne sont pas démontrés. Elles ne constituent aucun sous-objectif obligatoire. Les anciennes versions restent consultables selon leurs droits historiques et leurs allocations physiques ne deviennent pas du CO₂e.

Un même plan possède une seule version effective. Une révision conserve les versions précédentes et retire la publication précédente. Pour une organisation et un périmètre, un second objectif effectif couvrant le même bilan est refusé. Un changement de bénéficiaire ou une exclusion retire l’objectif personnel devenu inéligible. Le snapshot historique demeure inchangé.

## Progression combinée et budget

Le contrat de projection réutilise les identités d’attribution et de contribution existantes. Une contribution doit porter une identité de source stable, une allocation explicite, une révision, une origine, une unité, un périmètre et un niveau de preuve. Une révision remplacée, une exclusion ou une identité conflictuelle ne donne aucun crédit. Une même équivalence ne peut être comptée par collecte et financement. Les mesures physiques, déclarations, scénarios conditionnels et équivalences documentées restent distincts.

Seules les équivalences documentées compatibles entrent dans la progression carbone ou eau. Une collecte déclarée ne démontre ni incorporation ni bénéfice climatique net. Les versements restent exprimés dans leur devise et ne prouvent aucun retrait. Les scénarios conditionnels sont affichables séparément. Le reste vaut max(0, cible − équivalences admissibles affectées) et le surplus est séparé. Les lots ENG-15 et ENG-16 portent les affectations opérationnelles de collectes et versements. Aucune quantité physique historique ne leur est convertie automatiquement.

Pour chaque offre compatible, le budget indicatif restant vaut max(0, cible kg CO₂e − équivalences admissibles kg CO₂e) / 1000 × tarif par tonne. Chaque projet est une alternative avec sa devise, sa nature et sa référence tarifaire. Un tarif absent reste NA. Aucun total des offres, conversion monétaire implicite, compensation certifiée ou neutralité climatique n’est revendiqué. Les réalisations ultérieures ne modifient jamais l’empreinte IA historique.

## Owners et preuves

Le moteur scientifique, les déclarations, les organisations et les objectifs existants restent propriétaires de leurs données. Le contrat de projection se trouve dans `ai-environmental-goal-contract.ts`, les transactions et permissions dans la migration additive `20261226000034_ai_footprint_goal_contract.sql`. Les cas B01 à B12 sont définis dans [RECETTE](RECETTE.md). Les preuves SQL/RLS et de concurrence sont exécutées dans la lane PostgreSQL éphémère du dépôt.

## STOP CONDITION

Une même activité ne contribue qu’une fois au bilan admissible. Les objectifs versionnés proviennent du snapshot choisi. Les données individuelles restent protégées et les réalisations ne réécrivent pas l’empreinte historique. Les preuves manquantes restent qualifiées comme telles.
