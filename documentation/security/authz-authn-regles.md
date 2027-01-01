# AuthN, AuthZ, secrets et frontières API (`CURRENT`)

> **Statut documentaire : `CURRENT`.** Source canonique de l'état runtime actuel.
> La matrice de capacités cible est
> séparée dans [`authorization-capabilities.md`](./authorization-capabilities.md)
> et ne doit pas être lue comme une permission déjà déployée.

Référence durable pour l'authentification, les permissions, les dérogations administratives et les frontières d'accès.

Le modèle de capacités et de périmètres cible est défini dans :

```txt
documentation/security/authorization-capabilities.md
```

Ce document conserve les contrats techniques AuthN/AuthZ et les règles propres aux surfaces existantes. En cas de divergence pendant la migration, le code et les tests actuels décrivent le comportement réellement implémenté ; la matrice de capacités décrit la direction à atteindre.

## Principes

```txt
AuthN = qui est l'utilisateur ?
AuthZ = que peut-il faire dans ce contexte ?
Capability = quelle opération métier demande-t-il ?
Scope = dans quel périmètre peut-il l'exercer ?
Ownership = cette ressource lui appartient-elle ?
Override = agit-il explicitement comme modérateur ?
Audit = l'opération sensible est-elle traçable ?
```

Une session valide ne donne jamais implicitement tous les droits.

