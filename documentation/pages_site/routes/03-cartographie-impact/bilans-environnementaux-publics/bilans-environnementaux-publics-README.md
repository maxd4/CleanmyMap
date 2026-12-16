# Bilans environnementaux publics

- **Route** : `/bilans-environnementaux-publics`
- **Accès runtime** : `public-visible` (consultation publique sans compte ; action « Rejoindre cet engagement » réservée à un compte authentifié)
- **Famille documentaire** : Cartographie & Impact (`03-cartographie-impact`)
- **Palette / résolution runtime** : `secours` (fallback explicite de `resolvePageFamily`, accepté par le contrôle documentaire)
- **Source** : `apps/web/src/app/bilans-environnementaux-publics/page.tsx`
- **Composant principal** : `PublicEnvironmentalReports` (`apps/web/src/components/pilotage/organization-environmental-reports.tsx`)

## Périmètre et entrées

La page rend `<PublicEnvironmentalReports entryId={entryId} />` avec le paramètre
de requête optionnel `entryId` (`?entryId=...`), notamment depuis les liens de
l’annuaire des acteurs (`annuaire-compact-results.tsx`) ou par accès direct.

Les données sont chargées côté client sans cache (`cache: "no-store"`) via
`GET /api/organizations/environmental-reports/public` (route serveur
`force-dynamic` avec en-tête `Cache-Control: no-store` pour refléter
immédiatement toute révocation de publication) :

- avec `entryId` : filtrage sur les bilans et objectifs publics rattachés à
  l’entrée (`public_environmental_reports_by_entry` et
  `read_public_environmental_goals`), avec validation serveur de longueur
  (`1` à `255` caractères) et exclusion de la combinaison simultanée avec
  `organizationId` (`400 Référence invalide.`) ;
- sans `entryId` : liste globale des bilans et objectifs publics disponibles
  (`list_public_organization_environmental_reports` et
  `read_public_environmental_goals`).

## Contenu affiché

### Objectifs publics

Pour chaque objectif public retourné (`goals`), la page affiche le composant
`EnvironmentalGoalRecognition`, le titre et la version (`v{version}`), l’état
d’avancement et le reste à accomplir pour les métriques `kg` et `mégots`, ainsi
que la mention « Équivalence environnementale conditionnelle. ».

### Bilans publics et données agrégées

Pour chaque bilan public retourné (`reports`), `EnvironmentalReportSummary`
distingue selon `aggregate.source` :

- **`organization_impact` (« Bilan d’impact agrégé »)** : nombre d’actions
  terminées, masse déclarée (kg), mégots, participations cumulées et durées des
  actions (min), avec indication de couverture `known/total` ;
- **`cleanmymap_2027` (« Scénario hypothétique 2027 ») et
  `authorized_declarations` (« Déclarations autorisées, agrégées »)** :
  empreinte IA initiale (`kgCO₂e`), sensibilité carbone éventuelle, objectifs
  théoriques (`kg`, `mégots`, `h`, `EUR`), anciens liens directs hors
  affectations et couverture historique le cas échéant, ainsi que l’éventuelle
  projection conditionnelle du solveur V2. Les bénéfices vérifiés et versements
  confirmés affichent explicitement `NA`.

### Engagements

Lorsque `row.open` est vrai sur un bilan affiché, le bouton « Rejoindre cet
engagement » envoie `POST /api/organizations/environmental-reports`
(`{ operation: "engagement", reportId, active: true }`). En cas de succès, la
vue se rafraîchit et indique à l’utilisateur qu’il peut quitter cet engagement
depuis son espace personnel ; sans session valide ou si l’engagement est
indisponible, le message « Connexion requise ou engagement indisponible. » est
affiché.

## États et limites

- **États vides et d’erreur** : affiche « Aucun bilan public disponible. »
  lorsqu’aucun bilan n’est retourné sans erreur, et « Service indisponible. » en
  cas d’échec réseau ou HTTP.
- **Lecture seule sur les bilans** : la création, l’édition, l’ouverture des
  contributions, la gestion des autorisations et la publication/révocation des
  bilans restent exclusivement portées par l’interface organisationnelle
  protégée (`OrganizationEnvironmentalReports`), jamais par cette route
  publique.
- **Portée des chiffres** : les données publiées sont agrégées ou
  déclaratives ; les scénarios 2027 et projections du solveur V2 demeurent
  hypothétiques ou conditionnels.
