# Domaine Actions

Ce dossier porte le domaine Actions côté application web : contrats de
données, validation, calculs d'impact et de qualité, géométrie, participation,
signalement, stockage et adaptateurs d'export.

## Formalités territoriales et couverture

- **Sources officielles interrogées côté serveur** : `IGN API Carto` (`apicarto.ign.fr/api/limites-administratives/commune`) pour l’intersection géométrique, `API GEO` (`geo.api.gouv.fr`) pour communes/EPCI, `DILA Annuaire` (`api-lannuaire.service-public.gouv.fr`) pour les fiches de compétence géographique, ainsi que les règles vérifiées `Paris.fr` (AOT Ville + accord distinct Préfecture de police) et `Service-Public` (F21899).
- **Sources documentaires non interrogées au runtime** : `BANATIC`, `SINOE / ADEME`, `DataAsso / API Association` (pas d’annuaire géographique ouvert de contacts personnels) et `INPN / OFB` restent des liens d’orientation sans résolution automatique de compétence ou de gestionnaire.
- **Limites et non-exhaustivité** : la résolution est bornée à `12` communes par action, `200` lignes de compétence et `30` fiches détaillées par commune, et `48` requêtes DILA par action ; tout dépassement ou indisponibilité retourne un état `partial` ou `unknown` (jamais « complet » ni exhaustif). Un point de collecte, un itinéraire ou un département persisté ne prouve pas la compétence juridique locale ; aucune permission, disponibilité de matériel ou accord n’est inféré, et les contacts complémentaires restent éditables sans envoi automatique.
- **Suivi déclaratif** : les statuts `not_started → prepared → sent → receipt_received → authorization_obtained | refused` sont des déclarations datées côté serveur ; hors règle locale vérifiée, le cadre national reste `unknown` sans bloquer la création d’action.

## Structure

```text
lib/actions/
├── contracts/       contrats spécialisés
├── geometry/        calculs et normalisation de géométrie
├── participation/   parcours de participation et groupes
├── pollution/       lecture et calibration pollution
├── quality/         qualité et contrôles associés
├── signalement/     contrats et flux de signalement
├── unified-source/  source unifiée et adaptateurs associés
├── exports/         formats d'export Actions
├── formalities/     faits, qualification, règles et workflow de formalités
├── persistence/     création, lecture, normalisation et post-traitement
└── fichiers racine  types, validation, façade store et contrats transverses
```

Les sous-dossiers portent une responsabilité métier identifiable. Un nouveau
module doit rejoindre le sous-domaine qui en possède l'invariant plutôt que
d'être placé dans un dossier générique.

`formalities/` est l'owner unique des familles de faits, règles, qualification,
workflow et validation de publication des formalités. `persistence/` porte les
implémentations de création, lecture, sélection, normalisation, notes,
participants et post-traitement de la persistance Actions. Ces modules restent
des contrats de domaine : ils ne sont pas déplacés dans l'UI et ne créent pas
un second store.

## Frontières

```text
components/actions/
→ composition React, états visuels et interactions utilisateur

lib/actions/
→ contrats, invariants, calculs, validation et accès domaine

app/api/actions/
→ transport HTTP et contrôles d'accès de la route
```

Le domaine ne doit pas importer les composants React Actions. Les contrats
partagés avec d'autres domaines restent dans leur propriétaire canonique ; un
type ne doit pas être déplacé dans `components/actions` parce qu'il est
consommé par le formulaire.

`data-contract.ts` est l'entrée publique étroite du contrat Actions. Il expose
explicitement le modèle de contrat, ses mappers, les builders de création et
`ACTION_ENTITY_TYPES`. Il ne constitue pas un barrel de tout le domaine : les
types généraux, les calculs d'impact, la géométrie, le contexte opérationnel et
les modules de pollution restent dans leurs modules propriétaires.

Les modules internes de `lib/actions/**` importent directement ces propriétaires
(`contracts/contract-model`, `contracts/contract-mappers`,
`contracts/contract-builders`, `types` ou le sous-domaine concerné). Les
consommateurs hors du domaine peuvent utiliser la surface publique explicite de
`data-contract.ts`.

`unified-source.ts` reste la façade publique de la capacité de normalisation
multi-source. Son implémentation sous `unified-source/` est interne à ce
sous-domaine et ne doit pas devenir un chemin public concurrent.

`store.ts` reste la façade publique consommée par les routes et services pour
les opérations de création et de lecture Actions. Elle réexporte les
propriétaires de `persistence/` sans dupliquer leur logique. Les consommateurs
qui ont besoin d'un contrat spécialisé de persistance importent le module
propriétaire sous `persistence/`; les contrats `data-contract.ts` et
`unified-source.ts` restent inchangés.

## Règles de placement

