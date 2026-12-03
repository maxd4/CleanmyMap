# Assistance de rattachement SPOGOMI

## Fiche canonique

- **Route canonique** : `/spogomi/assistance`
- **Source** : `apps/web/src/app/(app)/spogomi/assistance/page.tsx`
- **Type fonctionnel** : parcours privé d'assistance sur invitation
- **Famille / bloc fonctionnel** : Agir
- **Statut** : CURRENT — rattachement d'une identité à une participation sur invitation
- **Accès / SEO** : parcours hybride ; l'explication générale est consultable sans compte, tandis que l'envoi exige une session ; `NOINDEX`, `INTERNAL_ONLY`, `NONE` ; la présence d'un `eventId` ou d'un token dans l'URL ne constitue pas une autorisation
- **Points d'entrée** : lien privé contextualisé émis par l’organisation avec `eventId` et `token` ; l’URL générale n’est pas un point d’envoi et propose le lien `/spogomi#spogomi-assistance` pour apprendre à obtenir une invitation. Aucun lien public ne révèle une compétition.
- **Vue et paramètres** : la page lit `eventId` et `token` dans la query string ; si l’un manque, elle affiche l’explication générale. Avec les deux, elle vérifie la session, puis demande une connexion/création de compte avec retour vers ce même lien si nécessaire.
- **Parcours** : la page ne monte le formulaire que si `eventId` et `token` sont tous deux présents ; une URL générale affiche l'explication et renvoie vers le hub. Avec une invitation complète, le composant réutilise les contrôles de session, de token et d'autorisation du contrat SPOGOMI côté serveur
- **Interactions et états** : session en cours de vérification ; formulaire connecté avec contexte facultatif (1200 caractères), bouton de transmission et état occupé ; succès confirme la transmission à l’organisateur ; erreur API ou réseau est montrée sans perdre la demande de contrôle.
- **Données** : identifiant d'événement et token d'invitation fournis par le parcours d'invitation ; aucune liste publique de participants n'est exposée
- **Limites** : la route ne crée pas de nouvelle identité, ne contourne pas l'AuthN/AuthZ et ne transforme pas un paramètre d'URL en preuve d'accès ; les demandes et leur état restent gouvernés par les routes API dédiées

Le contrat métier est [`documentation/features/spogomi.md`](../../../../features/spogomi.md).
