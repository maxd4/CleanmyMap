# Relations institutionnelles

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/admin/relations-institutionnelles`
- **Famille documentaire** : `09-admin-superadmin`
- **Famille visuelle** : administration
- **Accès runtime** : `admin-like` ; capacité canAccessAdminPage
- **Source principale** : `apps/web/src/app/admin/relations-institutionnelles/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Suivi privé des relations institutionnelles et revue de leurs faits et preuves. La page dynamique exige `requireAdminAccess()` ; un refus redirige vers l'accueil. Métadonnées noindex/nofollow.

## Points d'entrée et vues

- Accès direct et CTA « Relations institutionnelles » dans `/admin?tab=tools` pour les rôles actifs `admin` et `max`.
- Une vue tabulaire, avec détail dépliable de l'identité publique ; pas d'onglet URL identifié.
- CTA « Mandats des organisations » vers [la revue des mandats](../admin-organizations/admin-organizations-README.md).

## Contenu et interactions

Le composant `institutional-relations-admin-client.tsx` lit `GET /api/admin/partners/institutional-relations` sans cache. Le tableau distingue interlocuteur, identité publique projetée, indicateurs de relation et faits documentés. Un prospect privé n'est pas assimilé à une entité publique. Les indicateurs distinguent contact direct, soutien explicite et contribution effective ; une lecture incomplète reste indéterminée.

Un fait en attente peut être vérifié ou retiré, un fait vérifié peut être retiré. Un motif non vide est demandé avant le PATCH, puis la liste est relue. Les états chargement, erreur, liste vide, mutation en cours et historique tronqué sont visibles. Aucune absence de relation n'est déduite d'une projection tronquée. La capture de cette surface nécessite des contacts synthétiques autorisés.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
