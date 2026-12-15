# Portail partenaires et décideurs

```capture-plan
{"sessionProfile":"entreprise","sessionRequirement":"authenticated enterprise role","businessAuthorization":"organization/site/campaign mandate and capability checks from the enterprise contract","views":[{"id":"summary","kind":"tab","query":{},"expectedRole":"entreprise","dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"/sponsor-portal"},"text":"Bilan d'impact"}},{"id":"zones","kind":"tab","query":{"tab":"zones"},"expectedRole":"entreprise","dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=zones"},"text":"Zones observées"}},{"id":"methods","kind":"tab","query":{"tab":"methods"},"expectedRole":"entreprise","dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=methods"},"text":"Méthodes et rapports"}},{"id":"actions","kind":"tab","query":{"tab":"actions"},"expectedRole":"entreprise","businessRequirements":["authorizedOrganizationActionMandate"],"dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=actions"},"text":"Organiser"}},{"id":"opportunities","kind":"tab","query":{"tab":"opportunities"},"expectedRole":"entreprise","businessRequirements":["authorizedOrganizationOpportunityMandate"],"dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=opportunities"},"text":"Opportunités"}},{"id":"organization","kind":"tab","query":{"tab":"organization"},"expectedRole":"entreprise","businessRequirements":["authorizedOrganizationProfile"],"dom":{"selector":"nav[aria-label=\"Vues de décision\"] a[aria-current=\"page\"]","attribute":{"attribute":"href","contains":"tab=organization"},"text":"Mon organisation"}}]}
```

## Fiche canonique

- **Route** : `/sponsor-portal`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/sponsor-portal/page.tsx`
- **Type fonctionnel** : page de bloc
- **Famille / bloc fonctionnel** : Accueil & Pilotage (bloc)
- **Statut** : protégé
- **Contexte nécessaire** : Compte connecté ; les parcours entreprise et élu proposent principalement cette page par décision UX, sans que ce parcours crée une permission supplémentaire.
- **Complétion du compte** : Un profil incomplet affiche un rappel non bloquant ; l'accès reste soumis à l'AuthN/AuthZ propre au portail.
- **Objectif utilisateur principal** : Lire une synthèse consolidée de la mobilisation citoyenne, les zones observées et les repères méthodologiques autorisés.
- **Action principale attendue** : Consulter les KPI ROI, ouvrir les rapports et lire la méthodologie associée.
- **Palette attendue** : amber / brun
- **Scope** : portail protégé de lecture sur 730 jours, avec KPI d'impact, zones observées, rapports, méthodologie et complétion de compte non bloquante ; aucun scope organisationnel ou territorial personnel n'est déduit du rôle ou du CTA.
- **Terminée** : non
- **Couleurs actuellement détectées** : pilotage — canvas #f1d5b0, halo rgba(180, 83, 9, 0.24)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen : la frontière rouge doit rester nette pour éviter la confusion avec les blocs d'impact et d'alerte.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Titre de page
- cartes métriques
- CTA de navigation
- indicateurs prioritaires
- **Textes à réduire ou supprimer** :
- Rappels redondants
- badges de contexte répétés
- blocs d'aide trop verbeux
- **Bulles / cartes / contextes trop nombreux** : Le bloc mélange des cartes de lecture et des CTA, la densité doit rester maîtrisée.
- **Composants UI concernés** :
- Titre
- cards métriques
- CTA
- nav secondaire
- sidebar / ribbon
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : faible


## États à documenter

- **loading** : fond `slate`, skeletons sobres, loader discret, même largeur et mêmes espacements que les autres états.
- **empty state** : fond `slate` doux, ton encourageant, CTA utile unique.
- **access refused** : `slate` avec léger `red` / `orange`, ton neutre et professionnel, pas de dramatisation.
- **Architecture commune** : `SystemStateLayout`, `SystemStateIcon`, `SystemStateTitle`, `SystemStateDescription`, `SystemStateAction`, `SystemStateMeta`.
- **Variantes** : `variant="loading"`, `variant="empty"`, `variant="forbidden"`.
- **Règle** : aucune route de ce type ne doit avoir un état vide sans CTA utile.

## Frontière d'accès et de rendu

- La page est dynamique et protégée : elle ne doit pas être pré-rendue avec des données sponsor ou de pilotage privilégiées.
- `getSafeAuthSession()` est résolu avant toute lecture de pilotage ; un utilisateur non authentifié reçoit immédiatement l'état de connexion requis.
- `AccountCompletionGate` affiche au besoin un rappel non bloquant ; il ne remplace pas la page et n'est pas une preuve d'AuthZ.
- L'overview sponsor est chargé après le contrôle de session ; le parcours UX ne remplace pas les permissions propres aux données éventuellement ajoutées plus tard.
- Les données sponsor ne sont chargées qu'après validation de l'accès serveur ; leur indisponibilité produit un état partiel contrôlé.



## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.

## Contrat cible de la refonte

Trois vues : Synthèse, Zones et priorités, Méthodes et rapports. Corpus global strict des actions publiques terminées, fenêtre 730 jours, limite 5000 et couverture explicite. Aucun delta fixe, aucun certificat ou promesse ESG. Les estimations restent des proxies et l'export relève de /reports. Accessible depuis le bloc selon le rôle actif (entreprise, élu, IMU).

## Parcours entreprise : ressources opérationnelles

Le rôle actif `entreprise` rend visibles Organiser et Opportunités sans accorder de droit organisationnel. Mon organisation apparaît dès qu'une adhésion active ou une invitation valide est liée au compte, indépendamment du rôle actif; la même entrée est disponible depuis Mon espace (`/dashboard`). Le workspace expose l'équipe, les invitations, sites, actions rattachées, campagnes et bilan privé via les API dédiées ; chaque lecture et mutation est résolue à partir de la session et d'une adhésion côté serveur. Depuis « Mes collectes », le formulaire Actions canonique est intégré au workspace. Les vues À venir, Mes inscriptions et Historique réutilisent l'inscription Actions existante : les collectes `public` admissibles suivent le parcours public, les `invite_link` conservent le parcours d'invitation, et les `internal` sont réservées aux membres actifs du scope organisationnel autorisé. La révocation ou le détachement ferme l'accès; l'annulation d'une inscription interne se fait dans le même scope organisationnel et conserve sa trace. Le parcours Organiser et Opportunités renvoie aux owners existants des actions, rapports, cartes, annuaires, onboarding partenaire et bonnes pratiques.

L'onglet organisationnel ne charge pas l'overview global du portail. Le workspace fournit aussi la Vue d’ensemble, les opérations multisites, le calendrier et la progression de campagne, en complément des collectes et des bilans. Les données de bilan restent filtrées par organisation, établissement, campagne et période demandés; les capacités détaillées et leurs permissions sont définies dans le contrat [organisations entreprise](../../../../features/enterprise-organizations-CURRENT.md). Le bootstrap d'organisation exige une vérification humaine par un administrateur via `/admin/organizations`; le contrôle serveur confronte l'identité légale acceptée à la référence d'organisateur réelle et à un compte Clerk existant.
## Fiche publique de l’organisation

Dans « Mon organisation », les membres actifs peuvent ouvrir la fiche
canonique de l’annuaire. Les responsables et gestionnaires peuvent modifier
les champs publics autorisés et publier ou révoquer chaque bilan admissible.
Le lien de gestion depuis l’annuaire vérifie l’adhésion côté serveur.
Les rapports PDF privés restent dans leur périmètre.
