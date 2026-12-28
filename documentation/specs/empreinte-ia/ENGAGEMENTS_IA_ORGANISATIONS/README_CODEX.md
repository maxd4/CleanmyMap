# Engagements IA personnels et organisationnels

**Statut : PLAN / candidat documentaire non intégré.** Préparé le 7 décembre 2026 à partir de `main` SHA `784c85c32642e7a3cc39c7f8a176002a99886a60`. Aucun runtime, schéma SQL ni état distant n'est modifié par ce dossier.

## Objectif

Relier l'estimateur IA, les plans d'action environnementaux et le suivi des réalisations à un bilan personnel ou au bilan partagé d'une organisation vérifiée. Le même moteur scientifique sert tous les bénéficiaires. L'empreinte passée reste un historique, les objectifs volontaires progressent par réalisations admissibles. Aucun score de neutralité ou de compensation automatique.

## Owners et intégration

- `apps/web/src/lib/environmental-impact-estimator/` et `/api/personal-ai/` : normalisation, import, calcul et snapshots de consommation. Le contrat actuel est strictement owner-scoped ; l'extension organisationnelle reste à implémenter.
- `apps/web/src/lib/organizations/{contracts,service,report,report-summary}.ts`, `/api/organizations`, `/api/reports/organization` : identité organisationnelle, adhésions, sites, campagnes, rapport privé. Les rôles `owner`, `manager`, `site_manager`, `member` et les scopes serveur font autorité ; un rôle de parcours ou un nom d'employeur n'est pas une permission.
- `apps/web/src/lib/actions/participation/{individual-impact,group-participation-impact-read,post-action-claims}.ts` : mesures, allocation de parts, participations et révisions. Aucun nouveau calcul de partage physique indépendant.
- `apps/web/src/components/pilotage/enterprise-organization-workspace.tsx` : workspace de huit vues existantes ; ajouter uniquement la vue nécessaire.
- `apps/web/src/lib/reports/` : projection, snapshots et PDF privés. Réutiliser les contrôles d'accès, scopes et historiques existants.
- `documentation/features/enterprise-organizations-CURRENT.md`, `documentation/product/SCIENTIFIC_PROTOCOL.md` et fiches route-first concernées : owners documentaires à mettre à jour avec leur lot fonctionnel.

## Convergence avec les plans existants

Les identifiants ENG-14 à ENG-17 désignent cette extension, **pas** les anciens lots numérotés de `../SPECIFICATIONS_PLAN/`. Lire en priorité `06_LOT_3_SUIVI_BUDGET.md`, `14_POST_LOT_10_ATTESTATIONS_SALARIES_PARTAGE.md`, `15_POST_LOT_14_AFFECTATION_STRUCTURES_TABLEAU_RSE.md`, `16_POST_LOT_15_RAPPORTS_FINANCEMENT_PILOTE.md`, `17_CADRE_RSE_REGLEMENTATION_PILOTE.md`, `24_ARBITRAGES_PREUVES_ET_PRIORITES.md` et `ERRATA_CONTRATS_0_08.md`. Ne pas réimplémenter les fonctionnalités déjà présentes. Ces textes restent PLAN et leurs autres décisions utiles restent applicables.

Arbitrage produit nouveau : pour le **suivi d'engagement IA**, aucune attribution automatique d'une part à l'organisateur, à l'employeur ou au compte personnel. L'utilisateur choisit et confirme son bénéficiaire (personnel proposé par défaut dans l'UI). Cette décision précise l'ancien plan 15 pour ce nouveau périmètre, sans modifier les attributions opérationnelles existantes. Partager une attestation ne transfère aucune part. L'affectation d'une part ne transfère aucun droit de gestion de l'Action. Le bilan d'événement conserve son total physique ; les bilans d'engagement ne sont pas additionnables à ce total. Réconcilier explicitement l'ancien plan avec cet arbitrage dans les owners lors de l'intégration, sans régression de la quote-part organisateur.

Les lots de calcul, profils de collecte, équivalences et recommandations de la conversation précédente (9 à 13) fournissent les résultats et le catalogue d'actions lorsqu'ils sont intégrés. Le plan ENG ne les réimplémente pas et n'invente pas de contrat runtime déjà publié. ENG-14 peut avancer sur les déclarations et l'attribution existantes ; les champs de recommandations non encore disponibles restent indisponibles, jamais simulés. ENG-16 dépend du catalogue qualifié pour les impacts calculables. ENG-17 exige les contrats reçus.

## Ordre et périmètre

| Lot | Spécification | Dépendance |
|---|---|---|
| ENG-14 | [Fondation des bilans](ENG-14_BILANS.md) | Déclarations IA et organisations existantes |
| ENG-15 | [Affectation des collectes](ENG-15_COLLECTES.md) | Contrat bénéficiaire ENG-14 |
| ENG-16 | [Contributions complémentaires](ENG-16_CONTRIBUTIONS.md) | ENG-14 et catalogue qualifié |
| ENG-17 | [Parcours et rapports](ENG-17_INTERFACE.md) | ENG-14, ENG-15, ENG-16 et recommandations reçues |

ENG-15 et ENG-16 peuvent avancer en parallèle après stabilisation ENG-14, sur hunks compatibles. Ne pas créer de branche, clone, worktree ou registre de gouvernance concurrent. Appliquer AGENTS.md, AI_WORKFLOW.md et règles scoped courantes, publisher obligatoire, preuves ciblées. Les contrats sensibles nécessitent des tests positifs et négatifs avec PostgreSQL éphémère via les lanes autorisées ; aucun Supabase local/Docker. Les preuves manquantes sont qualifiées conformément à R03, sans faux PASS ni application distante non autorisée.

## Réception commune

La [matrice d'acceptation](RECETTE.md) fixe les cas minimaux et les invariants. Ne pas compter deux fois une activité ou une contribution, ni fusionner des grandeurs incompatibles. Les valeurs inconnues restent NA avec couverture. Chaque lot transfère les connaissances durables aux owners existants avec son code et ses tests. Ce dossier est temporaire ; après réception et vérification des références, retirer les spécifications consommées, puis le dossier complet lorsque plus aucune preuve ou décision ne dépend de lui. Aucun journal d'exécution permanent ici.