Les droits directs Supabase suivent une projection par colonne en plus de la
RLS. Pour `public.actions`, `anon` et `authenticated` ne lisent directement
que les colonnes publiques de reprise (identifiant, date/heure, phase, état,
visibilité, publication et mode d'accès) ; les notes, données de préparation,
identifiants d'acteurs et champs de modération restent côté serveur. Les
organisateurs visibles sont projetés sans `organizer_clerk_id`. Les
signalements `trash_spotter_spots` sont lisibles directement sur une liste
publique minimale et ne sont jamais modifiables par les rôles navigateur.
`service_role` demeure réservé aux routes et services autorisés. La RPC
`actions_map_feed` conserve sa projection SQL publique dédiée.

| Surface de lecture | Rôle SQL | Projection / frontière |
| --- | --- | --- |
| Reprise d'action anonyme et `/api/health` | `anon` | Colonnes de reprise publiques et `actions.id` uniquement ; RLS filtre les lignes d'action. |
| Reprise d'action connectée | `authenticated` via Clerk/RLS | Même allowlist de colonnes ; RLS autorise les lignes publiques ou possédées. |
| Recherche initiale de signalements | `anon` | `id`, `created_at`, `label`, `spot_type`, coordonnées et `status`; seuls les signalements `validated` sont recherchés par ce parcours. |
| `/api/actions/map` et lectures métier Web | `service_role` côté serveur | Les autorisations métier sont vérifiées dans les routes/services ; la carte applique son filtrage et son DTO public avant réponse. |
| App mobile | aucun accès direct à ces tables | Les parcours passent par les API Web existantes. |
| `actions_map_feed` | `anon`, `authenticated`, `service_role` | RPC SQL publique existante, projection dédiée et bornée ; grants d'exécution conservés. |

Les autres lectures directes recensées sous `src/lib` sont exécutées par les
services autorisés qui injectent leur client serveur ; les usages Web
`action_organizers.organizer_clerk_id` restent internes à ces parcours. Les
scripts et migrations SQL ne constituent pas des clients navigateur : leurs
appels privilégiés conservent `service_role`, tandis que pgTAP exerce
explicitement `anon`, `authenticated` (comptes distincts) et `service_role`.

La décision serveur cible suit :

```txt
identité
+ capacité
+ rôle compatible
+ scope / ownership
+ état métier
+ projection de données autorisée
```

### Règle IDOR pour les ressources adressées par identifiant

Toute route sensible qui reçoit un `resourceId`, un identifiant d'action, de
message, de participant, de profil, de signalement, de rapport ou de fichier
doit résoudre la cible côté serveur et ne jamais traiter cet identifiant comme
une preuve d'accès. La décision doit vérifier, dans cet ordre logique :

1. l'identité issue de la session serveur ;
2. la capacité de l'opération ;
3. le scope applicable ;
4. l'ownership ou la relation canonique avec la ressource ;
5. l'état métier autorisant l'opération ;
6. la projection minimale nécessaire à la réponse.

La requête ou la mutation doit rester contrainte par ces relations côté
serveur, y compris lorsqu'un identifiant est remplacé manuellement par celui
d'un autre utilisateur. Un accès public est une exception explicitement
projetée, limitée aux données publiques et séparée des lectures privées. Une
identité `service_role` peut exécuter une opération technique serveur après
autorisation du handler, mais ne remplace jamais l'identité, la capacité ou
l'ownership de l'utilisateur HTTP.

### Contexte Clerk des pages et routes API

Le Proxy fournit le contexte Clerk aux routes API dont les handlers appellent
`auth()` ou les gardes AuthZ centralisés ; il n'accorde pas lui-même la
permission métier. Chaque handler conserve ses contrôles AuthN/AuthZ. Les
routes de consentement newsletter vérifient l'identité Clerk lorsqu'une
requête porte un signal de session et échouent sans écriture si cette
vérification est indisponible. Leur réponse de succès reste identique pour une
nouvelle inscription et une adresse déjà active afin de ne pas révéler l'état
d'abonnement. Les préférences de notification restent `user_id`-scoped et
répondent sans cache partagé ; une référence d'action inexistante est refusée
avant la mutation.

## Architecture

```mermaid
flowchart LR
  U[Utilisateur] --> UI[Frontend]
  UI --> CL[Clerk AuthN]
  UI --> API[API Route]
  API --> AZ[AuthZ serveur]
  AZ --> DOMAIN[Service métier]
  DOMAIN --> SB[(Supabase)]
  AZ --> AUDIT[Journal d'audit si sensible]
```

## Identité principale

Clerk est le fournisseur d'identité principal du web.

Sur `/sign-in`, le champ combiné accepte l'adresse e-mail ou le username
authentifié par Clerk. Ce username est un identifiant Clerk et reste distinct
de `public.profiles.handle`, qui est un pseudonyme de profil métier : ne jamais
chercher un compte Clerk via le handle, synchroniser ces valeurs implicitement
ou révéler les adresses e-mail pendant la résolution. Les comptes existants
créés uniquement par OAuth restent valides et n'ont pas à ajouter un mot de
passe ni un username pour conserver leur identité.

Les erreurs visibles d'identifiant et de mot de passe sont uniformes. La
prévention complète de l'énumération des comptes exige aussi le niveau Strict
de la protection Clerk ; le seul texte générique du formulaire ne remplace pas
ce réglage d'instance. Vérifier ce niveau séparément sur les instances
Development et Production.

Les entrées Web d'authentification utilisent une destination interne de retour
unique, portée par `redirect_url` et validée par
`apps/web/src/lib/auth/redirect-url.ts`. La validation conserve pathname,
paramètres de requête et hash, refuse les URL externes et les routes
d'authentification qui créeraient une boucle, puis applique l'accueil comme
repli lorsqu'aucune destination utilisable n'est fournie. L'inscription ne
contourne jamais la configuration initiale : sa destination est conservée dans
`/onboarding/localisation?next=...` jusqu'à la fin de l'onboarding. Cette
ancienne URL redirige en `308` vers `/onboarding` en transmettant `next` et
`ref`; elle reste un alias de compatibilité, pas une cible canonique. Les
rôles, permissions et contrôles serveur restent indépendants de cette
navigation.

Les profils Supabase servent aux jointures et aux règles métier. Le navigateur
ne peut pas écrire `leaderboard_public_opt_in` : l'API serveur vérifie l'âge et
le consentement parental dans les métadonnées privées Clerk avant toute
activation. Le rôle `service_role` conserve l'écriture nécessaire à cette
route; il ne constitue pas une source de consentement. Les opt-ins historiques
ont été révoqués par `20261231000014_sec002_server_owned_leaderboard_consent.sql`
car leur admissibilité ne peut pas être établie à partir de la seule base
Supabase.

La page de membre publique est distincte du classement et ne réutilise jamais
son consentement. Son API de réglages est liée au seul identifiant Clerk de la
session, valide un schéma strict et écrit via le service côté serveur. Les
choix sont stockés hors des profils publics; la lecture de page applique la
projection consentie et revalide l'éligibilité facultative auprès de Clerk.
Une indisponibilité de cette vérification ferme la page. Aucun contenu de
`profiles.metadata`, donnée d'XP en attente ou affiliation privée n'est lu ou
exposé.

La préférence `profiles.display_name_mode` gouverne le label public. Clerk
reste la source d'identité privée ; `profiles.display_name` est une projection
de présentation, jamais une preuve d'identité ni un fallback fiable. En mode
`pseudo`, les consommateurs publics utilisent le handle CleanMyMap valide ou
`Membre` ; ils n'utilisent ni le prénom/nom, ni un ancien `display_name`, ni
l'identifiant Clerk en repli. Quand aucun choix n'est enregistré pour un
nouveau compte, le mode initial est `pseudo`. Une valeur enregistrée
`full_name`, y compris historique, reste un choix à préserver. Les jointures,
l'ownership et les contrôles AuthZ continuent de s'appuyer sur l'identifiant
Clerk côté serveur, sans le transformer en label public.

#### Garanties d'identité applicative et liaison OAuth Clerk

Dans le code applicatif, l'identité de compte et les jointures de profils
reposent sur l'identifiant Clerk stable (`user.id` / `sub`). Les noms, emails,
username Clerk et `public.profiles.handle` ne servent pas à retrouver ou
fusionner un compte côté application. Le nom visible reste une projection de
présentation séparée. Les routes mobiles vérifient le token de session avec le
SDK Clerk (`authenticateRequest` et `acceptsToken: "session_token"`) avant
d'utiliser son sujet comme identité.

Cette garantie applicative ne détermine pas les règles de liaison internes de
l'instance Clerk. La documentation fournisseur décrit une liaison automatique
OAuth lorsqu'un email vérifié du fournisseur correspond à un email d'un compte
Clerk. Ce comportement est fondé sur la propriété vérifiée de l'adresse et ne
correspond pas à une politique plus stricte exigeant une confirmation par
identité de fournisseur stable déjà liée. Voir la documentation Clerk sur
[la liaison des comptes OAuth](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/account-linking).
La configuration réellement activée
et les limites de liaison par fournisseur doivent être vérifiées séparément
dans chaque dashboard Clerk Development et Production; le dépôt ne constitue
pas une preuve de ces réglages. Tant que cette preuve distante n'est pas
consignée, la conformité de l'instance à la politique stricte de liaison reste
`NON VÉRIFIÉE`.

Les handles sont des attributs publics ASCII, jamais des identifiants de
compte. La synchronisation dérive les nouveaux handles depuis le username
Clerk ou un fallback, puis utilise un suffixe stable dérivé de l'identifiant
Clerk lorsque le candidat est pris. L'index unique PostgreSQL reste l'autorité
contre les collisions concurrentes; une indisponibilité persistante fait
échouer la synchronisation sans choisir un handle non vérifié. Les caractères
Unicode du nom d'affichage restent préservés séparément. La normalisation
actuelle des handles réduit les caractères non ASCII à `_`; elle ne fournit
pas de défense générale contre les caractères Unicode visuellement similaires
dans des noms affichés, qui ne doivent jamais être traités comme identité.

Les privilèges `authenticated` permettent l'insertion et la mise à jour de la
colonne `handle`, avec RLS owner-scoped. La migration
`20261229000001_profiles_handle_constraints.sql` ajoute des contraintes
PostgreSQL pour les handles ASCII minuscules de 1 à 30 caractères, avec un
underscore simple uniquement entre des segments alphanumériques, et refuse le
registre SQL minimal `admin`, `api`, `auth`, `cleanmymap`, `support`, `system`,
`user`. Aucun registre canonique de pseudonymes n'existait dans le code ; cette
liste est donc définie et documentée par cette migration. L'index unique
existant reste l'autorité en cas de collision, y compris concurrente. Le nom
d'affichage international demeure séparé du handle technique.

Le 30 décembre 2026, l'observation distante en lecture seule du projet
Production confirme que `20261229000001_profiles_handle_constraints` est dans
l'historique appliqué, que les contraintes de format et de pseudonyme réservé
sont validées, et que l'index unique `profiles_handle_key` est présent. Les
grants de colonnes observés pour `authenticated` autorisent `handle` dans les
insertions et mises à jour owner-scoped ; ils n'autorisent pas l'insertion de
`role_label` ni l'écriture de `leaderboard_public_opt_in`. Les preuves d'insertion
utilisent uniquement les colonnes accordées et leurs valeurs par défaut ; ces
constats ne justifient aucun élargissement de privilèges.

L'observation du schéma distant ne prouve pas le comportement concurrent. La
preuve pgTAP et la course à deux sessions doivent passer sur la lane PostgreSQL
éphémère ; elles ne sont pas déduites de la présence des contraintes en
Production. Le réglage distant Clerk reste distinct et n'est pas inféré de
cette migration.

La configuration des fournisseurs OAuth activés, les exigences de vérification
d'email, le réglage de liaison automatique par fournisseur, les domaines
autorisés et les protections contre l'énumération sont des paramètres distants
Clerk. Aucun état de dashboard n'est affirmé par ce contrat sans export ou
preuve d'instance daté, relu et attribuable à l'environnement concerné.

#### Relevé daté des dashboards Clerk (29 décembre 2026, sans secrets)

Relevé effectué à partir des captures fournies par le propriétaire. Aucun
identifiant client, secret OAuth, clé API ou jeton n'est consigné dans le dépôt.

**Production — paramètres observés**

- Application renommée **`CleanMyMap`**.
- `Domains` : `cleanmymap.fr` (`Verified`, `Primary`).
- `Access mode` : `Open` (inscriptions ouvertes ; `Allowlist` désactivée, option Pro).
- `Paths` : `Home URL` et `Unauthorized sign in URL` non renseignés ; `<SignIn />`
  et `<SignUp />` mis à jour vers `https://cleanmymap.fr/sign-in` et
  `https://cleanmymap.fr/sign-up` ; `Signing Out`, `OAuth consent` et
  `OAuth device verification` pointés sur l'Account Portal
  `https://accounts.cleanmymap.fr/...` (avertissement Clerk sur la dépréciation
  future de la configuration dashboard).
- `User & authentication → Email` : inscription et connexion par email activées,
  email requis, `Verify at sign-up` activé avec `Email verification code`
  uniquement (`Email verification link` **désactivé** pour sign-up et sign-in).
- `User & authentication → Password` : inscription par mot de passe activée,
  longueur minimale 8 caractères, rejet des mots de passe compromis actif,
  force minimale imposée, aucune règle de complexité additionnelle,
  `Device Trust` activé, révérification par mot de passe activée.
- `User & authentication → Username` : inscription, caractère obligatoire et
  connexion par username activés ; initialement 4 à 64 caractères, puis aligné
  par le propriétaire sur la cible `4–30` caractères (cohérente avec
  `MAX_HANDLE_LENGTH = 30` dans `sync-handle.ts`), caractères étendus et
  usernames purement numériques désactivés.
- `User & authentication → User model` : prénom/nom autorisés (non requis),
  suppression du compte, modification de l'email et modification du username
  autorisées par l'utilisateur.
- `Multi-factor` : aucune stratégie MFA active (options `Add-on` désactivées,
  MFA non exigée).
- `Webhooks` : **0 endpoint** configuré.
- `Protect → Sign-in security` : `Device Trust` **activé**,
  `Lock accounts after failed sign-ins` **activé**,
  `Prevent user enumeration` **activé**.
- `Protect → Protections (Basic)` : `Bot sign-up protection` (Legacy,
  Cloudflare Turnstile) **activé** ; `Block disposable email addresses`
  **désactivé**, `Block email subaddresses` **désactivé**, `Require a minimum
  ClerkJS version` et `Require Device Intelligence checks` non activés.
- `SSO connections → Google OAuth` : activé pour sign-up/sign-in, `Email sync`
  sur `Add to the user (Default)` (liaison automatique par email vérifié
  active), `Block email subaddresses` **désactivé**, domaines email autorisés
  non restreints, `Use custom credentials` actif, redirection
  `https://clerk.cleanmymap.fr/v1/oauth_callback`, scopes `openid`, `email`,
  `profile`, sélecteur de compte toujours affiché.
- `SSO connections → LinkedIn OAuth` : activé pour sign-up/sign-in, `Email sync`
  sur `Add to the user (Default)` (liaison automatique par email vérifié
  active), domaines email autorisés non restreints, `Use custom credentials`
  actif, redirection `https://clerk.cleanmymap.fr/v1/oauth_callback`, scopes
  `openid`, `profile`, `email`, sélecteur de compte non forcé.

**Development — paramètres observés**

- `Domains` : `direct-leopard-28.clerk.accounts.dev` (`Verified`, domaine de
  développement).
- `Access mode` : `Open` (`Allowlist` désactivée).
- `Paths` : `Fallback development host` = `http://localhost:3000`, `Home URL`
  et `Unauthorized sign in URL` vides ; `<SignIn />` et `<SignUp />` mis à jour
  vers `$DEVHOST/sign-in` et `$DEVHOST/sign-up` ; `Signing Out`,
  `OAuth consent` et `OAuth device verification` sur l'Account Portal
  `https://direct-leopard-28.accounts.dev/...`.
- `User & authentication → Email` : inscription/connexion par email activées,
  email requis, `Verify at sign-up` activé avec `Email verification code`
  uniquement (`Email verification link` **désactivé** pour sign-up et sign-in).
- `User & authentication → Password` : même politique qu'en Production (min 8,
  rejet des mots de passe compromis, force minimale, `Device Trust` et
  révérification actifs).