- Placer ici une règle ou un contrat réutilisable indépendamment du rendu.
- Garder les mutations et la persistance dans leurs modules Actions dédiés.
- Placer une nouvelle formalité dans `formalities/` et une lecture ou mutation
  de persistance dans `persistence/`, après vérification de son owner et de ses
  consommateurs.
- Préserver les contrôles d'authentification, d'autorisation et d'audit des
  flux sensibles.
- Ajouter les tests auprès du module ou du sous-domaine vérifié.
- Préférer les imports directs vers le module propriétaire ; ne pas ajouter de
  barrel uniquement pour raccourcir un chemin.

Les validations web ciblées utilisent notamment :

```text
npm run test -w apps/web -- <test-file-or-pattern>
npm run typecheck -w apps/web
npm run lint -w apps/web
```

## Découverte des transitions et points d'entrée

Chemins API relatifs à `src/app/api/actions/`. Les tests cités orientent la
validation ; leur présence ne constitue pas une preuve d'exécution.

| Besoin | Entrée et modules | Tests repères |
|---|---|---|
| Étapes du brouillon | `action-workflow.ts` (orchestration locale, non persistance métier) | `action-workflow.test.ts` |
| Publication | `[actionId]/publish/route.ts`, `publish-pre-action.ts`, `publication.ts` | `[actionId]/publish/route.test.ts` |
| Revue associative | `association-action-review.ts` ; suivre ses RPC et consommateurs | `association-action-review.test.ts` |
| Annulation | `[actionId]/cancel/route.ts`, `cancellation.ts`, `cancellation-contract.ts`, `temporal.ts` | `[actionId]/cancel/route.test.ts`, `cancellation.test.ts`, `temporal.test.ts` |

Le handler de publication résout l'accès avec `requireActionRequestAccess`,
puis `canManageAction` et les organisateurs canoniques. Le prédicat
`canPublishPreAction` n'est pas un garde d'autorisation.
`publishPreActionCanonical` est partagé avec la synchronisation externe :
suivre son callback de persistance, les refus terminaux, les formalités,
la revue associative, le versionnement de trajet et les notifications.
Une réponse HTTP 202 `pending_review` n'est pas une publication publique.

L'annulation HTTP exige `requireAdminAccess` et une confirmation explicite.
`cancelFutureAction` vérifie l'éligibilité temporelle, retourne une
annulation déjà persistée lors d'un retry ou d'une course convergente,
et notifie après une nouvelle écriture. Le handler rafraîchit ensuite
les dépendants impact/progression et écrit l'audit de modération.
Vérifier les contraintes/triggers/RPC, les autres voies et les reprises :
ces références ne prouvent pas une transaction globale des effets externes.

## Déclaration des résultats de collecte

Le contrat `collectionDeclaration` version 1 est porté par
`lib/waste/collection-declaration.ts`. Le formulaire conserve les brouillons
simple et détaillé. Seul le mode actif contribue au total hors mégots. Les
masses simples sont explicites, zéro compris. Le mode détaillé exige un reliquat
explicite, égal à zéro lorsque la ventilation est exhaustive. Les déchets
particuliers admissibles sont saisis séparément et restent hors classification
automatique. La validation serveur vérifie le total et les projections historiques.
Lors d'une édition Actions, le serveur dérive lui-même les projections historiques
à partir de cette déclaration avant validation et persistance; un client natif
n'a donc pas à dupliquer ces règles. Le PATCH accepte `expectedRevision` pour
rejeter une projection déjà dépassée, puis conserve son CAS atomique sur
`actions.updated_at` pendant l'écriture.

Les orientations des déchets et des mégots sont indépendantes. Une orientation
prévue, une réalisation déclarée et un traitement documenté sont distincts.
L'orientation ne prouve aucune incorporation de matière. Le prix des mégots
reste dans le stockage privé accessible aux responsables autorisés par
`action_collection_private_price` ; il ne fait pas partie des métadonnées
publiques. Les mesures historiques de mégots et leurs provenances restent lisibles.

## Territoire des formalités

Le pays d'une action est distinct des préférences de résidence/travail et de la langue.
Seul `preparation_data.actionCountryCode`, saisi pour le lieu de l'action, établit un pays déclaré ;
les actions historiques sans cette valeur restent inconnues jusqu'à une preuve de géocodage existante.
Les formalités conservent les identifiants français INSEE et les niveaux administratifs disponibles
avec source, type et parent. Les règles françaises/parisiennes restent limitées à une preuve serveur
d'un point métropolitain ; un pays ou territoire sans couverture qualifiée affiche
« Réglementation locale non documentée » et invite à vérifier auprès de l'autorité compétente, sans
déduire obligation, dispense ou autorisation. Le changement de pays du lieu fait partie des
dépendances de qualification et invalide les démarches précédentes comme tout autre changement de
territoire.
