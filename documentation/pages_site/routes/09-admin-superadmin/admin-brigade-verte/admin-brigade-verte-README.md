# Administration Brigade Verte

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/admin/brigade-verte`
- **Famille documentaire** : `09-admin-superadmin`
- **Famille visuelle** : administration
- **Accès runtime** : `max-only` ; checkCreatorAccess
- **Source principale** : `apps/web/src/app/admin/brigade-verte/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Rechercher les actions éligibles à la qualification administrative « Quartier Propre » Brigade Verte Paris. Le garde serveur `checkCreatorAccess()` exige le rôle actif max ; le helper redirige vers la connexion ou l'accueil en cas de refus.

## Points d'entrée et vues

- CTA « Brigade Verte » dans Administration avancée (`/admin?tab=advanced`), visible uniquement avec le rôle actif `max` ; URL directe protégée par `checkCreatorAccess()`.
- Retour depuis [le détail de qualification](../admin-brigade-verte-action/admin-brigade-verte-action-README.md).
- Vue de recherche unique, paramètres GET `query`, `date` et `page`. Pagination de dix résultats, critères conservés dans les liens précédent/suivant.

## Contenu et interactions

Le service `searchEligibleActions` alimente le nombre de résultats, les lieux, dates et identifiants d'actions. Le bouton « Examiner & Décider » ouvre le détail par identifiant. Les états erreur et absence de résultat sont distincts. Cette liste ne qualifie aucune action automatiquement.

Le contrat de qualification, de sécurité et de persistance reste dans [Administration Brigade Verte Paris](../admin-brigade-verte-CURRENT.md). Ne capturer que des actions et identifiants de test.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
