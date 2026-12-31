# Annuaire des acteurs

## Fiche canonique

- **Route** : `/sections/annuaire`
- **État documentaire** : `CURRENT`
- **Accès** : consultation publique ; le référencement d'une structure ouvre un parcours authentifié séparé.
- **Objectif actuel** : permettre de comprendre l'annuaire, rechercher des ressources et fiches partenaires acceptées, consulter une fiche et rejoindre le parcours de référencement.
- **Action principale** : `Référencer ma structure` vers [`/partners/onboarding`](../partners-onboarding/partners-onboarding-README.md).
- **Palette** : fond blanc opaque en thème clair (`annuaire-white-canvas`), onglets et cartes roses (`pink`), accents violets et dorés ; fond sombre opaque préservé en thème sombre.

```capture-plan
{
  "sessionProfile": "anonymous",
  "sessionRequirement": "anonymous-required",
  "views": [
    { "id": "default", "kind": "tab", "query": {}, "dom": { "selector": "#annuaire-tab-organization[aria-selected=\"true\"]", "text": "Services publics" } },
    { "id": "directory", "kind": "tab", "query": { "tab": "directory" }, "dom": { "selector": "#annuaire-tab-directory[aria-selected=\"true\"]", "text": "Annuaire" } },
    { "id": "map", "kind": "tab", "query": { "tab": "map" }, "dom": { "selector": "#annuaire-tab-map[aria-selected=\"true\"]", "text": "Carte & réseau" } }
  ]
}
```

Cette fiche est l'index contractuel de la page. Elle ne duplique pas les détails de comportement :