- `User & authentication → User model` : `First and last name` **désactivé**
  (divergence avec Production où il est activé), suppression du compte et
  modification d'email autorisées.
- `Protect → Sign-in security` : `Device Trust`, `Lock accounts after failed
  sign-ins` et `Prevent user enumeration` **activés**.
- `Protect → Protections (Basic)` : `Bot sign-up protection` (Legacy,
  Cloudflare Turnstile) **activé** ; `Block disposable email addresses`,
  `Block email subaddresses`, `Require a minimum ClerkJS version` et `Require
  Device Intelligence checks` désactivés.
- `SSO connections → Google OAuth` : activé pour sign-up/sign-in, `Email sync`
  sur `Add to the user (Default)`, `Block email subaddresses` **activé**
  (divergence avec Production), domaines email autorisés non restreints,
  identifiants partagés Clerk.
- `SSO connections → LinkedIn OAuth` : activé pour sign-up/sign-in, `Email sync`
  sur `Add to the user (Default)`, domaines email autorisés non restreints,
  identifiants partagés Clerk.

**Statut de conformité et éléments encore `NON VÉRIFIÉS`**

- Liste complète `SSO connections` (Dev et Prod, confirmation propriétaire) :
  **Google OAuth et LinkedIn OAuth uniquement**.
