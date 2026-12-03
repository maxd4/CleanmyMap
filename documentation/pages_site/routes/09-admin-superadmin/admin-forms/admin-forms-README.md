# Administration des formulaires

## Fiche canonique

- **Route** : `/admin/forms`
- **Fichier(s) source(s)** :
- `apps/web/src/app/(app)/admin/forms/page.tsx`
- `apps/web/src/components/admin/enhanced-admin.tsx`
- **Type fonctionnel** : administration
- **Famille / bloc fonctionnel** : Admin & Super-admin (hors bloc)
- **Statut** : technique
- **Contexte nécessaire** : Compte autorisé par le garde serveur canonique `checkAdminAccess()` (`requireAdminAccess()`), qui exige la capacité `canAccessAdminPage` ; accès réservé aux comptes `admin` et `max`.
- **Objectif utilisateur principal** : Consulter et ajuster les feature flags locaux réellement consommés par les parcours CURRENT.
- **Action principale attendue** : Activer ou désactiver un flag local consommé par un parcours CURRENT.
- **Palette attendue** : amber / brun sombre
- **Scope** : panneau technique de pilotage des feature flags CURRENT ; aucun système A/B de formulaire n'est exposé ici.
- **Terminée** : non
- **Couleurs actuellement détectées** : admin — canvas #15111d, halo rgba(245, 158, 11, 0.20)
- **Incohérences de couleurs** : Aucune incohérence de couleur détectée avec la règle actuelle.
- **Risque de conflit avec les couleurs existantes** : moyen à élevé : la palette doit rester technique et ne pas ressembler au pilotage.
- **Niveau de surcharge textuelle** : fort
- **Textes à conserver** :
- Accès de rôle
- tableaux
- actions critiques
- indicateurs de supervision
- **Textes à réduire ou supprimer** :
- Bannières techniques
- rappels de contexte
- textes non essentiels
- **Bulles / cartes / contextes trop nombreux** : Les vues d'administration concentrent des panneaux, tables et actions à forte densité.
- **Composants UI concernés** :
- Dashboards admin
- tables
- actions de gestion
- tabs
- panneaux de contrôle
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## Point d'accès

Les profils actifs `admin` et `max` atteignent Feature flags depuis
`/admin?tab=tools`. Le garde serveur `checkAdminAccess()` reste obligatoire
sur l'URL directe.




## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Le rendu appelle `checkAdminAccess()` avant d'afficher les contrôles de feature flags ; les flags et leurs consommateurs restent définis dans leurs owners existants.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
