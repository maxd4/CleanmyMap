# Réglages

## Fiche canonique

- **Route** : `/reglages`
- **Fichier(s) source(s)** :
- `apps/web/src/app/reglages/page.tsx`
- `apps/web/src/components/account/account-settings-editor.tsx`
- `apps/web/src/components/account/community-subscriptions-setting.tsx`
- `apps/web/src/app/api/account/identity/route.ts`
- `apps/web/src/app/api/account/locations/route.ts`
- `apps/web/src/app/api/community/subscriptions/route.ts`
- `apps/web/src/app/api/community/subscriptions/[subscriptionId]/route.ts`
- **Type fonctionnel** : outil
- **Famille documentaire** : Accueil & Pilotage (accès personnel)
- **Famille runtime** : Système & Utilitaires
- **Statut** : standalone
- **Contexte nécessaire** : Compte connecté ; redirection vers `/sign-in` si la session est absente.
- **Objectif utilisateur principal** : Modifier les informations du compte, l'identité publique, les localisations et les préférences depuis cette surface canonique.
- **Action principale attendue** : Enregistrer une rubrique ciblée et obtenir un état confirmé, en attente de synchronisation ou en erreur récupérable.
- **Palette attendue** : sky / slate
- **Scope** : surface protégée en six rubriques : informations personnelles Clerk, identité publique et handle Supabase, localisations indépendantes `residence`/`work` dans `territoryPreferences`, préférences de navigateur et de compte, accessibilité et inclusion, puis sécurité et données. La rubrique accessibilité et inclusion ne collecte actuellement rien : elle signale explicitement que les déclarations sont indisponibles pendant l'examen juridique et de confidentialité, et donne accès à `/profil/impact` et `/profil/engagement`. Les mutations existantes sont ciblées : identité via `/api/account/identity`, localisations via `/api/account/locations`, handle via `/api/users/profile/handle`, mode d'affichage via `/api/users/profile/display-name-mode`, consentement classement via `/api/users/profile/leaderboard-opt-in`, activité via `/api/account/activity-status`, notifications via `/api/notifications/preferences` et abonnements communautaires explicites via `/api/community/subscriptions` et `/api/community/subscriptions/[subscriptionId]`. Les abonnements sont privés, propriétaires, uniques par cible, réversibles et ne sont créés ni par la consultation, ni par le changement temporaire de territoire, ni par le profil. Une projection Clerk réussie sans confirmation Supabase renvoie un état récupérable `clerk_updated_supabase_sync_pending` et n'est jamais présentée comme un succès complet. L'espace Compte mobile consomme une projection Bearer bornée et réutilise les mutations canoniques ; il ne crée pas une seconde logique d'écriture.
- **Terminée** : oui pour le périmètre actuellement livré
- **Couleurs actuellement détectées** : sky / slate — fond clair sky et cartes de réglages neutres ; `AccountSettingsSection` et la variante light de `SitePreferencesControls` suivent cette palette.
- **Exception de couleur documentée** : la variante compacte de `AccountSettingsSection`, réutilisée dans les cartes dashboard/profil, conserve une ambiance ambre pour rester cohérente avec ces surfaces parentes ; elle n'est pas rendue sur `/reglages`.
- **Exception sémantique documentée** : la suppression de compte conserve rose/rouge pour signaler une action destructive ; cette couleur ne constitue pas une seconde palette de page.
- **Incohérences de couleurs** : Aucune incohérence sur la surface `/reglages`.
- **Risque de conflit avec les couleurs existantes** : moyen : garder une mood layer autonome et éviter tout retour aux couleurs de bloc principales.
- **Niveau de surcharge textuelle** : moyen
- **Textes à conserver** :
- Contrôles
- résultats
- messages système
- CTA utilitaires
- **Textes à réduire ou supprimer** :
- Explications longues
- duplication d'état
- cartes de contexte inutiles
- **Bulles / cartes / contextes trop nombreux** : Les outils peuvent accumuler des états et des micro-interfaces.
- **Composants UI concernés** :
- Outils
- tableaux de bord
- panneaux système
- prévisualisations
- contrôles
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : critique

## Contrats d'interface et de données

- Le prénom et le nom sont modifiables ensemble ; l'email, la photo et les méthodes de connexion restent gérés par les contrôles natifs Clerk effectivement disponibles.
- L'aperçu public montre le nom complet et le handle réellement utilisés. Le choix pseudonyme ne rend pas les contributions anonymes par défaut.
- Résidence et travail sont enregistrés et supprimés séparément. Une valeur absente est une absence explicite, pas une redirection vers l'onboarding complet.
- Le rôle attribué et les capacités restent pilotés par Clerk ; les réglages personnels ne modifient jamais `GRANTED_ROLE`.
- `/profil` reste une surface de consultation, de progression et d'activité. Il propose un accès à `/reglages`, mais ne remplace pas la surface de modification.

## Accessibilité du parcours

- La route n'est pas ajoutée au ruban principal.
- Le menu `Mon compte` du ruban, le contrôle du profil détaillé actif et l'onglet Compte de Mon espace donnent accès à `/reglages`; cette route n'est pas ajoutée au ruban principal. Langue, thème et mode d'affichage restent séparés dans le menu Préférences du ruban.
- La localisation des réglages réutilise directement le modèle canonique `territoryPreferences` sans rediriger l'utilisateur vers `/onboarding`.
- Les libellés visibles et les textes d'assistance des contrôles sont disponibles en français et en anglais ; leurs aria-labels suivent la langue active.
- Les notifications et le consentement au classement sont présentés comme des préférences de compte ; leur écriture reste portée par leurs routes serveur canoniques.
- Les préférences du navigateur exposent `exhaustif`, `minimaliste` et `sobre` comme choix de présentation globaux, indépendants du thème. La sélection conserve les mêmes pages, contenus et permissions; les libellés et aides FR/EN viennent de `preferences.ts`.
- Les abonnements communautaires sont présentés avec des actions explicites `Suivre`, `Ne plus suivre`, `Désactiver` et `Réactiver`, avec choix de cadence ; aucun contrôle n'est précoché et la consultation seule ne mute jamais l'état.
- La rubrique Sécurité et données expose un bouton sans mutation, un dialogue informatif, puis une confirmation distincte avec phrase exacte, challenge serveur de dix minutes lié à l'identité/session/opération et réauthentification Clerk récente. L'envoi Web/Mobile crée ou réutilise une demande durable et son annulation est possible tant qu'elle est encore `requested`; une notification envoyée ne signifie pas un effacement. Aucun handler destructif n'est exécuté et `/contact` reste le recours sans session.
- La rubrique `Accessibilité et inclusion` ne contient aucun formulaire ni contrôle de collecte tant que la gouvernance juridique, l'analyse du risque/AIPD et les garanties de conservation, mineurs, accès et statistiques ne sont pas validées. Les liens personnels vers l'impact et l'engagement restent accessibles sans déclaration.
- Les états `Enregistrement`, `Enregistré`, `Synchronisation en attente` et `Erreur` sont annoncés avec des régions accessibles ; les boutons sont désactivés pendant leur propre mutation.




## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche documente une vraie page protégée, pas un alias technique.
- La redirection vers `/sign-in` ne s'applique qu'aux visiteurs non authentifiés.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
