# Connexion

## Fiche canonique

- **Route** : `/sign-in`
- **Fichier(s) source(s)** :
- `apps/web/src/app/sign-in/[[...sign-in]]/page.tsx`
- `apps/web/src/components/auth/auth-page-shell.tsx`
- **Type fonctionnel** : authentification
- **Famille / bloc fonctionnel** : Auth & Onboarding (hors bloc)
- **Statut** : auth
- **Contrat SEO** : `ACCESS=PUBLIC`, `SEARCH=NOINDEX`, `DISCOVERY=INTERNAL_ONLY`, `CANONICAL=NONE`. La page est accessible anonymement uniquement comme entrée d'authentification.
- **Contexte nécessaire** : Page d'entrée d'authentification ou de configuration initiale
- **Objectif utilisateur principal** : Authentifier un compte existant et retrouver son espace d'action.
- **Action principale attendue** : Se connecter via Clerk ou basculer vers `/sign-up` pour créer un compte.
- **Retour contextuel** : `redirect_url` est accepté uniquement lorsqu'il est
  interne et sûr ; il conserve le pathname, les paramètres et le hash de la
  page d'origine après connexion, y compris après OAuth. Sans destination
  valide, Clerk utilise l'accueil. Le lien vers l'inscription conserve le même
  contexte.
- **Palette attendue** : canvas doré clair (`bg-amber-50/50`), panneau
  éditorial brun-or compact (35–40 % desktop) et panneau formulaire blanc
  dominant (60–65 % desktop) avec CTA doré (`#9a5d00`). Les champs, le focus,
  les liens et l'état de chargement partagent cette palette.
- **Scope** : shell Auth & Onboarding partagé, surface Clerk de connexion, retour vers l'accueil, bascule unique vers l'inscription et liens discrets CGU/confidentialité.
- **Terminée** : oui pour le parcours actuellement livré
- **Couleurs actuellement détectées** : canvas doré clair, panneau éditorial
  brun-or, surface Clerk blanche unifiée et CTA principal doré
- **Incohérences de couleurs** : aucune ; le shell reste autonome et la
  surface Clerk conserve ses composants natifs, sa validation et ses erreurs.
- **Risque de conflit avec les couleurs existantes** : moyen : éviter une dérive vers une esthétique admin ou cartographique.
- **Niveau de surcharge textuelle** : faible
- **Textes à conserver** :
- Formulaire
- CTA principal
- validation
- liens de bascule auth et liens discrets CGU/confidentialité
- **Textes à réduire ou supprimer** :
- Marketing de contexte (cartes bénéfices supprimées)
- explications répétées
- bandeaux auxiliaires
- **Bulles / cartes / contextes trop nombreux** : le panneau gauche est limité au logo, un titre bref et une phrase descriptive ; le panneau droit forme un conteneur visuel unique sans encadrement imbriqué.
- **Composants UI concernés** :
- Formulaire auth
- inputs
- CTA
- helpers
- progression onboarding
- **Captures attendues** : desktop, mobile
- **Priorité de correction** : moyenne

## Composition UI

La page utilise le shell partagé Auth & Onboarding : sur desktop, un panneau
éditorial brun-or accompagne une surface Clerk claire et compacte ; le canvas,
les bordures, le focus, les liens et le CTA restent dorés. Sur mobile, le
formulaire est prioritaire et le panneau éditorial disparaît au profit d'une
identité CleanMyMap compacte. Les proportions 38/62 et les seuils responsive du
shell sont partagés avec `/sign-up`.

Le composant Clerk natif conserve ensemble le champ identifiant (adresse
e-mail ou pseudo Clerk) et le mot de passe, son affichage/masquage, la
récupération du mot de passe, les erreurs, la validation et les facteurs de
session (dont MFA et Device Trust). Google et LinkedIn sont rendus par la même
instance Clerk ; les requêtes observées en Production utilisent
`clerk.cleanmymap.fr`. La connexion ne résout jamais un pseudo à partir de
`profiles.handle` et ne révèle pas l'adresse e-mail d'un autre compte. Les
erreurs d'identifiant ou de mot de passe sont présentées avec un message
uniforme. La prévention complète de l'énumération reste aussi dépendante du
réglage Strict de l'instance Clerk, à contrôler séparément en Development et
Production.

La redirection contextuelle reste validée par la primitive auth commune. Le
titre Clerk est la hiérarchie principale du panneau ; aucun titre de connexion
redondant n’est ajouté autour du formulaire.

## Références legacy

- Aucun fichier legacy dédié.

## Notes d'audit

- Cette fiche est la source de vérité canonique pour la page.
- Les dossiers legacy de `documentation/pages_site/` restent lisibles pour transition, mais ils ne sont plus la référence principale.
