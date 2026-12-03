# Décision de qualification Brigade Verte

**Statut documentaire :** CURRENT

## Fiche canonique

```capture-plan
{"businessRequirements":["qualifiedMaxAction"],"sessionProfile":"max","sessionRequirement":"authenticated max account","businessAuthorization":"active max role and action-specific qualification permission","views":[{"id":"qualification-review","kind":"max-protected","sessionProfile":"max","expectedRole":"max","expectedAccess":"authorized role","dom":{"selector":"main","text":"qualification"}}]}
```

- **Route** : `/admin/brigade-verte/[actionId]`
- **Famille documentaire** : `09-admin-superadmin`
- **Famille visuelle** : administration
- **Accès runtime** : `max-only` ; checkCreatorAccess
- **Source principale** : `apps/web/src/app/admin/brigade-verte/[actionId]/page.tsx`
- **Preuve** : lecture statique du runtime publié au SHA `d205aff9f34c99a10969ee64fff5e7fcff47e098`, 29 novembre 2026 ; rendu navigateur non exécuté.

## Utilité et accès

Examiner l'éligibilité d'une action précise et sa qualification administrative. Même garde serveur créateur que la [liste de recherche](../admin-brigade-verte/admin-brigade-verte-README.md). Une action introuvable déclenche `notFound()`.

## Points d'entrée et vues

- CTA « Examiner & Décider » de la liste de recherche, avec l'identifiant réel de l'action.
- URL dynamique directe, sans identifiant d'exemple privé dans la documentation.
- Retour « Retour à la recherche ». Une vue de détail, sans onglet URL identifié.

## Contenu et interactions

Le service Brigade Verte lit l'action, son éligibilité, la qualification actuelle et l'historique. La page montre les états de publication, de revue, de visibilité et d'accès, ainsi que les informations de qualification ou révocation disponibles.

Le formulaire `action-decision-form.tsx` propose une qualification/requalification motivée avec URL justificative, ou une révocation motivée, avec confirmation et état de soumission. Il utilise `POST /api/admin/brigade-verte` ; aucune capture ne doit déclencher une décision réelle. Les contrôles et conditions métier détaillés restent dans [le contrat administratif](../admin-brigade-verte-CURRENT.md).

## Maturité et captures

- Évaluation fonctionnelle chiffrée : non établie ; ne pas déduire une note des seules sources.
- Évaluation UI : non observée.
- Captures desktop et mobile via le runner documentaire Playwright : NOT_RUN. Voir les conventions du [registre](../../../README.md).
