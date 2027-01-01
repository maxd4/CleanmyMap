# Profil public facultatif

- **Route** : `/membres/[handle]`
- **Accès runtime** : `public-visible` uniquement lorsqu'une page personnelle est activée et que l'éligibilité facultative est vérifiée côté serveur.
- **Famille documentaire** : Réseau & Discussions (`04-reseau-discussions`)
- **Source** : `apps/web/src/app/membres/[handle]/page.tsx`
- **Projection serveur** : `read_public_member_profile`, appelée avec le rôle serveur ; les réglages restent dans `profile_publication_preferences`, inaccessible aux rôles navigateur.

## Contrat

La page est désactivée par défaut. Les réglages de `/reglages` permettent de
publier une biographie de 500 caractères au maximum, la progression validée,
l'activité confirmée ou un territoire limité à la ville de Paris. Ces choix
sont indépendants du consentement de classement. Le contrôle d'éligibilité
repose sur les métadonnées privées Clerk existantes ; une éligibilité absente
ou impossible à vérifier ferme la page. Aucun parcours parental n'est créé ici.

La page utilise l'identité et l'avatar du read model public existant. L'ancien
pseudonyme n'est rendu que si la projection de cycle de vie le considère encore
actif. Les actions affichées exigent une participation confirmée, une action
publique, approuvée, visible et terminée, ainsi qu'un consentement de visibilité
actif et admissible propre à cette action. La liste retourne au plus dix actions
par page et n'expose que la date et le type public. Les badges affichés sont les
badges `CURRENT` acquis et publics du catalogue canonique, uniquement lorsque
le choix gamification est activé. Les familles de contribution reposent sur les
statistiques vérifiées canoniques et excluent la modération et l'organisation
d'actions dont la visibilité publique n'est pas établie ; la famille de
participation apparaît uniquement si au moins une action admissible est
projetée. Les préférences
gamification et activité sont indépendantes. Les affiliations ne sont pas
projetées faute de source publique autorisée. Le texte de la biographie est
rendu comme texte React, sans HTML. Les métadonnées sont dynamiques et la route
n'est pas ajoutée au sitemap ; une route sans profil publiable ou indisponible
reste `noindex`, avec un état temporaire distinct de l'absence de profil. Le
lien « Modifier mon profil » n'apparaît que lorsque la session Clerk correspond
à l'identité canonique du profil, et renvoie vers `/reglages`.

## Sources de données admises

- `public_profiles` pour le nom, le handle, l'ancien handle actif et l'avatar ;
- `progression_profiles` seulement pour le niveau et l'XP validée ;
- le catalogue de progression canonique pour les seuls badges publics `CURRENT`
  acquis et les familles de contributions vérifiées ;
- actions confirmées, visibles, publiées et terminées, avec consentement de
  visibilité actif et âge admissible, pour le compteur et la liste bornée ;
- `profiles.paris_arrondissement` réduit à l'étiquette `Paris` lorsque le
  choix territoire est activé.

La page n'accède pas à `profiles.metadata`, à l'XP en attente, aux inscriptions
non confirmées ni aux appartenances d'organisation privées.