- La liaison automatique OAuth via email vérifié (`Add to the user`) est
  explicitement **active** pour Google et LinkedIn en Development et en
  Production. Elle ne satisfait donc pas une politique stricte exigeant une
  liaison explicite par identité de fournisseur déjà associée.
- Les protections anti-énumération (`Prevent user enumeration`), le verrouillage
  après échecs (`Lock accounts after failed sign-ins`), `Device Trust` et la
  protection anti-bot Turnstile sont désormais **confirmés actifs** en
  Development et en Production.
- Prérequis `Challenge suspicious sign-ups` côté code : `@clerk/clerk-js`
  installé est en `6.50.0` (≥ `6.39.0`), la CSP report-only
  (`apps/web/src/lib/security/csp.ts`) autorise déjà `*.protect.clerk.com` et
  `challenges.cloudflare.com`, l'inscription Web utilise le composant
  préconstruit `<SignUp />` (`apps/web/src/app/sign-up/[[...sign-up]]/page.tsx`)
  sans flux mobile `useSignUp` personnalisé (`Clerk's prebuilt component`), et
  `NEXT_PUBLIC_CLERK_JS_VERSION` est confirmée **absente** de Vercel (version
  gérée automatiquement par le CDN Clerk). Le modèle
  `apps/web/.env.local.example` mentionne encore `6.31.1` et devra être nettoyé.