- [Présentation détaillée et fonctionnement actuel](./annuaire-presentation-detaillee.md)
- [Contrat du réseau 3D des cleanwalks à Paris](../../../../features/paris-cleanwalk-network-3d.md)
- [Contrat CURRENT de l'organisation des services publics](../../../../features/organisation-services-publics-proprete.md)
- [Ambition territoriale de Paris](../../../../product/ambition-territoriale-paris.md) (orientation `PLAN` des visualiseurs territoriaux)
- [Objectifs hors périmètre](./annuaire-objectifs-non-pertinents.md)

## Sources runtime

- `apps/web/src/lib/sections-registry/config.ts`
- `apps/web/src/app/(app)/sections/[sectionId]/page.tsx`
- **Sources runtime** : `annuaire-section.tsx`, `annuaire-view-tabs.tsx`, `annuaire-catalog.model.ts`, `annuaire-directory-catalog.tsx`, `annuaire-exploration-view.tsx`, `annuaire-map-canvas.tsx`, `annuaire-map-3d-canvas.tsx`, `annuaire-geo-network.model.ts`, `public-cleanliness-organization.tsx`, `public-entity-details.tsx`, `public-directory-details.tsx`, `use-annuaire-logic.ts`.
- `apps/web/src/lib/geo/paris-arrondissements-boundaries.ts` (contours officiels des 20 arrondissements Paris Data, ODbL)
- `apps/web/src/lib/partners/annuaire-types.ts`
- `apps/web/src/lib/partners/public-entity-projection.ts`
- `apps/web/src/lib/partners/paris-cleanwalk-network.ts`
- `apps/web/src/lib/partners/published-annuaire-entries-store.ts`

## Navigation et activité observée

Trois vues : Services publics (`organization`, défaut), Annuaire (`directory`),
Carte & réseau (`map`). Le paramètre `tab` partage la vue et les changements
locaux alimentent l'historique navigateur. Les anciennes ancres réseau restent
accessibles. `/sections/actors` redirige en 308 vers `/sections/annuaire?tab=map`.
La consultation reste publique ; le référencement partenaire conserve son parcours.

Carte & réseau monte également `ActorsSection`, avec deux fenêtres d'observation
distinctes sur les actions approuvées : jusqu'à 200 actions dans la liste sur les
12 derniers mois et jusqu'à 220 points cartographiques sur 365 jours. Les actions
ne comptent comme réalisées que lorsque leur phase canonique est `post_action_complete` ;
les pré-actions futures, y compris celles prévues plus tard le jour courant, les actions
passées non finalisées, les signalements et les lieux propres sont exclus de ces deux
agrégats. Ce filtre propre à l'Annuaire ne change pas les futures pré-actions éligibles
affichées par la carte publique générale. Les agrégats sont non exhaustifs;
les limites atteintes, les sources partielles et les erreurs avec cache sont signalées.
Une panne sans données affiche l'indisponibilité, jamais un état vide. Une attribution
`actor_name` n'est jamais rapprochée par nom d'une fiche Annuaire, et ne démontre
ni un statut de partenaire ni des permissions. La lecture initiale SSR spécifique
à l'ancienne page Actors est supprimée ; aucun chargement d'activité pour les
onglets inactifs. La qualité affichée reprend exclusivement le score canonique de
l'API ; si ce score manque, elle reste indiquée comme indisponible.

La liste demande explicitement au plus 200 actions et la carte au plus 220 points.
Le chemin RPC de repli vérifie aussi le contrat public des actions terminées avant
de produire les hotspots. Les fenêtres de 12 mois (fiches) et 365 jours (carte)
restent distinctes. Les états de chargement, erreur initiale, cache périmé, source
partielle, troncature et échantillon incomplet sans résultat exploitable sont
présentés séparément ; l'absence réelle n'est affirmée que pour une réponse complète.

## Contrat résumé

L'annuaire assemble deux provenances qui restent distinctes : `editorial_seed` pour
les ressources éditoriales versionnées dans le dépôt et `published_partner` pour les
fiches issues du parcours partenaire. Une ressource éditoriale n'est ni une fiche
partenaire confirmée ni une preuve d'activité, d'impact ou de collaboration.

La lecture publique ne reçoit que les fiches partenaires dont le statut de publication
est `accepted`. Les données administratives, notamment le contact de la demande,
restent privées ; seul un site web HTTP(S) explicitement autorisé par la structure
peut apparaître dans une fiche publique. Une fiche sans URL autorisée conserve l'état
« Contact indisponible ». Une indisponibilité de la source publique est signalée comme
une erreur, et non comme un annuaire vide. Pendant cette indisponibilité, les ressources
`editorial_seed` restent accessibles mais l'interface indique que les fiches partenaires,
le compteur et les résultats visibles peuvent être partiels, avec une action de réessai.

Le workspace entreprise réutilise `useAnnuaireLogic` et `AnnuaireDirectoryCatalog`
dans son onglet Opportunités : il ne crée pas de catalogue partenaire distinct. Les
collectes ouvertes de cet onglet proviennent séparément de `GET /api/actions?view=future`
et conservent le lien canonique vers l'inscription publique. Aucun lien d'annuaire ou
ressemblance de nom n'associe automatiquement une entreprise à un partenaire.
Si des fiches précédemment chargées sont conservées par SWR après un échec, elles sont
signalées comme potentiellement périmées et ne sont pas présentées comme fraîches.

La recherche publique est insensible à la casse et aux accents. Elle accepte plusieurs
termes, les espaces multiples, la ponctuation et les tirets ; les termes sont combinés
par un ET, chaque terme pouvant correspondre à un champ public différent, sans exposer
les contacts administratifs ni les identifiants internes. La recherche, les filtres, la liste paginée, la carte et le graphe consomment le même
état d'exploration. Les limites géographiques et la provenance sont affichées sans
transformer une couverture nationale ou une position dérivée en adresse réelle.

Le filtre structuré des domaines d'engagement propose `Environnement`, `Social`,
`Humanitaire` et `Domaine non renseigné`. Il ne consomme que les types accompagnés de
`engagementTypesSource` (`editorial_seed` ou `partner_declaration`) ; les anciens types
synthétiques des fiches partenaires sont conservés pour l'affichage mais restent non
classés. Les domaines sont éditoriaux ou auto-déclarés, jamais une certification. Les
options `Propreté`, `Climat` et `Sensibilisation` du menu Mot-clé restent des recherches par mots-clés.

Une fiche partenaire sépare les données déclarées et administratives des preuves
d'activité. `availability`, les contributions et le périmètre décrivent ce que la
structure déclare ; `lastUpdatedAt` indique une mise à jour administrative. Les
actions passées, dates de dernière action et impacts mesurés ne sont affichés que
lorsqu'une donnée traçable porte sa provenance ; sinon l'interface affiche une
valeur non renseignée. Une relation avec les actions canoniques exige l'identifiant
persisté et vérifié `organizerDirectoryId`, jamais une ressemblance de nom.

Une fiche partenaire publiée peut aussi présenter un résumé et une liste
paginée de ses contributions d'actions publiques vérifiées. Seules les actions
publiées, visibles, approuvées, terminées, non annulées et de provenance réelle
sont admissibles, avec un lien canonique d'organisateur ou de coorganisation.
Un owner ou manager doit activer le consentement, désactivé par défaut; sa
révocation bloque les nouvelles lectures. La projection déduplique les actions,
conserve la distinction entre zéro et inconnu, expose la couverture des mesures
et n'inclut ni donnée personnelle ni note libre. Les fiches éditoriales ne
participent pas à cette projection.

L'Annuaire ne consomme pas `community_events` ni `event_rsvps` et ne transforme pas
un événement historique en acteur, partenaire ou preuve d'activité. La disparition
de la page Communauté ne modifie donc ni la provenance `editorial_seed` /
`published_partner`, ni la publication administrative des fiches.

Les ressources éditoriales CKFD, MéGO!, Carton Plein Cyclo et Les Runners Laveurs sont accessibles avec les mêmes identifiants que le réseau 3D. Les fiches éditoriales dont l’identifiant correspond explicitement à un acteur réutilisent ses limites et sources repliables ; aucune correspondance par nom ni extension aux fiches partenaires publiées sans preuve. Le parcours institutionnel mégots indique les modalités à confirmer pour le dépôt commun, le transport mutualisé et les petits volumes. Aucun droit de dépôt ou traitement n’est acquis.

Les entrées plogging éditoriales complètent ce même catalogue : Les Runners
Laveurs (entrée existante), Nice Plogging (collectif local annonçant des
sorties), Trail Runner Foundation (association trail, activité récente
documentée), ASPTT (réseau omnisports avec activité documentée par certains
clubs), ainsi que Ploggathon et Run Eco Team (initiatives historiques dont
l'activité actuelle n'est pas attestée ici). Les identités et niveaux d'activité
sont explicitement nuancés dans les cartes. Une entrée éditoriale ne confirme ni
un partenariat CleanMyMap ni une disponibilité locale actuelle.

## Preuves et limites documentaires

La présente fiche décrit le contrat du code versionné. Les tests locaux et les
validations de checkout ne constituent pas une preuve de déploiement ou de production.
Les propositions, objectifs exclus et évolutions éventuelles sont séparés des
fonctionnalités `CURRENT` dans les fiches liées.

## Organisations administrées

Une fiche partenaire publiée peut être revendiquée pour demander la
vérification d’un mandat. La gestion apparaît uniquement aux responsables
autorisés. Les sections Actions, Bilans d’impact et Engagements utilisent les
projections publiques canoniques lorsqu’elles disposent de données. Les
contributions publiques associées exigent leur consentement explicite. Le lien
direct `?tab=directory&entryId=…` ouvre la fiche correspondante.
Le contrat de persistance et de publication figure dans
[enterprise-organizations-CURRENT](../../../../features/enterprise-organizations-CURRENT.md).
