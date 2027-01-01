# Plans de référence de CleanMyMap

**Statut : PLAN / INDEX DOCUMENTAIRE.** Ce dossier rassemble les documents de cadrage technique et scientifique de `documentation/plans/`. L'unique file de prompts exécutables est le classeur Google Sheets privé référencé par [`AI_WORKFLOW.md`](../../AI_WORKFLOW.md#file-opérationnelle-de-prompts). La [roadmap produit priorisée](../product/roadmap-priorisee.md) porte le cadrage stratégique ; les [candidats actifs](../specs/README.md) et les contrats `CURRENT` des domaines priment sur ces plans. Le [programme 2027](../development/roadmap-2027-dev-web-mobile-codex.md) fournit l'horizon prévisionnel.

## Plans et cadrages techniques

Ce tableau oriente vers les documents conservés pour leurs contrats, sources, hypothèses, arbitrages et conditions d'activation ; il ne constitue ni un ordre de passage ni une file d'exécution.

| Domaine | Document | Statut et portée |
|---|---|---|
| UI/UX (historique) | [Convergence UI/UX](./PLAN_MACRO_LOTS_UI_UX_CODEX.md) | `HISTORY` — programme des 12 macro-lots clôturé dans [la matrice des 48 IDs](../design-system/MATRICE_ASTUCES_UI_UX_CLEANMYMAP.md#c-rapprochement-final-des-48-ids) |
| Parcours Web | [Réception des parcours Web](./audit-parcours-web.md) | `PLAN` — périmètre route-first A01 à A24 et critères d'audit |
| Cartographie du site | [Cartographie participative du site](./cartographie-web-participative.md) | `PLAN` — modèle éditorial, projections et boucle Feedback |
| Actions externes | [Synchronisation des actions externes](./synchronisation-actions-externes.md) | `PLAN` — socle SYNC-A reçu ; connecteurs et inscriptions conditionnels |
| Interopérabilité | [Interopérabilité et multidiffusion](./interoperabilite-api-engagement.md) | `PLAN / PROPOSITION` — cadrage API Engagement et JeVeuxAider |
| Territoire Paris | [Référents de l'entretien de quartier](./referents-entretien-quartier-paris.md) | `PLAN` — analyse institutionnelle DDCT/REQ et sources |
| Données externes | [Données externes](./donnees-externes-cartographie-dechets.md) | `PLAN / INVENTAIRE CANDIDAT` — séparation observation / historique / infrastructure |
| Science planner | [Calibration scientifique du planner](./calibration-scientifique-planner.md) | `PLAN / RECHERCHE` — hypothèses, unités et protocole D1–G1 |
| Calques carte | [Calques de la carte d'itinéraire](./calques-carte-itineraire.md) | `PLAN` — catalogue de restitution et gestionnaire de calques |
| Micro-lieux | [Micro-lieux et risque de pollution](./enrichissement-micro-lieux-risque-pollution.md) | `PLAN / PARTIAL PILOT` — catalogue P0/P1/P2, taxonomie et contrat spatial |
| Actions / IA | [Pilote d’estimation photographique des déchets](./estimation-photographique-dechets.md) | `PLAN` — masse hors mégots uniquement, ACT-020 requis, activation interdite |
| Annotations | [Annotations et corrections de pollution](./heatmap-annotations-communautaires.md) | `PLAN` — pas de 20 points, 5 niveaux, 4 commandes et gate §1.2 |
| Socio-démographie | [Pondération socio-démographique](./ponderation-socio-demographique-heatmap.md) | `PLAN / DEFERRED / HYPOTHESIS` — matrice d'hypothèses et biais |
| Calcul R&D / IA | [Google Colab MCP et GPU L4 / G4](./google-colab-mcp-gpu.md) | `PLAN / R&D` — usage hors P0, choix L4/G4, budget CCU et garde-fous sécurité |

## Autres documents du dossier

- [Ateliers de sensibilisation et ressources](./ateliers-sensibilisation/README.md) : catalogue pédagogique, activé selon ses propres conditions.
- [Rapport d'impact](./rapport_impact/impact_IA.md) : zone protégée ; ne pas restructurer, déplacer, renommer ni exécuter comme plan.
- [Index des 13 chantiers fonctionnels](../product/index-chantiers-fonctionnels.md) : index documentaire thématique.
- [Documents opérationnels et partenariats](../operations/README.md) : terrain, contacts, recherches et programme hors code ; [programme 2027](../development/roadmap-2027-dev-web-mobile-codex.md) : horizon prévisionnel.
- [Ateliers DU](./ateliers_DU.md) et [Journal DU](./journal_impact_DU.md) : renvois de compatibilité conservés pour les liens du rapport protégé.

Lorsqu'un plan est consommé, transférer ses connaissances durables dans l'owner canonique concerné sans créer de copie miroir.
