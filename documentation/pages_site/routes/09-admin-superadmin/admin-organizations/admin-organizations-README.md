# Mandats des organisations

**Statut documentaire :** CURRENT

## Fiche canonique

- **Route** : `/admin/organizations`
- **Famille documentaire** : `09-admin-superadmin`
- **Famille visuelle** : administration
- **Accès runtime** : `admin-like` ; capacité canAccessAdminPage
- **Source principale** : `apps/web/src/app/admin/organizations/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Revue des demandes d'organisations entreprise ou commerce acceptées mais non encore activées. La page renouvelle le contrôle serveur `requireAdminAccess()` à chaque requête ; un refus redirige vers l'accueil. Cette capacité ne se déduit pas de la seule appartenance à une organisation. Métadonnées noindex/nofollow.

## Points d'entrée et vues

- CTA « Mandats des organisations » dans [Relations institutionnelles](../admin-relations-institutionnelles/admin-relations-institutionnelles-README.md).
- URL directe réservée aux comptes habilités ; autres points d'entrée non vérifiés.
- Une vue de revue de mandat, sans onglet ni paramètre URL identifié.

## Contenu et interactions

Le panneau `organization-bootstrap-review-panel.tsx` charge `GET /api/admin/organizations/bootstrap` sans cache. Sélection d'une demande, identité légale déclarée, type et disponibilité du compte déposant, référence d'organisateur et confirmation explicite de la revue. Le CTA « Vérifier et activer » envoie une demande POST ; une réussite retire l'entrée de la liste et réinitialise le formulaire. La limite de 100 demandes est signalée lorsque la lecture est partielle.

États : chargement, file vide, compte indisponible, erreur de lecture, refus d'activation, mutation en cours et confirmation. Le contrôle serveur reste indispensable, indépendamment du bouton désactivé. Aucune gestion générale du roster ni réactivation d'organisation suspendue n'est décrite par cette page.

Contrat métier : [Organisations entreprise](../../../../features/enterprise-organizations-CURRENT.md). Capturer uniquement avec un compte et des demandes de test, sans adresse électronique réelle.

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
