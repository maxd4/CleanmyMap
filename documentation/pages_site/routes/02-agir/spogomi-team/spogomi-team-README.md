# Saisie équipe SPOGOMI

```capture-plan
{"businessRequirements":["validPartnerTeamSession"],"sessionProfile":"partner-session","sessionRequirement":"revocable event/team invitation session","businessAuthorization":"valid partner session scoped to the selected event and team","views":[{"id":"partner-team-entry","kind":"partner-session","sessionProfile":"partner-session","expectedRole":"partner-session","expectedAccess":"authorized role","dom":{"selector":"main","text":"équipe"}}]}
```

## Fiche canonique

- **Route** : `/spogomi/[eventSlug]/equipe`
- **Source** : `apps/web/src/app/(app)/spogomi/[eventSlug]/equipe/page.tsx`
- **Type fonctionnel** : formulaire privé partenaire par équipe
- **Famille / bloc fonctionnel** : Agir
- **Statut** : CURRENT — lot 4
- **Objectif et public** : permettre à une équipe invitée de saisir et corriger ses mesures pour son organisateur, sans ouvrir les données des autres équipes.
- **Accès / SEO** : session établie par lien d'invitation opaque ; `NOINDEX`, sans accès inter-équipe et sans compte CleanMyMap obligatoire
- **Données** : quantité par unité réglementaire, grammes, comptage direct optionnel, méthode, provenance et commentaire d'arbitrage
- **Workflow** : brouillon, soumission, correction versionnée ; la certification reste réservée à la revue organisateur/arbitre
- **Confidentialité** : le token brut n'est pas stocké ; la session HttpOnly est limitée à l'événement et à l'équipe ; révocation et rate limiting sont actifs
- **Accès invalide** : un lien privé absent, révoqué ou incohérent conserve une réponse 404 et l'état visuel « Cette page n'est pas accessible », sans transmettre de roster ou de données d'équipe ; un lien sans session d'invitation revient vers la fiche publique.
- **Limites** : aucun classement officiel sans règlement complet ; aucune conversion masse → mégots ; aucune écriture dans `public.forms`, la gamification ou le bilan collectif

Le contrat métier est [`documentation/features/spogomi.md`](../../../../features/spogomi.md).
