# Plans locaux de CleanMyMap

**Statut : PLAN / EXECUTION.** Cet index décrit les plans locaux à la racine de `documentation/plans/`. Le [backlog opérationnel externe](../../CHATGPT.md#backlog-opérationnel-chatgptcodex) est référencé par `CHATGPT.md`. La [roadmap produit priorisée](../product/roadmap-priorisee.md) reste l'autorité des priorités globales ; les [candidats actifs](../specs/README.md) et les défauts critiques réellement démontrés priment sur les extensions. Le [programme 2027](../development/roadmap-2027-dev-web-mobile-codex.md) fournit le contexte temporel.

## Ordre des plans locaux

Consulter les plans dans l’ordre indiqué selon le chantier concerné. Partir du checkout actuel, ne pas répéter les acquis et traiter les sous-lots selon leur ordre interne. Clôturer chaque périmètre par ses preuves et sa STOP CONDITION ; si un accès, accord, donnée, preuve ou candidat indispensable manque, noter BLOCKED/CONDITIONAL et poursuivre le rang indépendant suivant. Ne pas activer un chantier dépendant d'un rang bloqué. Réception et publication suivent AGENTS.md ; aucune exécution ni activation n'est attestée par cet index.

| Rang | Priorité | Plan | Dépendance / condition |
|---:|---|---|---|
| 01 | P0/P1 | [Convergence UI/UX](./PLAN_MACRO_LOTS_UI_UX_CODEX.md) | Owners et preuves existantes ; phases natives conditionnelles |
| 02 | P0 | [Réception des parcours Web](./audit-parcours-web.md) | Surfaces stabilisées après lots UI/UX et candidats actifs |
| 03 | P1 | [Cartographie participative du site](./cartographie-web-participative.md) | Inventaire route-first et réception ; accès autorisé au classeur |
| 04 | P1 | [Synchronisation des actions externes](./synchronisation-actions-externes.md) | Parcours Actions stable ; réception SYNC-A et sources autorisées |
| 05 | P1 conditionnel | [Interopérabilité et multidiffusion](./interoperabilite-api-engagement.md) | Socle de synchronisation reçu ; accords et accès |
| 06 | P1 conditionnel | [Référents de l'entretien de quartier](./referents-entretien-quartier-paris.md) | Annuaire reçu ; données institutionnelles vérifiées |
| 07 | P1 conditionnel | [Données externes](./donnees-externes-cartographie-dechets.md) | Cartographie reçue ; droits des sources prouvés |
| 08 | P1 recherche | [Calibration scientifique du planner](./calibration-scientifique-planner.md) | Parcours Actions/planner stables ; observations admissibles |
| 09 | P1 | [Calques de la carte d'itinéraire](./calques-carte-itineraire.md) | Planner reçu ; projections et sources disponibles |
| 10 | P2 conditionnel | [Micro-lieux et risque de pollution](./enrichissement-micro-lieux-risque-pollution.md) | Sources qualifiées, protocole de calibration et gate §2 |
| 11 | P2 conditionnel | [Annotations et corrections de pollution](./heatmap-annotations-communautaires.md) | Heatmap stabilisée ; gate §1.2 ; indépendant du facteur revenu |
| 12 | P3 recherche différée | [Pondération socio-démographique](./ponderation-socio-demographique-heatmap.md) | Protocole scientifique et données indépendantes |

## Hors file d'exécution

- [Ateliers de sensibilisation et ressources](./ateliers-sensibilisation/README.md) : catalogue pédagogique, à activer avec les accords et conditions propres aux ateliers ; pas une file Codex.
- [Rapport d'impact](./rapport_impact/impact_IA.md) : zone protégée ; ne pas restructurer, déplacer, renommer ni exécuter comme plan.
- [Index des 13 chantiers fonctionnels](../product/index-chantiers-fonctionnels.md) : index thématique, non prioritaire.
- [Documents opérationnels et partenariats](../operations/README.md) : terrain, contacts, recherches et programme hors code ; [programme de développement](../development/roadmap-2027-dev-web-mobile-codex.md) : horizon de référence.
- [Ateliers DU](./ateliers_DU.md) et [Journal DU](./journal_impact_DU.md) : deux renvois de compatibilité conservés pour les liens du rapport protégé ; contenus historiques déplacés dans les audits opérationnels.

Lorsqu'un plan est consommé, conserver les connaissances durables dans l'owner canonique et retirer son entrée active ; aucune copie miroir ou tâche de réimplémentation.
