# Deltas documentaires candidats

Statut CANDIDATE. Insérer les paragraphes ci-dessous chez les owners indiqués après vérification de leur comportement et des règles documentaires scoped. Ne pas copier ce document dans CURRENT ; modifier les sections existantes plutôt que les dupliquer. Les lignes qui décrivent une fonctionnalité future restent PLAN tant que la preuve manque.

## `documentation/architecture/methodologie-creation-itineraire.md`

### Intégration au formulaire (après validation lots 1/2)
« Dans un formulaire de pré-action, toute recommandation valide est attachée au brouillon courant comme parcours opérationnel prévu. La géométrie, les groupes, le contexte de calibration, la preuve planner et les paramètres de la génération restent associés. Le rattachement ne crée pas une autre action et n'est pas une mesure de parcours effectué. Un résultat obsolète ou invalide n'est pas attaché. Une alternative ne remplace le parcours qu'après acceptation. Un parcours publié demeure actif jusqu'à acceptation explicite et autorisée de sa nouvelle version. »

### États et sauvegarde
« Les paramètres de saisie et le snapshot de requête sont distincts. Un changement pertinent invalide la génération courante et empêche son export ou son application. Une erreur de sauvegarde est distincte du rattachement en mémoire. Les anciens parcours valablement persistés conservent leur provenance ; la preuve d'une nouvelle soumission est vérifiée à la frontière serveur. »

## `documentation/pages_site/routes/02-agir/actions-new/actions-new-README.md`

« La préparation terrain donne accès au générateur dans le formulaire courant. Les données de contexte de l'action préremplissent la génération. Le résultat valide devient le parcours prévu et est repris avec le brouillon. Une action en zone fixe n'impose pas de génération. Les méthodes GPX et description manuelle restent disponibles. La consultation du Jour J utilise le parcours actif et ne modifie pas une version publiée. »

Adapter les fiches route/alias et espace organisation, coordinateur, signalements, événements et Jour J uniquement lorsqu'un parcours ou CTA a effectivement changé. Préserver les catégories CURRENT/PLAN et la responsabilité de chaque fiche.

## `documentation/architecture/paris-pressure-risk-model.md`, `paris-street-pollution-heatmap.md`, `route-predicted-risk-integration.md`

« Les risques de mégots et de déchets restent distincts. Les stations de mobilité partagée sont un proxy expérimental de fréquentation dont l'effet propre n'est pas prouvé. Les marchés et événements sont des facteurs existants dont l'affinement temporel doit éviter les doubles contributions. Le contexte des parcs distingue intérieur calme et points fréquentés. Les nouveaux signaux non calibrés ne modifient pas le classement actif. L'absence de source ou de couverture est représentée comme inconnue. Les importations sont versionnées et réalisées hors chemin critique de la requête. »

Le delta scientifique utile est transféré au plan `enrichissement-micro-lieux-risque-pollution.md` et aux owners du risque. Le snapshot des quatre familles reste expérimental et hors ranking ; les fusions, projections de rue et calibrations futures restent PLAN tant que les conditions d'entrée ne sont pas satisfaites.

## `documentation/plans/calques-carte-itineraire.md`

Mettre à jour uniquement l'état des étapes L1 à L4 effectivement réceptionnées. Pour chaque calque, indiquer l'owner de projection, la résolution, provenance, la disponibilité, la relation avec le classement et les preuves. Toute nouvelle couche expérimentale est explicitement distinguée de la couche de risque utilisée par le moteur. Les scénarios UX non réalisés restent PLAN.