- Variables Vercel ajoutées sur **All Environments** :
  `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in` et
  `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up` (anticipation de la dépréciation
  future des component paths dans le dashboard Clerk).
- Mises à jour Clerk (`Settings → Updates`) et versions SDK vérifiées en local :
  `@clerk/nextjs` mis à jour de `7.10.0` vers `7.10.9` (`apps/web/package.json`
  et `package-lock.json`, tests ciblés `sync-handle.test.ts` et `sync.test.ts`
  en `PASS` : 2 fichiers, 26 tests ; modification locale à publier et
  déployer avant activation), `@clerk/react` `6.20.0`, `@clerk/clerk-js`
  `6.50.0`, `@clerk/expo` `4.17.7`. `Require reverification to delete an
  organization` est compatible dès maintenant (`@clerk/clerk-js` ≥ `5.128.3`) ;
  `Password confirmation attempt limits` sera activable après publication et
  déploiement de `@clerk/nextjs@7.10.9`.
- Actions manuelles / lots restants : rotation des deux secrets OAuth
  Production (Google et LinkedIn) suite à l'exposition dans des captures hors
  dépôt (aucun secret n'est présent dans ce fichier) ; activation de
  `Password confirmation attempt limits` après déploiement ; et preuve
  PostgreSQL éphémère des contraintes de `public.profiles.handle`, notamment la
  collision concurrente. L'application distante reste à confirmer séparément
  dans l'historique de convergence.

Préserver la distinction entre :

```txt
Role
SessionRole
Parcours
Capability
Scope
```

Ne pas créer une seconde identité canonique indépendante sans ADR.

Le vocabulaire du rôle privilégié est unifié : **IMU = super-admin = rôle
interne `max`**. `max` est la valeur technique canonique, `IMU` le libellé
produit, et `super-admin` (ainsi que `super_admin` et `superadmin`) un alias
entrant normalisé vers `max`. Aucun de ces termes ne représente un niveau de
permission différent. Les alias historiques `owner`, `godmode` et `creator`
restent limités à la compatibilité d'entrée.

`service_role` est une identité technique serveur. Ce n'est jamais un rôle utilisateur ni une preuve d'autorisation HTTP.

### Frontière Clerk native mobile

Les parcours métier natifs de `apps/mobile` utilisent les frontières bornées
`/api/mobile/account` et `/api/mobile/actions`, ainsi que la passerelle dédiée
aux mutations Actions/Signalements.
Ils transmettent le token de session Clerk en
`Authorization: Bearer`, puis le handler vérifie ce JWT avec
`clerkClient().authenticateRequest(request, { acceptsToken: "session_token" })`
avant toute lecture ou mutation. Cette voie est distincte de `auth()` dans les
routes web : un header Bearer présent ne constitue jamais, à lui seul, une
preuve d'identité. Une session absente, expirée, mal formée ou appartenant à un
autre utilisateur est refusée avant l'accès au service métier.

Après AuthN, la frontière réutilise les services et gardes AuthZ canoniques :
ownership de l'utilisateur, rôle actif, relation organisateur/coorganisateur,
état de publication et audit. Elle ne crée pas de second fournisseur
d'identité, ne place aucun token dans l'URL et n'expose jamais `service_role` au
client mobile. Les mutations de signalement écrivent uniquement
`trash_spotter_spots` ; les médias passent par les intents, quotas et
permissions du service Signalement. Une réponse locale partielle ne vaut pas
confirmation métier.

La projection `/api/mobile/account` reste privée et owner-scoped. Elle réutilise
`getCurrentUserIdentity`, l'historique de participation, la progression et les
tables de préférences canoniques ; ses mutations de profil synchronisent Clerk
et le profil Supabase. Le changement de parcours actif passe exclusivement par
`POST /api/account/active-profile`, vérifie `getSwitchableProfiles` et n'écrit
jamais `GRANTED_ROLE`. La demande de suppression reste le workflow RGPD
canonique de `/contact` : l'application mobile ne prétend pas supprimer le
compte immédiatement.

### Séparation obligatoire du rôle attribué, du rôle actif et du profil UX

L'identité courante doit exposer le contrat suivant :

```ts
role: GrantedRole          // GRANTED_ROLE : attribution réellement obtenue
activeRole: ActiveRole     // ACTIVE_ROLE : rôle qui pilote les capacités
activeProfile: AppProfile  // alias UX/legacy, sans permission autonome
```

`role` reste l'attribution obtenue et ne peut pas être modifié par le menu.
Les capacités effectives des gardes, de `EffectiveAccess` et des APIs sensibles
sont calculées depuis `activeRole`, qui doit toujours être autorisé par
`role`. `activeProfile` est un alias de compatibilité UX/legacy ; il sert à la
navigation, aux CTA, aux libellés et aux priorités de parcours, mais ne donne
jamais de permission indépendante.

### Règle durable des capabilities runtime

Une capability runtime existe uniquement parce qu'un garde ou un service la
consomme réellement. Une fonctionnalité, un CTA, un nom de format d'export ou
une intention future ne suffit pas à ajouter une propriété à `EffectiveAccess`.
Les contrôles propres à une opération restent dans leur handler ou service
canonique : par exemple `requireAdminAccess` pour les imports et exports
administratifs, `requireAuthenticatedAccess` et le quota serveur pour le
livrable « dossier élus », et `canAccessPilotage` suivi du scope organisé pour
`/pilotage`. Les capacités futures relèvent de
`authorization-capabilities.md` dans ses sections `PLAN / TARGET`, pas du
contrat runtime courant.

### Quatre notions canoniques

Les contrats de sécurité et les parcours produit utilisent quatre notions
distinctes :

```txt
GRANTED_ROLE
= rôle obtenu par le compte

ACTIVE_ROLE
= persona métier actif utilisé pour les capacités effectives

organisation / structure
= entité externe à laquelle l'utilisateur peut éventuellement être relié

parcours UX
= navigation, CTA, libellés et priorités d'interface
```

`coordinateur` décrit une personne ou une fonction qui organise des actions,
pas une association. `entreprise` décrit le parcours d'un représentant, pas
une appartenance organisationnelle prouvée. `elu` décrit le décideur public,
pas une collectivité ni un propriétaire de territoire. `scientifique` décrit
actuellement principalement un parcours d'analyse. Une association, une
entreprise, une collectivité ou un territoire ne devient un scope autorisable
qu'au travers de sa relation canonique persistée et vérifiée côté serveur.

Pour l'espace entreprise, l'adhésion active/invitation Clerk persistée est le
scope organisationnel; `ACTIVE_ROLE=entreprise` ne crée pas de droit. Le
dashboard et le portail peuvent donc proposer l'accès à tout membre/invité,
tandis que `/api/organizations` et `/api/reports/organization` revérifient la
session, l'état de l'organisation et les permissions d'opération côté serveur.
Les RPC restent `service_role` seulement et les projections de roster excluent
les identifiants Clerk bruts.
Les membres actifs reçoivent uniquement la projection partagée en lecture seule
des collectes visibles, des sites rattachés à leur adhésion, des campagnes
actives/terminées et du bilan agrégé. Les exports CSV détaillés restent réservés
aux rôles responsables et sont contrôlés de nouveau côté API.
Dans le workspace, seuls les owners peuvent attribuer ou changer le rôle et
l'établissement d'un membre; les rôles owner et manager peuvent déplacer une
relation Action vers un site actif de la même organisation. Un
`site_manager` reste limité au `site_id` de son adhésion pour la projection
des collectes et des rapports, et ne peut ni déplacer une Action ni demander
un autre site. Les commandes `assign_organization_membership_site` et
`move_organization_action_site` sont exécutées par le service serveur,
`service_role` uniquement, avec audit transactionnel et reprise idempotente.
Le calendrier des campagnes est une lecture distincte et bornée, réservée aux
owners et managers; il ne donne pas accès aux adhésions ou aux autres sites.
La revue des demandes de mandat est réservée à l'administration via
`/admin/organizations`; `GET /api/admin/organizations/bootstrap` passe par une
RPC de file `service_role` seulement et retire l'identifiant Clerk avant de
répondre. Le `POST` exige une confirmation humaine explicite, une référence
d'organisateur résolue dans l'annuaire et l'égalité avec l'identité légale
acceptée avant de créer l'organisation et son propriétaire initial.

Pour les actions, cette distinction est obligatoire :

```txt
action_organizers
= relation organisateur/coorganisateur métier persistée et canonique

GRANTED_ROLE = rôle canonique Clerk publicMetadata.role
= attribution de rôle ; jamais une relation avec une action

ACTIVE_ROLE
= capability globale explicitement prévue par le domaine ; jamais une
  relation organisateur synthétique

acteur technique d'import
= identité d'exécution et de traçabilité de l'ingestion ; jamais un
  organisateur métier par défaut

creator
= droit de créateur uniquement lorsqu'il est explicitement prévu par le
  contrat de la capacité ; il ne remplace pas action_organizers
```

Une décision d'ownership ou d'AuthZ Actions ne doit donc consommer que la
relation `action_organizers`, ou une capability globale calculée depuis
`ACTIVE_ROLE`. Une allowlist, une configuration, un acteur `service_role`, un
acteur d'import ou un fallback créateur ne doit pas être converti en
`organizerIds`. Les helpers de compatibilité peuvent servir à une migration ou
à une projection non sensible identifiée, mais jamais à une garde d'accès.

Exception de capacité explicite : le créateur d'une action peut administrer la
préparation de cette action — participants prévisionnels, équipes et
coorganisateurs — sans relation `action_organizers`. Ce droit ne l'ajoute pas
au registre et ne lui confère pas les capacités de pointage, de rôles terrain,
de modération, de validation administrative ou d'attestation. Une mutation de
coorganisation vérifiée revérifie le créateur, la relation actuelle et la
capability globale dans sa transaction. Retirer un coorganisateur ne révoque
pas une délégation d'éditeur indépendante.

Un parcours UX ne donne jamais de droit serveur supplémentaire : un CTA, un
libellé ou une route proposée par la navigation ne remplace ni la capacité,
ni le scope, ni l'ownership ou la relation requise par le handler.

Le rôle actif est résolu après le rôle attribué :

```txt
role = résolution Clerk de publicMetadata.role uniquement, avec la contrainte
owner ID exacte pour max
activeRole = activeRole persisté si valide pour role, sinon role
activeProfile = alias de lecture de activeRole
```

Une valeur persistée ne peut être retenue que si elle appartient à
`getSwitchableProfiles(role)`. Toute absence, valeur inconnue ou combinaison
incompatible utilise `activeRole = role`, puis `activeProfile = activeRole`.
Ce fallback protège à la fois les anciens comptes et les métadonnées
partiellement migrées.

La matrice de sélection est asymétrique et ne constitue pas une hiérarchie de
droits :

| GRANTED_ROLE | ACTIVE_ROLE sélectionnables |
|---|---|
| rôle ouvert | rôles ouverts |
| `elu` | rôles ouverts + `elu` |
| `admin` | rôles ouverts + `admin` |
| `max` | rôles ouverts + `elu` + `admin` + `max` |

`elu` et `admin` restent des rôles distincts : tant que `ACTIVE_ROLE=elu`, le
compte ne reçoit aucune capacité admin globale. Une bascule vers
`ACTIVE_ROLE=admin` n'est possible que pour `GRANTED_ROLE=admin` ou
`GRANTED_ROLE=max` et ne modifie jamais `GRANTED_ROLE`.

La mutation UX canonique est `POST /api/account/active-profile`. Elle doit
valider la session, résoudre le `role` côté serveur, vérifier la cible avec
`getSwitchableProfiles(role)`, écrire uniquement `activeRole` dans Clerk et
déclencher la synchronisation canonique vers Supabase. L'ancien champ
`activeProfile` peut être accepté comme entrée de compatibilité puis normalisé
vers `activeRole`. La route ne doit jamais accepter ou réécrire `role` depuis
le payload client.

L'owner runtime de la projection Supabase est
[`active-role-projection.ts`](../../apps/web/src/lib/auth/active-role-projection.ts) :
il reçoit l'utilisateur Clerk courant, lit et modifie uniquement le profil dont
l'identifiant est `user.id`, puis retourne le rôle projeté ou `null` en cas
d'absence ou d'erreur. L'identité privilégiée Supabase sert à cette projection
technique et ne remplace jamais l'autorisation de la requête HTTP. La régression
de propriété et les cas de lecture/écriture en erreur sont couverts par
[`active-role-projection.test.ts`](../../apps/web/src/lib/auth/active-role-projection.test.ts) ;
ces tests mockés ne prouvent pas l'état PostgreSQL/RLS distant.

L'inventaire method-level des décisions API est assemblé par
[`api-authorization-contract.ts`](../../apps/web/src/lib/auth/api-authorization-contract.ts)
depuis des fragments typés. Les owners de fragments sont
[`api-authorization-contract.account-analytics.ts`](../../apps/web/src/lib/auth/api-authorization-contract.account-analytics.ts),
[`api-authorization-contract.actions.ts`](../../apps/web/src/lib/auth/api-authorization-contract.actions.ts),
[`api-authorization-contract.admin-community.ts`](../../apps/web/src/lib/auth/api-authorization-contract.admin-community.ts)
et le type commun
[`api-authorization-contract.types.ts`](../../apps/web/src/lib/auth/api-authorization-contract.types.ts).
Chaque entrée associe une route et une méthode à ses attentes, dimensions
d'autorisation, comportement observé et éléments de preuve ; les guards et
handlers restent les autorités exécutables. Une session, un rôle de route,
l'ownership, les scopes et les overrides doivent donc être vérifiés au point
d'entrée serveur ; les refus restent des réponses d'erreur explicites. Le
contrat est contrôlé par les tests de frontières API et les tests des handlers
concernés, mais son inventaire ne démontre ni l'exécution de chaque test ni la
présence actuelle d'une permission dans PostgreSQL.

`POST /api/account/profile-role` est une route historique retirée du parcours
UX. Elle ne doit plus servir de sélecteur de persona ; les sessions
authentifiées reçoivent `410` et doivent migrer vers la route dédiée.

Invariants de non-régression :

- aucun `benevole → admin` ou `admin → max` automatique ;
- `elu → admin` est refusé ; `admin → elu` est refusé ;
- aucun refresh ou onboarding ne rétrograde silencieusement `admin` ou `max` ;
- `role=max` est conservé lorsque `activeRole=benevole` ;
- `role=admin` est conservé lorsque `activeRole=scientifique` ;
- `activeProfile` ne constitue jamais une preuve de permission ;
- `admin` et `elu` proviennent uniquement de `publicMetadata.role` Clerk ;
- `max` exige `publicMetadata.role=max` et l'égalité exacte avec
  `CLERK_IMU_OWNER_USER_ID`, sinon il est refusé ;
- les métadonnées privées, `profile`, `unsafeMetadata`, alias, emails,
  allowlists et projections Supabase n'attribuent aucun rôle privilégié.

## Index des modules

- [Surfaces, rôles et accès](./authz-authn-surfaces.md)
- [Actions et discussions](./authz-authn-actions.md)
- [Données privées, missions GPS et RLS](./authz-authn-donnees.md)
- [Secrets, API et validation](./authz-authn-api.md)

La matrice de capacités futures reste PLAN / TARGET et ne donne pas de droits runtime.
